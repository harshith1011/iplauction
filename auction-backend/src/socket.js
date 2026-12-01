/*==============================================================================
REAL-TIME AUCTION ENGINE — Socket.io
Handles live bidding, RTM flow (2025 rule), countdown timers, chat.
==============================================================================*/

import { Server } from 'socket.io';
import { query, getClient } from './db.js';
import { getParticipantByToken } from './participantAuth.js';
import { redis, setAuctionRoom, getAuctionRoom, delAuctionRoom } from './redis.js';
import { saveAuctionRoomResult } from './roomResults.js';
import { getMinIncrement, canBid, computeGuardrailLimit, RTM_STEP_ASK_PREVIOUS,
  RTM_STEP_FINAL_RAISE, RTM_STEP_MATCH_OR_DECLINE, MIN_SQUAD, MAX_SQUAD, MAX_OVERSEAS_SQUAD,
  MIN_BID_FLOOR_CR } from './rules.js';

const DEFAULT_TIMER_SECONDS = 15;
const PLAYER_TRANSITION_DELAY_MS = 2000;
let io;
const activeTimers = {}; // playerId -> setTimeout handle
const automaticAdvanceTimers = {}; // roomId -> setTimeout handle
const auctionRoom = roomId => `auction:${roomId}`;

class AuctionActionError extends Error {}

async function startAuctionPlayer(playerId, roomId, requireAutomatic = false) {
  const client = await getClient();
  let committed = false;
  try {
    await client.query('BEGIN');
    const { rows: states } = await client.query(`SELECT * FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
    if (!states.length) throw new AuctionActionError('No auction state');
    const state = states[0];
    if (requireAutomatic && !state.auto_advance) {
      await client.query('ROLLBACK');
      return false;
    }
    if (state.mode !== 'auction') throw new AuctionActionError('Switch to live auction mode first');
    if (state.status !== 'idle' || state.current_player_id) {
      if (requireAutomatic) {
        await client.query('ROLLBACK');
        return false;
      }
      throw new AuctionActionError('Another player is already on the block');
    }

    const { rows: players } = await client.query(
      `SELECT p.*, f.short_code AS prev_code FROM players p
       LEFT JOIN franchises f ON f.id = p.previous_franchise_id
       WHERE p.id=$1 AND p.room_id=$2 AND p.status='unsold' FOR UPDATE OF p`, [playerId, roomId]);
    if (!players.length) throw new AuctionActionError('Player not available');
    const player = players[0];
    const baseCr = MIN_BID_FLOOR_CR;
    const timerSeconds = Number(state.bid_timer_seconds) || DEFAULT_TIMER_SECONDS;

    await client.query(
      `UPDATE auction_state SET status='bidding', current_player_id=$1, current_bid_cr=$2,
         current_bidder_id=NULL, current_set=$3, current_order=$4,
         timer_ends_at=NOW() + ($5 * INTERVAL '1 second'),
         updated_at=NOW() WHERE room_id=$6`,
      [playerId, baseCr, player.auction_set, player.auction_order + 1, timerSeconds, roomId]);
    await client.query(
      `UPDATE players SET current_bid_cr=$1, current_bidder_id=NULL WHERE id=$2`,
      [baseCr, playerId]);
    await client.query('COMMIT');
    committed = true;

    try {
      await setAuctionRoom(`room:player:${playerId}`, {
        playerId, status: 'bidding', currentBid: baseCr, currentBidderId: null,
        timerEndsAt: Date.now() + timerSeconds * 1000, baseCr,
      }, 300);
    } catch (err) {
      console.error('Failed to update auction room cache', err);
    }

    clearTimer(playerId);
    io.to(auctionRoom(roomId)).emit('auctionStarted', {
      player, currentBid: baseCr, currentBidder: null, timerSeconds,
    });
    io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
    startTimer(playerId, baseCr, roomId, timerSeconds * 1000);
    return true;
  } catch (err) {
    if (!committed) await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

async function advanceAutomaticAuction(roomId) {
  const { rows: states } = await query(`SELECT * FROM auction_state WHERE room_id=$1`, [roomId]);
  const state = states[0];
  if (!state?.auto_advance || state.mode !== 'auction' || state.status !== 'idle' || state.current_player_id) return;

  const { rows: players } = await query(
    `SELECT id FROM players
     WHERE status='unsold'
       AND (auction_set > $1 OR (auction_set = $1 AND auction_order >= $2))
     AND room_id=$3
     ORDER BY auction_set, auction_order LIMIT 1`,
    [state.current_set, state.current_order, roomId]
  );
  if (!players.length) {
    const { rows: completed } = await query(
      `UPDATE auction_state SET status='completed', auto_advance=FALSE, updated_at=NOW()
       WHERE room_id=$1 AND auto_advance=TRUE AND status='idle' AND current_player_id IS NULL
       RETURNING id`, [roomId]
    );
    if (completed.length) {
      await saveAuctionRoomResult(roomId);
      io.to(auctionRoom(roomId)).emit('auctionCompleted');
      io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
    }
    return;
  }

  await startAuctionPlayer(players[0].id, roomId, true);
}

function clearAutomaticAdvance(roomId) {
  if (automaticAdvanceTimers[roomId]) {
    clearTimeout(automaticAdvanceTimers[roomId]);
    delete automaticAdvanceTimers[roomId];
  }
}

function scheduleAutomaticAdvance(roomId) {
  clearAutomaticAdvance(roomId);
  automaticAdvanceTimers[roomId] = setTimeout(async () => {
    delete automaticAdvanceTimers[roomId];
    try {
      await advanceAutomaticAuction(roomId);
    } catch (err) {
      console.error(`Automatic auction advance failed for room ${roomId}`, err);
    }
  }, PLAYER_TRANSITION_DELAY_MS);
}

export function initSocket(server) {
  const configuredOrigins = (process.env.CORS_ORIGIN || '*').split(',').map(origin => origin.trim());
  const corsOrigin = (origin, callback) => {
    const isLocalOrigin = origin && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    const isPrivateNetworkOrigin = origin && /^https?:\/\/(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})(:\d+)?$/.test(origin);
    if (!origin || configuredOrigins.includes('*') || configuredOrigins.includes(origin) || isLocalOrigin || isPrivateNetworkOrigin) {
      callback(null, true);
      return;
    }
    callback(new Error('Origin is not allowed by CORS'));
  };
  io = new Server(server, {
    cors: { origin: corsOrigin, methods: ['GET', 'POST'] },
    pingTimeout: 60000,
    pingInterval: 25000,
  });

  io.use((socket, next) => { next(); });

  io.on('connection', (socket) => {
    console.log('Socket connected:', socket.id);

    socket.on('joinAuction', async ({ token } = {}) => {
      try {
      const participant = await getParticipantByToken(token);
      if (!participant) return socket.emit('error', { message: 'Join the room with a valid participant session.' });
      const { rows: states } = await query(
        `SELECT s.status,
                EXISTS (SELECT 1 FROM auction_room_results rr WHERE rr.room_id=s.room_id) AS has_result
         FROM auction_state s WHERE s.room_id=$1`,
        [participant.room_id]
      );
      if (!states.length || states[0].status === 'completed' || states[0].has_result) {
        return socket.emit('error', { message: 'This auction has concluded and cannot be rejoined.' });
      }
      socket.data.participant = participant;
      socket.data.roomId = participant.room_id;
      socket.join(auctionRoom(participant.room_id));
      await query(`UPDATE auction_participants SET last_seen_at=NOW() WHERE id=$1`, [participant.id]);
      socket.emit('participantJoined', participant);
      socket.emit('auctionState', await getAuctionStatePayload(participant.room_id));
      io.to(auctionRoom(participant.room_id)).emit('presence', {
        connected: io.sockets.adapter.rooms.get(auctionRoom(participant.room_id))?.size ?? 0,
      });
      } catch (err) {
      console.error('joinAuction error', err);
      socket.emit('error', { message: 'Could not join the auction room.' });
      }
    });
    socket.on('disconnect', () => {
      if (socket.data.roomId) {
        const channel = auctionRoom(socket.data.roomId);
        io.to(channel).emit('presence', { connected: io.sockets.adapter.rooms.get(channel)?.size ?? 0 });
      }
    });

    // ---------- Start bidding on a player (auctioneer) ----------
    socket.on('startBidding', async ({ playerId }) => {
      try {
      if (!socket.data.participant?.is_host) {
        return socket.emit('error', { message: 'Only the host can start bidding.' });
      }
        await startAuctionPlayer(playerId, socket.data.participant.room_id);
      } catch (err) {
        if (!(err instanceof AuctionActionError)) console.error('startBidding error', err);
        socket.emit('error', { message: err instanceof AuctionActionError ? err.message : 'Failed to start bidding' });
      }
    });

    // ---------- Place a bid ----------
    socket.on('bid', async ({ playerId, amount }) => {
      const participant = socket.data.participant;
      if (!participant) return socket.emit('error', { message: 'Join the auction room before bidding.' });
      const franchiseId = participant.franchise_id;
      const roomId = participant.room_id;
      const amt = Number(amount);
      if (!amt || amt <= 0) return socket.emit('error', { message: 'Invalid amount' });
      let client;
      let committed = false;
      try {
        client = await getClient();
        await client.query('BEGIN');
        const { rows: stateRows } = await client.query(
          `SELECT *, timer_ends_at > NOW() AS bid_open FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
        if (!stateRows.length) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'No auction state' });
        }
        const state = stateRows[0];
        if (state.mode !== 'auction') {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Live auction mode is not active' });
        }
        if (state.status !== 'bidding' || state.current_player_id !== playerId) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Bidding not active for this player' });
        }
        if (!state.bid_open) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'The bidding timer has expired.' });
        }
        if (state.current_bidder_id === franchiseId) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Your team is already the highest bidder.' });
        }

        const { rows: players } = await client.query(
          `SELECT * FROM players WHERE id=$1 AND room_id=$2 FOR UPDATE`, [playerId, roomId]);
        if (!players.length) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Player not found' });
        }
        const player = players[0];

        const currentBid = Number(state.current_bid_cr || player.current_bid_cr || 0);
        const minInc = getMinIncrement(currentBid);
        const minimumBid = state.current_bidder_id
          ? currentBid + minInc
          : MIN_BID_FLOOR_CR;

        const { rows: frs } = await client.query(
          `SELECT * FROM franchises WHERE id=$1 AND room_id=$2 FOR UPDATE`, [franchiseId, roomId]);
        if (!frs.length) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Franchise not found' });
        }
        const franchise = frs[0];
        const timerSeconds = Number(state.bid_timer_seconds) || DEFAULT_TIMER_SECONDS;
        const { rows: squad } = await client.query(
          `SELECT COUNT(*) AS cnt FROM franchise_players WHERE franchise_id=$1`, [franchiseId]);
        const summary = { count: parseInt(squad[0].cnt, 10), overseas: 0 };
        const minRequiredLeft = MIN_SQUAD - summary.count;
        if (summary.count >= MAX_SQUAD) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Squad is full (25 players)' });
        }
        const maxBid = computeGuardrailLimit(franchise.purse_remaining_cr, minRequiredLeft);
        if (minimumBid > maxBid + 0.000001) {
          await client.query('ROLLBACK');
          return socket.emit('error', {
            message: `Insufficient purse: ₹${Number(franchise.purse_remaining_cr).toFixed(2)} Cr available; your maximum valid bid is ₹${maxBid.toFixed(2)} Cr`,
          });
        }
        if (amt < minimumBid - 0.000001) {
          await client.query('ROLLBACK');
          return socket.emit('error', {
            message: state.current_bidder_id
              ? `Minimum next bid is ₹${minimumBid.toFixed(2)} Cr`
              : `Opening bid is ₹${MIN_BID_FLOOR_CR.toFixed(2)} Cr`,
          });
        }
        if (amt > Number(franchise.purse_remaining_cr)) {
          await client.query('ROLLBACK');
          return socket.emit('error', {
            message: `Insufficient purse: ₹${Number(franchise.purse_remaining_cr).toFixed(2)} Cr available, bid is ₹${amt.toFixed(2)} Cr`,
          });
        }
        if (!canBid(franchise.purse_remaining_cr, amt, minRequiredLeft)) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: `Purse guardrail: max bid ₹${maxBid.toFixed(2)} Cr` });
        }

        await client.query(
          `UPDATE auction_state SET current_bid_cr=$1, current_bidder_id=$2,
             timer_ends_at=NOW() + ($3 * INTERVAL '1 second'), updated_at=NOW() WHERE room_id=$4`,
          [amt, franchiseId, timerSeconds, roomId]);
        await client.query(
          `UPDATE players SET current_bid_cr=$1, current_bidder_id=$2 WHERE id=$3`,
          [amt, franchiseId, playerId]);
        await client.query(
          `INSERT INTO bids (player_id, franchise_id, amount_cr) VALUES ($1,$2,$3)`,
          [playerId, franchiseId, amt]);
        await client.query('COMMIT');
        committed = true;
        try {
          await setAuctionRoom(`room:player:${playerId}`, {
            playerId, status: 'bidding', currentBid: amt, currentBidderId: franchiseId,
            timerEndsAt: Date.now() + timerSeconds * 1000, baseCr: MIN_BID_FLOOR_CR,
          }, 300);
        } catch (err) {
          console.error('Failed to update auction room cache', err);
        }

        clearTimer(playerId);
        startTimer(playerId, amt, roomId, timerSeconds * 1000);

        io.to(auctionRoom(roomId)).emit('bidPlaced', {
          playerId, amount: amt, franchiseId, franchise: franchise.short_code,
          participantName: participant.display_name, currentBid: amt, timerSeconds,
        });
      } catch (err) {
        if (client && !committed) await client.query('ROLLBACK');
        console.error('bid error', err);
        socket.emit('error', { message: committed ? 'Bid saved but could not fully sync' : 'Bid failed' });
      } finally {
        client?.release();
      }
    });

    // ---------- Chat ----------
    socket.on('chatMessage', async ({ message }) => {
      try {
        const participant = socket.data.participant;
        if (!participant) return socket.emit('error', { message: 'Join the auction room before chatting.' });
        const roomId = participant.room_id;
        const cleanMessage = typeof message === 'string' ? message.trim().slice(0, 500) : '';
        if (!cleanMessage) return socket.emit('error', { message: 'Message cannot be empty.' });
        const { rows } = await query(
          `INSERT INTO chat_messages (room_id, franchise_id, sender_name, message) VALUES ($1,$2,$3,$4) RETURNING *`,
          [roomId, participant.franchise_id, participant.display_name, cleanMessage]);
        const { rows: team } = await query(
          `SELECT short_code FROM franchises WHERE id=$1 AND room_id=$2`, [participant.franchise_id, roomId]);
        io.to(auctionRoom(roomId)).emit('chatMessage', { ...rows[0], franchise: team[0]?.short_code });
      } catch (err) {
        console.error('chat error', err);
        socket.emit('error', { message: 'Chat message could not be sent.' });
      }
    });

    // ---------- Set auction mode (draft / auction) ----------
    socket.on('setMode', async ({ mode }) => {
      try {
        if (!socket.data.participant?.is_host) {
          return socket.emit('error', { message: 'Only the host can change the auction mode.' });
        }
        const roomId = socket.data.participant.room_id;
        if (!['auction', 'draft'].includes(mode)) {
          return socket.emit('error', { message: 'Invalid mode' });
        }
        const { rows: currentStates } = await query(
          `SELECT status, current_player_id FROM auction_state WHERE room_id=$1`, [roomId]);
        if (currentStates[0]?.status === 'completed') {
          return socket.emit('error', { message: 'This auction has been concluded and cannot be restarted.' });
        }
        if (!currentStates.length || currentStates[0].status !== 'idle' || currentStates[0].current_player_id) {
          return socket.emit('error', { message: 'Change modes only before the next player starts.' });
        }
        if (mode === 'draft') {
          const { rows: frs } = await query(`SELECT id FROM franchises WHERE room_id=$1 ORDER BY name`, [roomId]);
          const order = frs.map((_, i) => i + 1);
          await query(
            `UPDATE auction_state SET mode=$1, auto_advance=FALSE, draft_round=1, draft_pick_order=ARRAY[${order.join(',')}]::int[],
               draft_turn_franchise_id=$2, status='idle', current_player_id=NULL, current_bid_cr=0,
               auction_queue_shuffled=FALSE,
               current_bidder_id=NULL, timer_ends_at=NULL, paused_remaining_seconds=NULL, updated_at=NOW() WHERE room_id=$3`,
            [mode, frs[0].id, roomId]
          );
        } else {
          await query(
            `WITH shuffled AS (
               SELECT id, (ROW_NUMBER() OVER (PARTITION BY auction_set ORDER BY random()) - 1)::int AS new_order
               FROM players WHERE room_id=$1 AND status='unsold'
             )
             UPDATE players player SET auction_order=shuffled.new_order
             FROM shuffled WHERE player.id=shuffled.id`,
            [roomId]
          );
          await query(
            `UPDATE auction_state SET mode=$1, auto_advance=FALSE, draft_turn_franchise_id=NULL, draft_round=1,
               draft_pick_order='{}'::int[], status='idle', current_player_id=NULL, current_bid_cr=0,
               current_set=1, current_order=0, auction_queue_shuffled=TRUE,
               current_bidder_id=NULL, timer_ends_at=NULL, paused_remaining_seconds=NULL, updated_at=NOW() WHERE room_id=$2`,
            [mode, roomId]
          );
        }
        io.to(auctionRoom(roomId)).emit('modeChanged', { mode });
        io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
      } catch (err) {
        console.error('setMode error', err);
        socket.emit('error', { message: 'Failed to set mode' });
      }
    });

    // ---------- Draft pick ----------
    socket.on('draftPick', async ({ playerId }) => {
      const participant = socket.data.participant;
      if (!participant) return socket.emit('error', { message: 'Join the auction room before drafting.' });
      const franchiseId = participant.franchise_id;
      const roomId = participant.room_id;
      let client;
      let committed = false;
      try {
        client = await getClient();
        await client.query('BEGIN');
        const { rows: stateRows } = await client.query(
          `SELECT * FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
        if (!stateRows.length) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'No auction state' });
        }
        const st = stateRows[0];
        if (st.mode !== 'draft') {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Not in draft mode' });
        }
        const { rows: players } = await client.query(
          `SELECT * FROM players WHERE id=$1 AND room_id=$2 AND status='unsold' FOR UPDATE`, [playerId, roomId]);
        if (!players.length) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Player not available' });
        }
        const player = players[0];
        const draftPrice = Number(player.current_ipl_price_cr ?? MIN_BID_FLOOR_CR);

        const { rows: frs } = await client.query(
          `SELECT purse_remaining_cr, short_code FROM franchises WHERE id=$1 AND room_id=$2 FOR UPDATE`,
          [franchiseId, roomId]);
        if (!frs.length) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Franchise not found' });
        }
        const franchise = frs[0];
        const { rows: squad } = await client.query(
          `SELECT COUNT(*) AS cnt,
                  COUNT(*) FILTER (WHERE acquisition_type='draft') AS draft_cnt
           FROM franchise_players WHERE franchise_id=$1`, [franchiseId]);
        const summary = { count: parseInt(squad[0].cnt, 10), overseas: 0 };
        const draftOrder = parseInt(squad[0].draft_cnt, 10) + 1;
        const minRequiredLeft = MIN_SQUAD - summary.count;
        if (summary.count >= MAX_SQUAD) {
          await client.query('ROLLBACK');
          return socket.emit('error', { message: 'Squad full' });
        }
        if (!canBid(franchise.purse_remaining_cr, draftPrice, minRequiredLeft)) {
          await client.query('ROLLBACK');
          return socket.emit('error', {
            message: `Insufficient purse: ₹${Number(franchise.purse_remaining_cr).toFixed(2)} Cr available, player costs ₹${draftPrice.toFixed(2)} Cr`,
          });
        }

        await client.query(
          `UPDATE franchises SET purse_remaining_cr = purse_remaining_cr - $1 WHERE id=$2`,
          [draftPrice, franchiseId]);
        await client.query(
          `INSERT INTO franchise_players (franchise_id, player_id, acquisition_type, purchase_price_cr, slab_deduction_cr, draft_order)
           VALUES ($1,$2,'draft',$3,$3,$4)`,
          [franchiseId, playerId, draftPrice, draftOrder]);
        await client.query(
          `UPDATE players SET status='sold', sold_to_id=$1, sold_price_cr=$2 WHERE id=$3`,
          [franchiseId, draftPrice, playerId]);

        await client.query('COMMIT');
        committed = true;

        io.to(auctionRoom(roomId)).emit('draftPicked', {
          player, franchiseId, franchise: franchise.short_code, participantName: participant.display_name,
          price: draftPrice, draftOrder,
        });
        try {
          io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
          io.to(auctionRoom(roomId)).emit('franchiseUpdated', {
            franchiseId, purse: franchise.purse_remaining_cr - draftPrice, squadCount: summary.count + 1,
          });
        } catch (err) {
          console.error('Failed to broadcast updated draft state', err);
        }
      } catch (err) {
        if (client && !committed) await client.query('ROLLBACK');
        console.error('draftPick error', err);
        socket.emit('error', { message: 'Draft pick failed' });
      } finally {
        client?.release();
      }
    });

    // ---------- RTM: previous franchise decides to use or skip RTM ----------
    socket.on('rtmDecide', async ({ playerId, decision }) => {
      try {
        const participant = socket.data.participant;
        if (!participant) return socket.emit('error', { message: 'Join the auction room before using RTM.' });
        const franchiseId = participant.franchise_id;
        const roomId = participant.room_id;
        const st = await getAuctionRoom(`room:player:${playerId}`);
        if (!st || st.status !== 'rtm' || st.step !== RTM_STEP_ASK_PREVIOUS) {
          return socket.emit('error', { message: 'RTM not in ask state' });
        }
        if (st.previousFranchiseId !== franchiseId) {
          return socket.emit('error', { message: 'Only previous franchise can decide RTM' });
        }
        if (decision === 'skip') {
          await finalizeSale(playerId, st.currentBidderId, st.currentBid, 'auction', roomId);
          return;
        }
        if (decision === 'use') {
          await setAuctionRoom(`room:player:${playerId}`, {
            ...st, step: RTM_STEP_FINAL_RAISE,
            timerEndsAt: Date.now() + 20000,
          }, 300);
          scheduleRtmStep(playerId, RTM_STEP_FINAL_RAISE, roomId, 20000);
          const { rows: bidderF } = await query(
            `SELECT * FROM franchises WHERE id=$1 AND room_id=$2`, [st.currentBidderId, roomId]);
          io.to(auctionRoom(roomId)).emit('rtmFinalRaise', {
            playerId, currentBid: st.currentBid, highestBidder: bidderF[0], raiseSeconds: 20,
          });
        }
      } catch (err) {
        console.error('rtmDecide error', err);
        socket.emit('error', { message: 'RTM decision failed' });
      }
    });

    // ---------- RTM: highest bidder final raise ----------
    socket.on('rtmRaise', async ({ playerId, amount }) => {
      try {
        const participant = socket.data.participant;
        if (!participant) return socket.emit('error', { message: 'Join the auction room before using RTM.' });
        const franchiseId = participant.franchise_id;
        const roomId = participant.room_id;
        const amt = Number(amount);
        const st = await getAuctionRoom(`room:player:${playerId}`);
        if (!st || st.step !== RTM_STEP_FINAL_RAISE) {
          return socket.emit('error', { message: 'Not in final raise state' });
        }
        if (st.currentBidderId !== franchiseId) {
          return socket.emit('error', { message: 'Only highest bidder can raise' });
        }
        if (amt <= st.currentBid) return socket.emit('error', { message: 'Raise must exceed current bid' });
        await setAuctionRoom(`room:player:${playerId}`, { ...st, finalRaiseCr: amt }, 300);
        await askMatchOrDecline(playerId, roomId, { ...st, finalRaiseCr: amt });
      } catch (err) {
        console.error('rtmRaise error', err);
        socket.emit('error', { message: 'RTM raise failed' });
      }
    });

    // ---------- RTM: previous franchise match or decline ----------
    socket.on('rtmFinalDecide', async ({ playerId, decision }) => {
      try {
        const participant = socket.data.participant;
        if (!participant) return socket.emit('error', { message: 'Join the auction room before using RTM.' });
        const franchiseId = participant.franchise_id;
        const roomId = participant.room_id;
        const st = await getAuctionRoom(`room:player:${playerId}`);
        if (!st || st.step !== RTM_STEP_MATCH_OR_DECLINE) {
          return socket.emit('error', { message: 'Not in match/decline state' });
        }
        if (st.previousFranchiseId !== franchiseId) {
          return socket.emit('error', { message: 'Only previous franchise can decide' });
        }
        const finalPrice = st.finalRaiseCr || st.currentBid;
        if (decision === 'match') {
          await finalizeSale(playerId, st.previousFranchiseId, finalPrice, 'rtm', roomId);
        } else {
          await finalizeSale(playerId, st.currentBidderId, finalPrice, 'auction', roomId);
        }
      } catch (err) {
        console.error('rtmFinalDecide error', err);
        socket.emit('error', { message: 'RTM final decision failed' });
      }
    });

    // ---------- Auctioneer: move to next player ----------
    socket.on('nextPlayer', async () => {
      try {
        if (!socket.data.participant?.is_host) {
          return socket.emit('error', { message: 'Only the host can move to the next player.' });
        }
        const roomId = socket.data.participant.room_id;
        const { rows: states } = await query(
          `SELECT mode, status, auto_advance FROM auction_state WHERE room_id=$1`, [roomId]);
        if (!states.length || states[0].mode !== 'auction' || states[0].status !== 'idle' || states[0].auto_advance) {
          return socket.emit('error', { message: 'Finish the current player before moving on' });
        }
        const { rows } = await query(
          `SELECT p.id FROM players p
           JOIN auction_state s ON s.room_id=p.room_id
           WHERE p.room_id=$1 AND p.status='unsold'
             AND (p.auction_set > s.current_set
                  OR (p.auction_set=s.current_set AND p.auction_order >= s.current_order))
           ORDER BY p.auction_set, p.auction_order LIMIT 1`,
          [roomId]);
        if (!rows.length) {
          await query(
            `UPDATE auction_state SET status='completed', auto_advance=FALSE, updated_at=NOW() WHERE room_id=$1`,
            [roomId]);
          await saveAuctionRoomResult(roomId);
          io.to(auctionRoom(roomId)).emit('auctionCompleted');
          return;
        }
        await startAuctionPlayer(rows[0].id, roomId);
      } catch (err) {
        if (!(err instanceof AuctionActionError)) console.error('nextPlayer error', err);
        socket.emit('error', { message: err instanceof AuctionActionError ? err.message : 'Failed to start next player' });
      }
    });

    socket.on('hostAuctionControl', async ({ action, seconds }) => {
      if (!socket.data.participant?.is_host) {
        return socket.emit('error', { message: 'Only the host can control the auction.' });
      }
      const roomId = socket.data.participant.room_id;
      if (!['start', 'stop', 'setTimer', 'pause', 'resume', 'conclude'].includes(action)) {
        return socket.emit('error', { message: 'Unknown host action.' });
      }
      try {
        if (action === 'start') {
          const client = await getClient();
          let state;
          try {
            await client.query('BEGIN');
            const { rows } = await client.query(
              `SELECT * FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
            state = rows[0];
            if (state?.status === 'completed') {
              await client.query('ROLLBACK');
              return socket.emit('error', { message: 'This auction has been concluded and cannot be restarted.' });
            }
            if (!state || !['idle', 'bidding'].includes(state.status) ||
                (state.status === 'bidding' && !state.current_player_id) ||
                (state.status !== 'bidding' && state.current_player_id)) {
              await client.query('ROLLBACK');
              return socket.emit('error', { message: 'The auction cannot start while paused or in RTM.' });
            }
            const resetQueue = !state.auction_queue_shuffled;
            if (resetQueue) {
                await client.query(
                  `WITH shuffled AS (
                     SELECT id, (ROW_NUMBER() OVER (PARTITION BY auction_set ORDER BY random()) - 1)::int AS new_order
                     FROM players WHERE room_id=$1 AND status='unsold'
                   )
                   UPDATE players player SET auction_order=shuffled.new_order
                   FROM shuffled WHERE player.id=shuffled.id`,
                  [roomId]
                );
            }
            await client.query(
              `UPDATE auction_state SET mode='auction', auto_advance=TRUE,
                   status=CASE WHEN $1 THEN 'idle' ELSE status END,
                   current_set=CASE WHEN $1 THEN 1 ELSE current_set END,
                   current_order=CASE WHEN $1 THEN 0 ELSE current_order END,
                   current_bid_cr=CASE WHEN $1 THEN 0 ELSE current_bid_cr END,
                   current_bidder_id=CASE WHEN $1 THEN NULL ELSE current_bidder_id END,
                   timer_ends_at=CASE WHEN $1 THEN NULL ELSE timer_ends_at END,
                   paused_remaining_seconds=CASE WHEN $1 THEN NULL ELSE paused_remaining_seconds END,
                   auction_queue_shuffled=TRUE,
                 updated_at=NOW() WHERE room_id=$2`,
                [resetQueue, roomId]);
            await client.query('COMMIT');
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          } finally {
            client.release();
          }
          io.to(auctionRoom(roomId)).emit('modeChanged', { mode: 'auction' });
          if (!state.current_player_id) {
            clearAutomaticAdvance(roomId);
            await advanceAutomaticAuction(roomId);
          }
        } else if (action === 'stop') {
          clearAutomaticAdvance(roomId);
          const { rows } = await query(
            `UPDATE auction_state SET auto_advance=FALSE, updated_at=NOW()
             WHERE room_id=$1 AND status <> 'completed' RETURNING id`,
            [roomId]);
          if (!rows.length) return socket.emit('error', { message: 'This auction has already been concluded.' });
        } else if (action === 'setTimer') {
          const timerSeconds = Number(seconds);
          if (![5, 10, 15].includes(timerSeconds)) {
            return socket.emit('error', { message: 'Bid timer must be 5, 10, or 15 seconds.' });
          }
          const { rows } = await query(
            `UPDATE auction_state
             SET bid_timer_seconds=$1,
                 timer_ends_at=CASE WHEN status='bidding' THEN NOW() + ($1::int * INTERVAL '1 second') ELSE timer_ends_at END,
                 paused_remaining_seconds=CASE WHEN status='paused' AND current_player_id IS NOT NULL THEN $1 ELSE paused_remaining_seconds END,
                 updated_at=NOW()
             WHERE room_id=$2 AND status <> 'completed' RETURNING *`,
            [timerSeconds, roomId]
          );
          const state = rows[0];
          if (!state) return socket.emit('error', { message: 'This auction has already been concluded.' });
          if (state?.status === 'bidding' && state.current_player_id) {
            const timerEndsAt = new Date(state.timer_ends_at).getTime();
            const room = await getAuctionRoom(`room:player:${state.current_player_id}`);
            if (room) await setAuctionRoom(`room:player:${state.current_player_id}`, { ...room, timerEndsAt }, 300);
            startTimer(state.current_player_id, Number(state.current_bid_cr), roomId, timerSeconds * 1000);
          }
        } else if (action === 'pause') {
          clearAutomaticAdvance(roomId);
          const client = await getClient();
          let pausedPlayerId = null;
          try {
            await client.query('BEGIN');
            const { rows: lockedStates } = await client.query(
              `SELECT * FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
            const lockedState = lockedStates[0];
            if (!lockedState || lockedState.status === 'completed') {
              await client.query('ROLLBACK');
              return socket.emit('error', { message: 'A completed auction cannot be paused.' });
            }
            if (lockedState.status !== 'paused') {
              const room = lockedState.current_player_id
                ? await getAuctionRoom(`room:player:${lockedState.current_player_id}`)
                : null;
              const timerEndsAt = room?.timerEndsAt ?? lockedState.timer_ends_at;
              const remainingSeconds = timerEndsAt
                ? Math.max(1, Math.ceil((new Date(timerEndsAt).getTime() - Date.now()) / 1000))
                : null;
              await client.query(
                `UPDATE auction_state SET status='paused', timer_ends_at=NULL,
                   paused_remaining_seconds=$1, updated_at=NOW() WHERE room_id=$2`,
                [remainingSeconds, roomId]);
              pausedPlayerId = lockedState.current_player_id;
            }
            await client.query('COMMIT');
            if (pausedPlayerId) clearTimer(pausedPlayerId);
          } catch (err) {
            await client.query('ROLLBACK');
            throw err;
          } finally {
            client.release();
          }
        } else if (action === 'resume') {
          const { rows } = await query(`SELECT * FROM auction_state WHERE room_id=$1`, [roomId]);
          const state = rows[0];
          if (!state || state.status !== 'paused') {
            return socket.emit('error', { message: 'The auction is not paused.' });
          }
          if (state.current_player_id) {
            const playerId = state.current_player_id;
            const room = await getAuctionRoom(`room:player:${playerId}`);
            const remainingSeconds = Math.max(1, Number(state.paused_remaining_seconds) || Number(state.bid_timer_seconds) || DEFAULT_TIMER_SECONDS);
            if (room?.status === 'rtm') {
              const resumedRoom = { ...room, timerEndsAt: Date.now() + remainingSeconds * 1000 };
              await setAuctionRoom(`room:player:${playerId}`, resumedRoom, 300);
              await query(
                `UPDATE auction_state SET status='rtm', paused_remaining_seconds=NULL, updated_at=NOW() WHERE room_id=$1`,
                [roomId]);
              scheduleRtmStep(playerId, resumedRoom.step, roomId, remainingSeconds * 1000);
            } else {
              const timerEndsAt = Date.now() + remainingSeconds * 1000;
              await query(
                `UPDATE auction_state SET status='bidding', timer_ends_at=to_timestamp($1 / 1000.0),
                   paused_remaining_seconds=NULL, updated_at=NOW() WHERE room_id=$2`,
                [timerEndsAt, roomId]);
              const resumedRoom = room ?? {
                playerId, status: 'bidding', currentBid: Number(state.current_bid_cr),
                currentBidderId: state.current_bidder_id, baseCr: Number(state.current_bid_cr),
              };
              await setAuctionRoom(`room:player:${playerId}`, {
                ...resumedRoom, status: 'bidding', timerEndsAt,
              }, 300);
              startTimer(playerId, Number(state.current_bid_cr), roomId, remainingSeconds * 1000);
            }
          } else {
            await query(`UPDATE auction_state SET status='idle', paused_remaining_seconds=NULL, updated_at=NOW() WHERE room_id=$1`, [roomId]);
            if (state.auto_advance) scheduleAutomaticAdvance(roomId);
          }
        } else {
          clearAutomaticAdvance(roomId);
          const client = await getClient();
          let state;
          let unsoldPlayer = null;
          let committed = false;
          try {
            await client.query('BEGIN');
            const { rows } = await client.query(
              `SELECT * FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
            state = rows[0];
            if (!state) throw new Error('Auction state is missing');
            if (state.status === 'completed') {
              await client.query('ROLLBACK');
              return socket.emit('error', { message: 'This auction has already been concluded.' });
            }
            if (state.current_player_id && !state.current_bidder_id) {
              const { rows: unsoldPlayers } = await client.query(
                `UPDATE players SET status='passed', current_bid_cr=0, current_bidder_id=NULL WHERE id=$1 AND room_id=$2 RETURNING *`,
                [state.current_player_id, roomId]);
              if (!unsoldPlayers[0]) throw new Error(`Auctioned player ${state.current_player_id} was not found when marking unsold`);
              unsoldPlayer = unsoldPlayers[0];
              await client.query(
                `UPDATE auction_state SET status='completed', auto_advance=FALSE, current_player_id=NULL, current_bid_cr=0,
                   current_bidder_id=NULL, timer_ends_at=NULL, paused_remaining_seconds=NULL,
                   updated_at=NOW() WHERE room_id=$1`, [roomId]);
            } else if (state.current_player_id && state.current_bidder_id) {
              await client.query(
                `UPDATE auction_state SET status='paused', auto_advance=FALSE, timer_ends_at=NULL,
                   paused_remaining_seconds=NULL, updated_at=NOW() WHERE room_id=$1`, [roomId]);
            } else {
              await client.query(
                `UPDATE auction_state SET status='completed', auto_advance=FALSE, timer_ends_at=NULL,
                   paused_remaining_seconds=NULL, updated_at=NOW() WHERE room_id=$1`, [roomId]);
            }
            await client.query('COMMIT');
            committed = true;
          } catch (err) {
            if (!committed) await client.query('ROLLBACK');
            throw err;
          } finally {
            client.release();
          }
          if (unsoldPlayer) io.to(auctionRoom(roomId)).emit('playerUnsold', { player: unsoldPlayer });
          if (state.current_player_id) clearTimer(state.current_player_id);
          if (state.current_player_id && state.current_bidder_id) {
            await finalizeSale(
              state.current_player_id,
              state.current_bidder_id,
              Number(state.current_bid_cr),
              'auction',
              roomId,
              true
            );
          }
          const { rows: completedState } = await query(
            `SELECT status FROM auction_state WHERE room_id=$1`, [roomId]);
          if (completedState[0]?.status === 'completed') await saveAuctionRoomResult(roomId);
          if (state.current_player_id) await delAuctionRoom(`room:player:${state.current_player_id}`);
          io.to(auctionRoom(roomId)).emit('auctionCompleted');
        }
        io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
        io.to(auctionRoom(roomId)).emit('hostControl', { action });
      } catch (err) {
        console.error('Host auction control failed', err);
        socket.emit('error', { message: 'The host action could not be completed.' });
      }
    });

  });
}

export function getIO() { return io; }

async function squadSummaryDB(franchiseId) {
  const r = await query(
    `SELECT COUNT(*) AS cnt FROM franchise_players fp WHERE fp.franchise_id=$1`, [franchiseId]);
  return { count: parseInt(r.rows[0].cnt, 10), overseas: 0 };
}

function clearTimer(playerId) {
  if (activeTimers[playerId]) { clearTimeout(activeTimers[playerId]); activeTimers[playerId] = null; }
}

function scheduleTimer(playerId, delayMs, callback) {
  clearTimer(playerId);
  activeTimers[playerId] = setTimeout(async () => {
    activeTimers[playerId] = null;
    try {
      await callback();
    } catch (err) {
      console.error(`Auction timer failed for player ${playerId}`, err);
    }
  }, delayMs);
}

function startTimer(playerId, currentBid, roomId, delayMs = DEFAULT_TIMER_SECONDS * 1000) {
  scheduleTimer(playerId, delayMs, () => endBidding(playerId, roomId));
}

function scheduleRtmStep(playerId, step, roomId, delayMs) {
  scheduleTimer(playerId, delayMs, async () => {
    const state = await getAuctionRoom(`room:player:${playerId}`);
    if (!state || state.step !== step) return;
    if (step === RTM_STEP_ASK_PREVIOUS) {
      await finalizeSale(playerId, state.currentBidderId, state.currentBid, 'auction', roomId);
    } else if (step === RTM_STEP_FINAL_RAISE && !state.finalRaiseCr) {
      const finalState = { ...state, finalRaiseCr: state.currentBid };
      await setAuctionRoom(`room:player:${playerId}`, finalState, 300);
      await askMatchOrDecline(playerId, roomId, finalState);
    } else if (step === RTM_STEP_MATCH_OR_DECLINE) {
      await finalizeSale(
        playerId,
        state.currentBidderId,
        state.finalRaiseCr || state.currentBid,
        'auction',
        roomId
      );
    }
  });
}

async function endBidding(playerId, roomId) {
  activeTimers[playerId] = null;
  const { rows: stateRows } = await query(
    `UPDATE auction_state SET status='paused', timer_ends_at=NULL, updated_at=NOW()
     WHERE room_id=$2 AND status='bidding' AND current_player_id=$1 RETURNING *`, [playerId, roomId]);
  if (!stateRows.length) return;
  const state = stateRows[0];

  const { rows: players } = await query(
    `SELECT p.*, f.short_code AS prev_code, pf.name AS prev_name FROM players p
     LEFT JOIN franchises f ON f.id = p.previous_franchise_id
     LEFT JOIN franchises pf ON pf.id = p.previous_franchise_id AND pf.room_id=p.room_id
     WHERE p.id=$1 AND p.room_id=$2`, [playerId, roomId]);
  if (!players.length) return;
  const player = players[0];
  const currentBid = Number(state.current_bid_cr || player.current_bid_cr || 0);
  const highestBidderId = state.current_bidder_id;

  if (highestBidderId) {
    await finalizeSale(playerId, highestBidderId, currentBid, 'auction', roomId, false, true);
  } else {
    const client = await getClient();
    let unsoldPlayer;
    let committed = false;
    try {
      await client.query('BEGIN');
      const { rows: states } = await client.query(
        `SELECT status, current_player_id FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
      if (!states.length || states[0].status !== 'paused' || states[0].current_player_id !== playerId) {
        await client.query('ROLLBACK');
        return;
      }
      const { rows: unsoldPlayers } = await client.query(
        `UPDATE players SET status='passed', current_bid_cr=0, current_bidder_id=NULL
         WHERE id=$1 AND room_id=$2 AND status='unsold' RETURNING *`, [playerId, roomId]);
      if (!unsoldPlayers[0]) throw new Error(`Auctioned player ${playerId} was not found when marking unsold`);
      unsoldPlayer = unsoldPlayers[0];
      await client.query(
        `UPDATE auction_state SET status='idle', current_player_id=NULL, current_bid_cr=0,
         current_bidder_id=NULL, updated_at=NOW() WHERE room_id=$1 AND current_player_id=$2`,
        [roomId, playerId]);
      await client.query('COMMIT');
      committed = true;
    } catch (err) {
      if (!committed) await client.query('ROLLBACK');
      throw err;
    } finally {
      client.release();
    }
    await delAuctionRoom(`room:player:${playerId}`);
    io.to(auctionRoom(roomId)).emit('playerUnsold', { player: unsoldPlayer });
    io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
    scheduleAutomaticAdvance(roomId);
  }
}

async function finalizeSale(playerId, winnerId, priceCr, type, roomId, concludeAuction = false, timerExpired = false) {
  clearTimer(playerId);
  const client = await getClient();
  let committed = false;
  let winner;
  let auctionedPlayer;
  let summary;
  let unavailable = false;
  try {
    await client.query('BEGIN');
    const { rows: states } = await client.query(`SELECT * FROM auction_state WHERE room_id=$1 FOR UPDATE`, [roomId]);
    if (!states.length || states[0].current_player_id !== playerId ||
        states[0].status === 'completed' || (states[0].status === 'paused' && !concludeAuction && !timerExpired)) {
      await client.query('ROLLBACK');
      return;
    }
    const { rows: players } = await client.query(
      `SELECT * FROM players WHERE id=$1 AND room_id=$2 AND status='unsold' FOR UPDATE`, [playerId, roomId]);
    if (!players.length) {
      await client.query('ROLLBACK');
      return;
    }
    auctionedPlayer = players[0];
    const { rows: franchises } = await client.query(
      `SELECT * FROM franchises WHERE id=$1 AND room_id=$2 FOR UPDATE`, [winnerId, roomId]);
    if (!franchises.length) {
      await client.query('ROLLBACK');
      return;
    }
    winner = franchises[0];
    const { rows: owner } = await client.query(
      `SELECT display_name FROM auction_participants WHERE franchise_id=$1 AND room_id=$2`, [winnerId, roomId]);
    winner.participant_name = owner[0]?.display_name ?? null;
    const { rows: squad } = await client.query(
      `SELECT COUNT(*) AS cnt FROM franchise_players WHERE franchise_id=$1`, [winnerId]);
    summary = { count: parseInt(squad[0].cnt, 10), overseas: 0 };
    const minRequiredLeft = MIN_SQUAD - summary.count;
    unavailable = summary.count >= MAX_SQUAD || !canBid(winner.purse_remaining_cr, priceCr, minRequiredLeft);

    if (unavailable) {
      await client.query(
        `UPDATE auction_state SET status=CASE WHEN $2 THEN 'completed' ELSE 'idle' END,
            auto_advance=CASE WHEN $2 THEN FALSE ELSE auto_advance END,
           current_player_id=NULL, current_bid_cr=0,
           current_bidder_id=NULL, timer_ends_at=NULL, updated_at=NOW() WHERE room_id=$1`,
        [roomId, concludeAuction]);
      await client.query(
        `UPDATE players SET status='passed', current_bid_cr=0, current_bidder_id=NULL WHERE id=$1 AND room_id=$2`,
        [playerId, roomId]);
    } else {
      const { rows: updatedFranchises } = await client.query(
        `UPDATE franchises SET purse_remaining_cr = purse_remaining_cr - $1
         WHERE id=$2 AND room_id=$3 RETURNING purse_remaining_cr`, [priceCr, winnerId, roomId]);
      await client.query(
        `INSERT INTO franchise_players
           (franchise_id, player_id, acquisition_type, purchase_price_cr, slab_deduction_cr)
         VALUES ($1,$2,$3,$4,$5)`, [winnerId, playerId, type, priceCr, priceCr]);
      await client.query(
        `UPDATE players SET status='sold', sold_to_id=$1, sold_price_cr=$2,
           current_bid_cr=$2, current_bidder_id=$1 WHERE id=$3 AND room_id=$4`, [winnerId, priceCr, playerId, roomId]);
      await client.query(`DELETE FROM rtm_claims WHERE player_id=$1`, [playerId]);
      await client.query(
        `UPDATE auction_state SET status=CASE WHEN $2 THEN 'completed' ELSE 'idle' END,
           auto_advance=CASE WHEN $2 THEN FALSE ELSE auto_advance END,
           current_player_id=NULL, current_bid_cr=0, current_bidder_id=NULL,
           timer_ends_at=NULL, updated_at=NOW() WHERE room_id=$1`, [roomId, concludeAuction]);
      winner.purse_remaining_cr = updatedFranchises[0].purse_remaining_cr;
    }
    await client.query('COMMIT');
    committed = true;
  } catch (err) {
    if (!committed) await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  await delAuctionRoom(`room:player:${playerId}`);
  if (unavailable) {
    io.to(auctionRoom(roomId)).emit('playerUnsold', {
      player: { ...auctionedPlayer, status: 'passed' },
      reason: 'Winner cannot afford / squad full',
    });
    io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
    if (!concludeAuction) scheduleAutomaticAdvance(roomId);
    return;
  }
  const { rows: wPlayer } = await query(`SELECT * FROM players WHERE id=$1 AND room_id=$2`, [playerId, roomId]);
  io.to(auctionRoom(roomId)).emit('playerSold', {
    player: wPlayer[0], winner: winner.short_code, winnerName: winner.participant_name, price: priceCr, type,
  });
  io.to(auctionRoom(roomId)).emit('franchiseUpdated', {
    franchiseId: winnerId, purse: winner.purse_remaining_cr, squadCount: summary.count + 1,
  });
  io.to(auctionRoom(roomId)).emit('auctionState', await getAuctionStatePayload(roomId));
  scheduleAutomaticAdvance(roomId);
}

async function askMatchOrDecline(playerId, roomId, st) {
  await setAuctionRoom(`room:player:${playerId}`, {
    ...st, step: RTM_STEP_MATCH_OR_DECLINE,
    timerEndsAt: Date.now() + 20000,
  }, 300);
  scheduleRtmStep(playerId, RTM_STEP_MATCH_OR_DECLINE, roomId, 20000);
  const { rows: prevF } = await query(
    `SELECT * FROM franchises WHERE id=$1 AND room_id=$2`, [st.previousFranchiseId, roomId]);
  const { rows: bidderF } = await query(
    `SELECT * FROM franchises WHERE id=$1 AND room_id=$2`, [st.currentBidderId, roomId]);
  io.to(auctionRoom(roomId)).emit('rtmMatchOrDecline', {
    playerId, finalPrice: st.finalRaiseCr, highestBidder: bidderF[0],
    previousFranchise: prevF[0], decisionSeconds: 20,
  });
}

async function getAuctionStatePayload(roomId) {
  const { rows } = await query(`SELECT * FROM auction_state WHERE room_id=$1`, [roomId]);
  let state = rows[0] || {};
  if (state.host_participant_id) {
    const { rows: host } = await query(
      `SELECT ap.display_name, f.short_code
       FROM auction_participants ap
       JOIN franchises f ON f.id=ap.franchise_id AND f.room_id=ap.room_id
       WHERE ap.id=$1 AND ap.room_id=$2`,
      [state.host_participant_id, roomId]);
    state.host = host[0] ?? null;
  }
  if (state.current_player_id) {
    const { rows: pl } = await query(
      `SELECT p.id, p.name, p.category, p.base_price_lakh, p.origin, p.player_type, p.current_bid_cr,
              p.current_bidder_id, f.short_code AS bidder_short_code
       FROM players p LEFT JOIN franchises f
         ON f.id = p.current_bidder_id AND f.room_id=p.room_id
       WHERE p.id=$1 AND p.room_id=$2`,
      [state.current_player_id, roomId]);
    state.current_player = pl[0] || null;
  }
  return state;
}

import express from 'express';
import { randomBytes } from 'node:crypto';
import { query, getClient } from './db.js';
import { validateRetentionSelection, computeEffectivePlayerType,
  retentionDeductionCr, MAX_RETENTION_RTM_TOTAL, MIN_SQUAD, MAX_SQUAD, MIN_BID_FLOOR_CR, canBid } from './rules.js';
import { hashParticipantToken, getParticipantByToken } from './participantAuth.js';
import { getIO } from './socket.js';
import { AUCTION_PLAYER_NAMES } from './auctionSets.js';

const router = express.Router();
const isUuid = value => typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);

router.use(async (req, res, next) => {
  try {
    const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
    req.participant = await getParticipantByToken(token);
    const body = req.body ?? {};
    const roomCode = typeof req.query.roomCode === 'string'
      ? req.query.roomCode.trim().toUpperCase()
      : typeof body.roomCode === 'string' ? body.roomCode.trim().toUpperCase() : '';
    req.roomCode = roomCode;
    if (req.participant) {
      req.roomId = req.participant.room_id;
    } else if (roomCode) {
      const { rows } = await query(`SELECT room_id FROM auction_state WHERE room_code=$1`, [roomCode]);
      req.roomId = rows[0]?.room_id ?? null;
    } else {
      const { rows } = await query(`SELECT room_id FROM auction_state ORDER BY id LIMIT 1`);
      req.roomId = rows[0]?.room_id ?? null;
    }
    next();
  } catch (err) {
    next(err);
  }
});

async function requestParticipant(req) {
  if (Object.prototype.hasOwnProperty.call(req, 'participant')) return req.participant;
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  return getParticipantByToken(token);
}

async function squadSummary(franchiseId) {
  const { rows } = await query(
    `SELECT fp.acquisition_type, fp.purchase_price_cr, p.origin, p.player_type,
            p.category, p.name
     FROM franchise_players fp JOIN players p ON p.id = fp.player_id
     WHERE fp.franchise_id = $1`, [franchiseId]);
  let overseas = 0;
  for (const r of rows) if (r.origin === 'Overseas') overseas++;
  return { count: rows.length, overseas, players: rows };
}

async function getFranchiseCapCounts(franchiseId) {
  const { rows } = await query(
    `SELECT acquisition_type, p.player_type, p.origin
     FROM franchise_players fp JOIN players p ON p.id = fp.player_id
     WHERE fp.franchise_id = $1 AND fp.acquisition_type IN ('retention','rtm')`, [franchiseId]);
  return {
    total: rows.length,
    capped: rows.filter(r => r.player_type === 'capped').length,
    uncapped: rows.filter(r => r.player_type === 'uncapped').length,
  };
}

router.get('/franchises', async (req, res) => {
  if (!req.roomId) return res.status(404).json({ error: 'Auction room not found' });
  const { rows } = await query(
    `SELECT f.id, f.name, f.short_code, f.purse_remaining_cr, ap.display_name AS participant_name,
            (SELECT COUNT(*) FROM franchise_players fp WHERE fp.franchise_id = f.id) AS squad_count,
            COALESCE((
              SELECT json_agg(json_build_object(
                'player_id', p.id, 'name', p.name, 'origin', p.origin, 'category', p.category,
                'auction_set', p.auction_set,
                'acquisition_type', fp.acquisition_type, 'purchase_price_cr', fp.purchase_price_cr
              ) ORDER BY p.auction_set, fp.acquired_at, p.name)
              FROM franchise_players fp
              JOIN players p ON p.id=fp.player_id
              WHERE fp.franchise_id=f.id
            ), '[]'::json) AS squad
     FROM franchises f LEFT JOIN auction_participants ap
       ON ap.franchise_id=f.id AND ap.room_id=f.room_id
     WHERE f.room_id=$1 ORDER BY f.name`, [req.roomId]);
  res.json(rows);
});

router.get('/participants/status', async (req, res) => {
  if (!req.roomId) return res.status(404).json({ error: 'Auction room not found' });
  const { rows } = await query(
    `SELECT host_participant_id, room_code FROM auction_state WHERE room_id=$1`, [req.roomId]);
  res.json({
    hostAvailable: !rows[0]?.host_participant_id,
    roomRequired: Boolean(rows[0]?.host_participant_id),
    roomCode: rows[0]?.room_code ?? null,
  });
});

router.post('/participants/join', async (req, res) => {
  const displayName = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  const { franchiseId, claimHost = false } = req.body;
  const clientId = isUuid(req.body.clientId) ? req.body.clientId : null;
  const franchiseShortCode = typeof req.body.shortCode === 'string' ? req.body.shortCode.trim().toUpperCase() : '';
  const roomCode = typeof req.body.roomCode === 'string' ? req.body.roomCode.trim().toUpperCase() : '';
  if (!displayName || displayName.length > 50 || !franchiseId) {
    return res.status(400).json({ error: 'Name (1–50 characters) and team are required' });
  }
  if (typeof claimHost !== 'boolean') return res.status(400).json({ error: 'Invalid host selection' });

  const token = randomBytes(32).toString('hex');
  const client = await getClient();
  try {
    await client.query('BEGIN');
    let roomId;
    let roomCodeForHost = null;
    let state;
    let team;

    if (claimHost && !roomCode) {
      const { rows: sourceTeams } = await client.query(
        `SELECT short_code FROM franchises WHERE room_id=$1 AND short_code=$2`,
        [req.roomId, franchiseShortCode]);
      if (!sourceTeams.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Team not found' });
      }
      const { rows: rooms } = await client.query(`INSERT INTO auction_rooms DEFAULT VALUES RETURNING id`);
      roomId = rooms[0].id;
      roomCodeForHost = randomBytes(8).toString('hex').toUpperCase();
      await client.query(
        `INSERT INTO franchises
           (room_id, name, short_code, purse_remaining_cr, purse_start_cr, min_players, max_players, max_overseas)
         SELECT $1, name, short_code, 120.00, 120.00, min_players, max_players, max_overseas
         FROM franchises WHERE room_id=$2`,
        [roomId, req.roomId]
      );
      await client.query(
        `WITH shuffled_players AS (
           SELECT p.*,
                  (ROW_NUMBER() OVER (PARTITION BY p.auction_set ORDER BY random()) - 1)::int AS shuffled_order
           FROM players p WHERE p.room_id=$2 AND p.name=ANY($3::text[])
         )
         INSERT INTO players
           (room_id, name, short_name, player_type, origin, category, base_price_lakh,
            is_marquee, auction_set, auction_order, bcci_central_contract, last_intl_xi_year,
            status, current_bid_cr, current_bidder_id, sold_to_id, sold_price_cr,
            current_ipl_price_cr, is_retention, is_rtm, previous_franchise_id)
         SELECT $1, p.name, p.short_name, p.player_type, p.origin, p.category, p.base_price_lakh,
            p.is_marquee, p.auction_set, p.shuffled_order, p.bcci_central_contract, p.last_intl_xi_year,
            'unsold', 0, NULL, NULL, NULL, p.current_ipl_price_cr, p.is_retention, p.is_rtm,
            (SELECT new_franchise.id FROM franchises old_franchise
             JOIN franchises new_franchise
               ON new_franchise.room_id=$1 AND new_franchise.short_code=old_franchise.short_code
             WHERE old_franchise.id=p.previous_franchise_id)
         FROM shuffled_players p`,
        [roomId, req.roomId, AUCTION_PLAYER_NAMES]
      );
      const { rows: states } = await client.query(
        `INSERT INTO auction_state
           (room_id, mode, status, current_set, current_order, bid_timer_seconds, room_code, auction_queue_shuffled)
         VALUES ($1, 'auction', 'idle', 1, 0, 15, $2, TRUE) RETURNING *`,
        [roomId, roomCodeForHost]
      );
      state = states[0];
      const { rows: teams } = await client.query(
        `SELECT id, short_code FROM franchises WHERE room_id=$1 AND short_code=$2 FOR UPDATE`,
        [roomId, sourceTeams[0].short_code]
      );
      team = teams[0];
    } else {
      if (!roomCode) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Enter a host invite code or create a new room.' });
      }
      const { rows: states } = await client.query(
        `SELECT * FROM auction_state WHERE room_code=$1 FOR UPDATE`, [roomCode]);
      if (!states.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Auction room not found. Check the invite code.' });
      }
      state = states[0];
      if (state.status === 'completed') {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This auction has been concluded and cannot be joined.' });
      }
      roomId = state.room_id;
      const { rows: teams } = await client.query(
        `SELECT id, short_code FROM franchises WHERE id=$1 AND room_id=$2 FOR UPDATE`,
        [franchiseId, roomId]);
      if (!teams.length) {
        await client.query('ROLLBACK');
        return res.status(404).json({ error: 'Team not found in this room' });
      }
      team = teams[0];
      const { rows: claimed } = await client.query(
        `SELECT display_name FROM auction_participants WHERE franchise_id=$1 AND room_id=$2`,
        [franchiseId, roomId]);
      if (claimed.length) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: `${team.short_code} is already claimed by ${claimed[0].display_name}` });
      }
      if (claimHost && state.host_participant_id) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: 'This auction already has a host' });
      }
      if (claimHost) roomCodeForHost = state.room_code;
    }

    const { rows: participants } = await client.query(
      `INSERT INTO auction_participants (room_id, display_name, franchise_id, token_hash, is_host, client_id)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, display_name, franchise_id, room_id, is_host, client_id`,
      [roomId, displayName, team.id, hashParticipantToken(token), claimHost, clientId]
    );
    if (claimHost) {
      await client.query(
        `UPDATE auction_state SET host_participant_id=$1 WHERE room_id=$2`,
        [participants[0].id, roomId]);
    }
    await client.query('COMMIT');
    res.status(201).json({
      ...participants[0], short_code: team.short_code, token,
      room_code: roomCodeForHost,
    });
    getIO()?.to(`auction:${roomId}`).emit('participantsUpdated');
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '23505') return res.status(409).json({ error: 'That team or host role was just claimed' });
    console.error('Participant join failed', err);
    res.status(500).json({ error: 'Could not join the auction room' });
  } finally {
    client.release();
  }
});

router.get('/participants/me', async (req, res) => {
  const token = req.get('authorization')?.replace(/^Bearer\s+/i, '');
  const participant = await getParticipantByToken(token);
  if (!participant) return res.status(401).json({ error: 'Participant session is invalid' });
  const clientId = isUuid(req.get('x-client-id')) ? req.get('x-client-id') : null;
  await query(
    `UPDATE auction_participants
     SET last_seen_at=NOW(), client_id=COALESCE(client_id, $1)
     WHERE id=$2`,
    [clientId, participant.id]
  );
  res.json({ ...participant, client_id: participant.client_id ?? clientId });
});

router.get('/participants/history', async (req, res) => {
  const participant = await requestParticipant(req);
  if (!participant) return res.status(401).json({ error: 'Participant session is invalid' });
  if (!participant.client_id) return res.json([]);
  const { rows } = await query(
    `SELECT history.room_id, history.completed_at, history.result,
            history.participant_name, history.participant_team
     FROM (
       SELECT DISTINCT ON (rr.room_id)
              rr.room_id, rr.completed_at, rr.result,
              ap.display_name AS participant_name, f.short_code AS participant_team
       FROM auction_room_results rr
       JOIN auction_participants ap ON ap.room_id=rr.room_id AND ap.client_id=$1
       JOIN franchises f ON f.id=ap.franchise_id AND f.room_id=ap.room_id
       ORDER BY rr.room_id, ap.created_at DESC
     ) history
     ORDER BY history.completed_at DESC
     LIMIT 5`,
    [participant.client_id]
  );
  res.json(rows);
});

router.get('/participants/active-rooms', async (req, res) => {
  const participant = await requestParticipant(req);
  if (!participant) return res.status(401).json({ error: 'Participant session is invalid' });
  const { rows } = await query(
    `SELECT DISTINCT ON (ap.room_id)
            ap.room_id, s.room_code, s.mode, s.status, s.updated_at,
            ap.display_name, f.short_code, ap.is_host
     FROM auction_participants ap
     JOIN franchises f ON f.id=ap.franchise_id AND f.room_id=ap.room_id
     JOIN auction_state s ON s.room_id=ap.room_id
     WHERE (ap.id=$1 OR ($2::uuid IS NOT NULL AND ap.client_id=$2))
       AND s.status <> 'completed'
       AND NOT EXISTS (SELECT 1 FROM auction_room_results rr WHERE rr.room_id=ap.room_id)
     ORDER BY ap.room_id, ap.created_at DESC`,
    [participant.id, participant.client_id ?? null]
  );
  res.json(rows);
});

router.post('/participants/active-rooms/:roomId/rejoin', async (req, res) => {
  const participant = await requestParticipant(req);
  if (!participant) return res.status(401).json({ error: 'Participant session is invalid' });
  if (!isUuid(req.params.roomId)) return res.status(400).json({ error: 'Invalid room identifier' });

  const token = randomBytes(32).toString('hex');
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { rows: roomStates } = await client.query(
      `SELECT s.status,
              EXISTS (SELECT 1 FROM auction_room_results rr WHERE rr.room_id=s.room_id) AS has_result
       FROM auction_state s WHERE s.room_id=$1 FOR UPDATE`,
      [req.params.roomId]
    );
    if (!roomStates.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Auction room not found.' });
    }
    if (roomStates[0].status === 'completed' || roomStates[0].has_result) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'This auction has concluded and cannot be rejoined.' });
    }

    const { rows } = await client.query(
      `SELECT ap.id, ap.display_name, ap.franchise_id, ap.room_id, ap.is_host,
              f.short_code, s.room_code, s.mode, s.status, s.updated_at
       FROM auction_participants ap
       JOIN franchises f ON f.id=ap.franchise_id AND f.room_id=ap.room_id
       JOIN auction_state s ON s.room_id=ap.room_id
       WHERE ap.room_id=$1
         AND (ap.id=$2 OR ($3::uuid IS NOT NULL AND ap.client_id=$3))
         AND s.status <> 'completed'
         AND NOT EXISTS (SELECT 1 FROM auction_room_results rr WHERE rr.room_id=ap.room_id)
       ORDER BY ap.created_at DESC
       LIMIT 1
       FOR UPDATE OF ap`,
      [req.params.roomId, participant.id, participant.client_id ?? null]
    );
    if (!rows.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'This active room is not available in this browser.' });
    }

    await client.query(
      `UPDATE auction_participants SET token_hash=$1, last_seen_at=NOW() WHERE id=$2`,
      [hashParticipantToken(token), rows[0].id]
    );
    await client.query('COMMIT');
    res.json({ ...rows[0], token });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Participant room rejoin failed', err);
    res.status(500).json({ error: 'Could not rejoin the active room.' });
  } finally {
    client.release();
  }
});

router.get('/franchises/:id/squad', async (req, res) => {
  const { id } = req.params;
  const { rows: fr } = await query(`SELECT * FROM franchises WHERE id=$1 AND room_id=$2`, [id, req.roomId]);
  if (!fr.length) return res.status(404).json({ error: 'Franchise not found' });
  const summary = await squadSummary(id);
  res.json({ ...fr[0], ...summary });
});

router.get('/players', async (req, res) => {
  const { set, status, category, origin, search, limit = 50, offset = 0 } = req.query;
  let sql = `SELECT p.id, p.name, p.short_name, p.player_type, p.origin, p.category,
                    p.base_price_lakh, p.is_marquee, p.auction_set, p.auction_order,
                    p.status, p.current_bid_cr, p.current_bidder_id, p.sold_to_id,
                    p.current_ipl_price_cr,
                    p.sold_price_cr, f.short_code AS previous_franchise,
                    fb.name AS bidder_name
             FROM players p
             LEFT JOIN franchises f ON f.id = p.previous_franchise_id
             LEFT JOIN franchises fb ON fb.id = p.current_bidder_id
             WHERE p.room_id=$1`;
  const params = [req.roomId];
  if (set) { params.push(set); sql += ` AND p.auction_set = $${params.length}`; }
  if (status) { params.push(status); sql += ` AND p.status = $${params.length}`; }
  if (category) { params.push(category); sql += ` AND p.category = $${params.length}`; }
  if (origin) { params.push(origin); sql += ` AND p.origin = $${params.length}`; }
  if (search) { params.push(`%${search}%`); sql += ` AND p.name ILIKE $${params.length}`; }
  sql += ` ORDER BY p.auction_set, p.auction_order LIMIT $${params.length + 1} OFFSET $${params.length + 2}`;
  params.push(parseInt(limit, 10), parseInt(offset, 10));
  const { rows } = await query(sql, params);
  res.json(rows);
});

router.get('/players/:id', async (req, res) => {
  const { rows } = await query(
    `SELECT p.*, f.short_code AS previous_franchise
    FROM players p LEFT JOIN franchises f ON f.id = p.previous_franchise_id
    WHERE p.id=$1 AND p.room_id=$2`, [req.params.id, req.roomId]);
  if (!rows.length) return res.status(404).json({ error: 'Player not found' });
  res.json(rows[0]);
});

router.get('/auction/state', async (req, res) => {
  const { rows } = await query(`SELECT * FROM auction_state WHERE room_id=$1`, [req.roomId]);
  if (!rows.length) return res.status(404).json({ error: 'Auction state not found' });
  let state = rows[0];
  if (state.host_participant_id) {
    const { rows: host } = await query(
      `SELECT ap.display_name, f.short_code
       FROM auction_participants ap
       JOIN franchises f ON f.id=ap.franchise_id AND f.room_id=ap.room_id
       WHERE ap.id=$1 AND ap.room_id=$2`,
      [state.host_participant_id, req.roomId]);
    state.host = host[0] ?? null;
  }
  if (state.current_player_id) {
    const { rows: pl } = await query(
      `SELECT p.id, p.name, p.category, p.base_price_lakh, p.origin, p.player_type,
              p.is_marquee, p.current_bid_cr, p.current_bidder_id,
              f.short_code AS bidder_short_code
       FROM players p LEFT JOIN franchises f ON f.id = p.current_bidder_id AND f.room_id=p.room_id
       WHERE p.id=$1 AND p.room_id=$2`, [state.current_player_id, req.roomId]);
    state.current_player = pl[0] || null;
  }
  res.json(state);
});

// ---------- Retention / RTM selection ----------
router.post('/retention/select', async (req, res) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { franchiseId, playerId, type = 'retention', actualSalaryCr } = req.body;
    const participant = await requestParticipant(req);
    if (!participant) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Join the auction room first' });
    }
    if (participant.franchise_id !== franchiseId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only manage your registered franchise' });
    }
    if (!franchiseId || !playerId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'franchiseId and playerId required' });
    }
    if (!['retention', 'rtm'].includes(type)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'type must be retention or rtm' });
    }
    const { rows: players } = await client.query(
      `SELECT p.*, f.short_code AS prev_code FROM players p
       LEFT JOIN franchises f ON f.id = p.previous_franchise_id AND f.room_id=p.room_id
       WHERE p.id=$1 AND p.room_id=$2`, [playerId, req.roomId]);
    if (!players.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Player not found' });
    }
    const player = players[0];
    if (player.status !== 'unsold') {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Player already sold or unavailable' });
    }
    if (player.previous_franchise_id && player.previous_franchise_id !== franchiseId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Player does not belong to this franchise' });
    }
    if (type === 'rtm' && !player.previous_franchise_id) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'RTM only applies to existing-squad players' });
    }
    const capCounts = await getFranchiseCapCounts(franchiseId);
    const { rows: rtmClaims } = await client.query(
      `SELECT COUNT(*) AS c FROM rtm_claims WHERE franchise_id=$1`, [franchiseId]);
    const totalClaims = parseInt(rtmClaims[0].c, 10);
    const combinedTotal = capCounts.total + totalClaims;

    const effType = computeEffectivePlayerType({
      player_type: player.player_type, origin: player.origin,
      bcci_central_contract: player.bcci_central_contract,
      last_intl_xi_year: player.last_intl_xi_year,
    });
    const newSelection = { type, playerType: effType, origin: player.origin };
    const proposedSelections = [];
    for (let i = 0; i < capCounts.capped; i++) proposedSelections.push({ type: 'retention', playerType: 'capped', origin: 'Indian' });
    for (let i = 0; i < capCounts.uncapped; i++) proposedSelections.push({ type: 'retention', playerType: 'uncapped', origin: 'Indian' });
    for (let i = 0; i < totalClaims; i++) proposedSelections.push({ type: 'rtm', playerType: 'capped', origin: 'Indian' });
    proposedSelections.push(newSelection);
    const validation = validateRetentionSelection(proposedSelections.slice(0, -1), newSelection);
    if (!validation.ok) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: validation.reason, counts: validation.counts });
    }
    if (combinedTotal + 1 > MAX_RETENTION_RTM_TOTAL) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Maximum ${MAX_RETENTION_RTM_TOTAL} retentions + RTM allowed` });
    }
    if (type === 'retention') {
      const { rows: cr } = await client.query(
        `SELECT COUNT(*) AS c FROM franchise_players fp JOIN players p ON p.id=fp.player_id
         WHERE fp.franchise_id=$1 AND fp.acquisition_type='retention' AND p.player_type='capped'`, [franchiseId]);
      const retentionIndex = parseInt(cr[0].c, 10) + 1;
      const deduction = retentionDeductionCr(retentionIndex, effType, actualSalaryCr);
      const { rows: fr } = await client.query(      `SELECT purse_remaining_cr FROM franchises WHERE id=$1 AND room_id=$2`, [franchiseId, req.roomId]);
      if (!fr.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Franchise not found' }); }
      if (fr[0].purse_remaining_cr < deduction) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Insufficient purse for retention slab' });
      }
      await client.query(`UPDATE franchises SET purse_remaining_cr = purse_remaining_cr - $1 WHERE id=$2`, [deduction, franchiseId]);
      await client.query(
        `INSERT INTO franchise_players (franchise_id, player_id, acquisition_type, purchase_price_cr, slab_deduction_cr)
         VALUES ($1,$2,'retention',$3,$4)`, [franchiseId, playerId, deduction, deduction]);
      await client.query(
        `UPDATE players SET status='sold', sold_to_id=$1, sold_price_cr=$2, current_bid_cr=$2 WHERE id=$3`,
        [franchiseId, deduction, playerId]);
    } else {
      await client.query(`INSERT INTO rtm_claims (player_id, franchise_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [playerId, franchiseId]);
    }
    await client.query('COMMIT');
    res.json({ ok: true, type, playerId, franchiseId });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Retention selection failed' });
  } finally {
    client.release();
  }
});

router.get('/retention/selections/:franchiseId', async (req, res) => {
  const { franchiseId } = req.params;
  const { rows: retentions } = await query(
    `SELECT fp.id, fp.purchase_price_cr, fp.slab_deduction_cr, p.name, p.player_type, p.origin, p.category
     FROM franchise_players fp JOIN players p ON p.id=fp.player_id
     WHERE fp.franchise_id=$1 AND fp.acquisition_type='retention' AND p.room_id=$2 ORDER BY fp.acquired_at`,
    [franchiseId, req.roomId]);
  const { rows: rtmClaims } = await query(
    `SELECT rc.id, p.name, p.player_type, p.origin, p.category
     FROM rtm_claims rc JOIN players p ON p.id=rc.player_id WHERE rc.franchise_id=$1 AND p.room_id=$2`,
    [franchiseId, req.roomId]);
  res.json({ retentions, rtmClaims });
});

router.delete('/retention/:playerId', async (req, res) => {
  const { playerId } = req.params;
  const { franchiseId } = req.query;
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const participant = await requestParticipant(req);
    if (!participant) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Join the auction room first' });
    }
    if (participant.franchise_id !== franchiseId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'You can only manage your registered franchise' });
    }
    const { rows: roomPlayer } = await client.query(
      `SELECT id FROM players WHERE id=$1 AND room_id=$2`, [playerId, participant.room_id]);
    if (!roomPlayer.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Player not found in this room' });
    }
    await client.query(`DELETE FROM rtm_claims WHERE player_id=$1`, [playerId]);
    const { rows: fp } = await client.query(
      `SELECT * FROM franchise_players WHERE player_id=$1 AND franchise_id=$2 AND acquisition_type='retention'`, [playerId, franchiseId]);
    if (fp.length) {
      await client.query(`UPDATE franchises SET purse_remaining_cr = purse_remaining_cr + $1 WHERE id=$2`, [fp[0].slab_deduction_cr, franchiseId]);
      await client.query(`UPDATE players SET status='unsold', sold_to_id=NULL, sold_price_cr=NULL, current_bid_cr=0 WHERE id=$1`, [playerId]);
      await client.query(`DELETE FROM franchise_players WHERE player_id=$1 AND franchise_id=$2 AND acquisition_type='retention'`, [playerId, franchiseId]);
    }
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: 'Undo failed' });
  } finally {
    client.release();
  }
});

router.get('/chat', async (req, res) => {
  const { rows } = await query(
    `SELECT cm.id, cm.sender_name, cm.message, cm.created_at, f.short_code AS franchise
     FROM chat_messages cm LEFT JOIN franchises f
       ON f.id=cm.franchise_id AND f.room_id=cm.room_id
     WHERE cm.room_id=$1 ORDER BY cm.created_at DESC LIMIT 100`, [req.roomId]);
  res.json(rows.reverse());
});

router.post('/chat', async (req, res) => {
  const participant = await requestParticipant(req);
  if (!participant) return res.status(401).json({ error: 'Join the auction room first' });
  const message = typeof req.body.message === 'string' ? req.body.message.trim().slice(0, 500) : '';
  if (!message) return res.status(400).json({ error: 'message required' });
  const { rows } = await query(
    `INSERT INTO chat_messages (room_id, franchise_id, sender_name, message) VALUES ($1,$2,$3,$4) RETURNING *`,
    [participant.room_id, participant.franchise_id, participant.display_name, message]);
  res.json(rows[0]);
});

router.get('/bids/:playerId', async (req, res) => {
  const { rows } = await query(
    `SELECT b.amount_cr, b.created_at, f.name, f.short_code
     FROM bids b JOIN franchises f ON f.id=b.franchise_id
     JOIN players p ON p.id=b.player_id AND p.room_id=f.room_id
     WHERE b.player_id=$1 AND p.room_id=$2 ORDER BY b.created_at DESC`, [req.params.playerId, req.roomId]);
  res.json(rows);
});

// ---------- Draft mode endpoints ----------
router.get('/auction/mode', async (req, res) => {
  const { rows } = await query(`SELECT * FROM auction_state WHERE room_id=$1`, [req.roomId]);
  if (!rows.length) return res.status(404).json({ error: 'Auction state not found' });
  res.json({ mode: rows[0].mode, status: rows[0].status, draft_turn_franchise_id: rows[0].draft_turn_franchise_id,
    draft_round: rows[0].draft_round, draft_pick_order: rows[0].draft_pick_order });
});

router.post('/auction/mode', async (req, res) => {
  const participant = await requestParticipant(req);
  if (!participant) return res.status(401).json({ error: 'Join the auction room first' });
  if (!participant.is_host) return res.status(403).json({ error: 'Only the host can change auction mode' });
  const { mode } = req.body;
  if (!['auction', 'draft'].includes(mode)) return res.status(400).json({ error: 'mode must be auction or draft' });
  const { rows: state } = await query(`SELECT status, current_player_id FROM auction_state WHERE room_id=$1`, [participant.room_id]);
  if (!state.length || state[0].status !== 'idle' || state[0].current_player_id) {
    return res.status(409).json({ error: 'Change modes only while the auction is idle' });
  }
  if (mode === 'draft') {
    const { rows: frs } = await query(`SELECT id FROM franchises WHERE room_id=$1 ORDER BY name`, [participant.room_id]);
    const order = frs.map((_, i) => i + 1);
    await query(
      `UPDATE auction_state SET mode=$1, auto_advance=FALSE, draft_round=1, draft_pick_order=ARRAY[${order.join(',')}]::int[],
         draft_turn_franchise_id=$2, auction_queue_shuffled=FALSE, updated_at=NOW() WHERE room_id=$3`,
      [mode, frs[0].id, participant.room_id]
    );
  } else {
    await query(
      `WITH shuffled AS (
         SELECT id, (ROW_NUMBER() OVER (PARTITION BY auction_set ORDER BY random()) - 1)::int AS new_order
         FROM players WHERE room_id=$1 AND status='unsold'
       )
       UPDATE players player SET auction_order=shuffled.new_order
       FROM shuffled WHERE player.id=shuffled.id`,
      [participant.room_id]
    );
    await query(
      `UPDATE auction_state SET mode=$1, auto_advance=FALSE, draft_turn_franchise_id=NULL, draft_round=1,
         draft_pick_order='{}'::int[], current_set=1, current_order=0, auction_queue_shuffled=TRUE,
         updated_at=NOW() WHERE room_id=$2`,
      [mode, participant.room_id]
    );
  }
  res.json({ ok: true, mode });
});

async function squadSummaryDB(client, franchiseId) {
  const r = await client.query(
    `SELECT COUNT(*) AS cnt FROM franchise_players fp WHERE fp.franchise_id=$1`, [franchiseId]);
  return { count: parseInt(r.rows[0].cnt, 10), overseas: 0 };
}

router.post('/auction/draft/pick', async (req, res) => {
  const client = await getClient();
  try {
    await client.query('BEGIN');
    const { playerId } = req.body;
    const participant = await requestParticipant(req);
    if (!participant) {
      await client.query('ROLLBACK');
      return res.status(401).json({ error: 'Join the auction room first' });
    }
    const franchiseId = participant.franchise_id;
    if (!franchiseId || !playerId) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'franchiseId and playerId required' });
    }
    const { rows: state } = await client.query(`SELECT * FROM auction_state WHERE room_id=$1 FOR UPDATE`, [participant.room_id]);
    if (!state.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'No auction state' }); }
    const st = state[0];
    if (st.mode !== 'draft') { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Not in draft mode' }); }
    const { rows: players } = await client.query(
      `SELECT * FROM players WHERE id=$1 AND room_id=$2 AND status='unsold' FOR UPDATE`,
      [playerId, participant.room_id]);
    if (!players.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Player not available' }); }
    const player = players[0];
    const draftPrice = Number(player.current_ipl_price_cr ?? MIN_BID_FLOOR_CR);
    const { rows: frs } = await client.query(
      `SELECT purse_remaining_cr FROM franchises WHERE id=$1 AND room_id=$2 FOR UPDATE`,
      [franchiseId, participant.room_id]);
    if (!frs.length) { await client.query('ROLLBACK'); return res.status(404).json({ error: 'Franchise not found' }); }
    const franchise = frs[0];
    const summary = await squadSummaryDB(client, franchiseId);
    const minRequiredLeft = MIN_SQUAD - summary.count;
    if (summary.count >= MAX_SQUAD) { await client.query('ROLLBACK'); return res.status(400).json({ error: 'Squad full' }); }
    if (!canBid(franchise.purse_remaining_cr, draftPrice, minRequiredLeft)) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Insufficient purse: ₹${Number(franchise.purse_remaining_cr).toFixed(2)} Cr available, player costs ₹${draftPrice.toFixed(2)} Cr`,
      });
    }
    await client.query(`UPDATE franchises SET purse_remaining_cr = purse_remaining_cr - $1 WHERE id=$2`, [draftPrice, franchiseId]);
    const { rows: draftCount } = await client.query(
      `SELECT COUNT(*) AS cnt FROM franchise_players WHERE franchise_id=$1 AND acquisition_type='draft'`,
      [franchiseId]);
    await client.query(
      `INSERT INTO franchise_players (franchise_id, player_id, acquisition_type, purchase_price_cr, slab_deduction_cr, draft_order)
       VALUES ($1,$2,'draft',$3,$3,$4)`,
      [franchiseId, playerId, draftPrice, parseInt(draftCount[0].cnt, 10) + 1]);
    await client.query(`UPDATE players SET status='sold', sold_to_id=$1, sold_price_cr=$2 WHERE id=$3`, [franchiseId, draftPrice, playerId]);
    await client.query('COMMIT');
    res.json({ ok: true, playerId, franchiseId, draftPrice });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err);
    res.status(500).json({ error: 'Draft pick failed' });
  } finally {
    client.release();
  }
});

export default router;

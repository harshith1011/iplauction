import { getClient, query } from './db.js';
import { AUCTION_PLAYERS, AUCTION_PLAYER_NAMES, canonicalPlayerName } from './auctionSets.js';

const normalizeName = name => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const playersByName = new Map(AUCTION_PLAYERS.map(player => [player.name, player]));
const canonicalNamesByNormalizedName = new Map(
  AUCTION_PLAYERS.map(player => [normalizeName(player.name), player.name])
);

for (const [alias, canonicalName] of [
  ['T Natarajan', 'T. Natarajan'],
  ['R Sai Kishore', 'Sai Kishore'],
  ['M Siddharth', 'Manimaran Siddharth'],
  ['Yash Punja', 'Yash Raj Punja'],
  ['Krans Fuletra', 'Krains Fuletra'],
  ['Rasikh Dar', 'Rasikh Salam'],
  ['Smaran Ravichandran', 'R. Smaran'],
  ['Akshat Raghuvanshi', 'Akshat Raghuwanshi'],
]) {
  canonicalNamesByNormalizedName.set(normalizeName(alias), canonicalName);
}

function playerRecord(player, id) {
  return {
    id,
    name: player.name,
    player_type: player.playerType,
    origin: player.origin,
    category: player.category,
    is_marquee: player.isMarquee,
    auction_set: player.auctionSet,
    auction_order: player.auctionOrder,
    current_ipl_price_cr: player.currentIplPriceCr,
    franchise_code: player.franchiseCode,
  };
}

export async function syncAuctionSets() {
  const { rows: rooms } = await query(
    `SELECT room_id FROM auction_state WHERE status <> 'completed'`
  );
  let added = 0;
  for (const { room_id: roomId } of rooms) {
    const client = await getClient();
    try {
      await client.query('BEGIN');
      const { rows: existing } = await client.query(
        `SELECT id, name FROM players WHERE room_id=$1 FOR UPDATE`,
        [roomId]
      );
      const matched = new Set();
      const updates = [];
      for (const row of existing) {
        const canonical = canonicalNamesByNormalizedName.get(normalizeName(canonicalPlayerName(row.name)));
        const player = canonical ? playersByName.get(canonical) : null;
        if (!player || matched.has(player.name)) continue;
        matched.add(player.name);
        updates.push(playerRecord(player, row.id));
      }

      if (updates.length) {
        await client.query(
          `UPDATE players AS current_player
           SET name=canonical.name,
               player_type=canonical.player_type,
               origin=canonical.origin,
               category=canonical.category,
               is_marquee=canonical.is_marquee,
               auction_set=canonical.auction_set,
               auction_order=canonical.auction_order,
               current_ipl_price_cr=canonical.current_ipl_price_cr,
               previous_franchise_id=franchise.id
           FROM jsonb_to_recordset($2::jsonb) AS canonical(
             id UUID, name TEXT, player_type TEXT, origin TEXT, category TEXT,
             is_marquee BOOLEAN, auction_set INT, auction_order INT,
             current_ipl_price_cr NUMERIC, franchise_code TEXT
           )
           JOIN franchises AS franchise
             ON franchise.room_id=$1 AND franchise.short_code=canonical.franchise_code
           WHERE current_player.id=canonical.id AND current_player.room_id=$1`,
          [roomId, JSON.stringify(updates)]
        );
      }

      const missing = AUCTION_PLAYERS.filter(player => !matched.has(player.name)).map(player => ({
        ...playerRecord(player),
        short_name: player.name.split(' ').at(-1),
      }));
      if (missing.length) {
        const { rowCount } = await client.query(
          `INSERT INTO players
             (room_id, name, short_name, player_type, origin, category, base_price_lakh,
              is_marquee, auction_set, auction_order, status, previous_franchise_id,
              current_ipl_price_cr)
           SELECT $1, canonical.name, canonical.short_name, canonical.player_type,
                  canonical.origin, canonical.category, 30, canonical.is_marquee,
                  canonical.auction_set, canonical.auction_order, 'unsold',
                  franchise.id, canonical.current_ipl_price_cr
           FROM jsonb_to_recordset($2::jsonb) AS canonical(
             name TEXT, short_name TEXT, player_type TEXT, origin TEXT, category TEXT,
             is_marquee BOOLEAN, auction_set INT, auction_order INT,
             current_ipl_price_cr NUMERIC, franchise_code TEXT
           )
           JOIN franchises AS franchise
             ON franchise.room_id=$1 AND franchise.short_code=canonical.franchise_code`,
          [roomId, JSON.stringify(missing)]
        );
        added += rowCount;
      }

      await client.query(
        `UPDATE players AS player
         SET status='withdrawn'
         WHERE player.room_id=$1
           AND player.status='unsold'
           AND NOT (player.name = ANY($2::text[]))
           AND NOT EXISTS (
             SELECT 1 FROM franchise_players fp WHERE fp.player_id=player.id
           )
           AND player.id IS DISTINCT FROM (
             SELECT current_player_id FROM auction_state WHERE room_id=$1
           )`,
        [roomId, AUCTION_PLAYER_NAMES]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }
  return { rooms: rooms.length, added };
}

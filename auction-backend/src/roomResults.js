import { query } from './db.js';

export async function saveAuctionRoomResult(roomId) {
  const { rows } = await query(
    `INSERT INTO auction_room_results (room_id, completed_at, result)
     SELECT s.room_id, NOW(), jsonb_build_object(
       'mode', s.mode,
       'host', CASE WHEN hp.id IS NULL THEN NULL ELSE jsonb_build_object(
         'name', hp.display_name, 'team', hf.short_code
       ) END,
       'teams', COALESCE((
         SELECT jsonb_agg(jsonb_build_object(
           'name', f.name,
           'short_code', f.short_code,
           'purse_remaining_cr', f.purse_remaining_cr,
           'players', COALESCE((
             SELECT jsonb_agg(jsonb_build_object(
               'name', p.name,
               'category', p.category,
               'origin', p.origin,
               'auction_set', p.auction_set,
               'acquisition_type', fp.acquisition_type,
               'price_cr', fp.purchase_price_cr
             ) ORDER BY fp.acquired_at, p.name)
             FROM franchise_players fp
             JOIN players p ON p.id=fp.player_id
             WHERE fp.franchise_id=f.id
           ), '[]'::jsonb)
         ) ORDER BY f.short_code)
         FROM franchises f WHERE f.room_id=s.room_id
       ), '[]'::jsonb),
       'sold_count', (SELECT COUNT(*) FROM players p WHERE p.room_id=s.room_id AND p.status='sold'),
       'unsold_count', (SELECT COUNT(*) FROM players p WHERE p.room_id=s.room_id AND p.status IN ('unsold','passed'))
     )
     FROM auction_state s
     LEFT JOIN auction_participants hp ON hp.id=s.host_participant_id AND hp.room_id=s.room_id
     LEFT JOIN franchises hf ON hf.id=hp.franchise_id AND hf.room_id=s.room_id
     WHERE s.room_id=$1 AND s.status='completed'
     ON CONFLICT (room_id) DO NOTHING
     RETURNING room_id`,
    [roomId]
  );
  return rows.length > 0;
}

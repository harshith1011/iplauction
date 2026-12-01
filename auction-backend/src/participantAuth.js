import { createHash } from 'node:crypto';
import { query } from './db.js';

export function hashParticipantToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export async function getParticipantByToken(token) {
  if (typeof token !== 'string' || token.length < 32) return null;
  const { rows } = await query(
    `SELECT ap.id, ap.display_name, ap.franchise_id, ap.room_id, ap.client_id, ap.is_host, f.short_code,
            s.room_code
     FROM auction_participants ap
     JOIN franchises f ON f.id=ap.franchise_id AND f.room_id=ap.room_id
     JOIN auction_state s ON s.room_id=ap.room_id
     WHERE ap.token_hash=$1`,
    [hashParticipantToken(token)]
  );
  return rows[0] ?? null;
}

import express from 'express';
import { createServer } from 'http';
import cors from 'cors';
import dotenv from 'dotenv';
import { networkInterfaces } from 'node:os';
import { pool } from './db.js';
import { initSocket, getIO } from './socket.js';
import routes from './routes.js';
import { saveAuctionRoomResult } from './roomResults.js';
import { syncAuctionSets } from './syncAuctionSets.js';
import { DEFAULT_FRANCHISES, DEFAULT_ROOM_ID } from './franchises.js';

dotenv.config();

const app = express();
const server = createServer(app);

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

app.use(cors({ origin: corsOrigin }));
app.use(express.json());
app.get('/api/network-address', (_req, res) => {
  const addresses = Object.values(networkInterfaces()).flat()
    .filter(address => address && address.family === 'IPv4' && !address.internal)
    .map(address => address.address)
    .filter(address => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address))
    .sort((left, right) => {
      const priority = address => address.startsWith('192.168.') ? 0 : address.startsWith('10.') ? 1 : 2;
      return priority(left) - priority(right);
    });
  res.json({ address: addresses[0] ?? null });
});
app.use('/api', routes);

// Health check
app.get('/api/health', (req, res) => res.json({ status: 'ok', time: new Date().toISOString() }));

const PORT = parseInt(process.env.PORT || '5000', 10);

async function start() {
  try {
    // Verify DB connection
    await pool.query('SELECT 1');
    await pool.query(`
      CREATE TABLE IF NOT EXISTS auction_rooms (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        created_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS auction_room_results (
        room_id UUID PRIMARY KEY REFERENCES auction_rooms(id) ON DELETE CASCADE,
        completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        result JSONB NOT NULL
      )
    `);
    await pool.query(`
      INSERT INTO auction_rooms (id)
      VALUES ('00000000-0000-4000-8000-000000000001')
      ON CONFLICT (id) DO NOTHING
    `);
    await pool.query(`
      CREATE TABLE IF NOT EXISTS auction_participants (
        id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
        display_name VARCHAR(50) NOT NULL,
        room_id UUID REFERENCES auction_rooms(id) ON DELETE CASCADE,
        franchise_id UUID NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
        token_hash CHAR(64) NOT NULL UNIQUE,
        is_host BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ DEFAULT NOW(),
        last_seen_at TIMESTAMPTZ DEFAULT NOW()
      )
    `);
    await pool.query(`
      ALTER TABLE auction_state
        ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES auction_rooms(id) ON DELETE CASCADE,
        ADD COLUMN IF NOT EXISTS mode VARCHAR(20) NOT NULL DEFAULT 'auction',
        ADD COLUMN IF NOT EXISTS paused_remaining_seconds INT,
        ADD COLUMN IF NOT EXISTS auto_advance BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS auction_queue_shuffled BOOLEAN NOT NULL DEFAULT FALSE,
        ADD COLUMN IF NOT EXISTS bid_timer_seconds INT NOT NULL DEFAULT 15,
        ADD COLUMN IF NOT EXISTS draft_round INT NOT NULL DEFAULT 1,
        ADD COLUMN IF NOT EXISTS draft_pick_order INT[] NOT NULL DEFAULT '{}',
        ADD COLUMN IF NOT EXISTS draft_turn_franchise_id UUID REFERENCES franchises(id),
        ADD COLUMN IF NOT EXISTS host_participant_id UUID REFERENCES auction_participants(id),
        ADD COLUMN IF NOT EXISTS room_code VARCHAR(24)
    `);
    await pool.query(`
      ALTER TABLE franchises ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES auction_rooms(id) ON DELETE CASCADE;
      ALTER TABLE players ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES auction_rooms(id) ON DELETE CASCADE;
      ALTER TABLE chat_messages ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES auction_rooms(id) ON DELETE CASCADE;
      ALTER TABLE auction_participants ADD COLUMN IF NOT EXISTS room_id UUID REFERENCES auction_rooms(id) ON DELETE CASCADE;
      ALTER TABLE auction_participants ADD COLUMN IF NOT EXISTS client_id UUID
    `);
    await pool.query(`
      UPDATE auction_state SET room_id='00000000-0000-4000-8000-000000000001' WHERE room_id IS NULL;
      UPDATE franchises SET room_id='00000000-0000-4000-8000-000000000001' WHERE room_id IS NULL;
      UPDATE players SET room_id='00000000-0000-4000-8000-000000000001' WHERE room_id IS NULL;
      UPDATE chat_messages SET room_id='00000000-0000-4000-8000-000000000001' WHERE room_id IS NULL;
      UPDATE auction_participants SET room_id='00000000-0000-4000-8000-000000000001' WHERE room_id IS NULL
    `);
    await pool.query(`
      ALTER TABLE auction_state ALTER COLUMN room_id SET NOT NULL;
      ALTER TABLE franchises ALTER COLUMN room_id SET NOT NULL;
      ALTER TABLE players ALTER COLUMN room_id SET NOT NULL;
      ALTER TABLE chat_messages ALTER COLUMN room_id SET NOT NULL;
      ALTER TABLE auction_participants ALTER COLUMN room_id SET NOT NULL
    `);
    await pool.query(`
      ALTER TABLE auction_state DROP CONSTRAINT IF EXISTS auction_state_id_check;
      ALTER TABLE franchises DROP CONSTRAINT IF EXISTS franchises_name_key;
      ALTER TABLE franchises DROP CONSTRAINT IF EXISTS franchises_short_code_key;
      ALTER TABLE auction_participants DROP CONSTRAINT IF EXISTS auction_participants_franchise_id_key
    `);
    await pool.query(`
      CREATE SEQUENCE IF NOT EXISTS auction_state_id_seq;
      SELECT setval('auction_state_id_seq', COALESCE((SELECT MAX(id) FROM auction_state), 1), TRUE);
      ALTER TABLE auction_state ALTER COLUMN id SET DEFAULT nextval('auction_state_id_seq');
      CREATE UNIQUE INDEX IF NOT EXISTS auction_state_room_id_unique ON auction_state (room_id);
      CREATE UNIQUE INDEX IF NOT EXISTS franchises_room_name_unique ON franchises (room_id, name);
      CREATE UNIQUE INDEX IF NOT EXISTS franchises_room_short_code_unique ON franchises (room_id, short_code);
      CREATE UNIQUE INDEX IF NOT EXISTS auction_participants_room_franchise_unique ON auction_participants (room_id, franchise_id);
      CREATE UNIQUE INDEX IF NOT EXISTS auction_participants_one_host_per_room ON auction_participants (room_id) WHERE is_host=TRUE;
      CREATE INDEX IF NOT EXISTS idx_auction_participants_client_id ON auction_participants (client_id)
    `);
    await pool.query(
      `INSERT INTO franchises (room_id, name, short_code, purse_remaining_cr, purse_start_cr)
       SELECT $1, franchise.name, franchise.short_code, 120.00, 120.00
       FROM unnest($2::text[], $3::text[]) AS franchise(name, short_code)
       ON CONFLICT (room_id, short_code) DO NOTHING`,
      [
        DEFAULT_ROOM_ID,
        DEFAULT_FRANCHISES.map(franchise => franchise.name),
        DEFAULT_FRANCHISES.map(franchise => franchise.shortCode),
      ]
    );
    await pool.query(
      `INSERT INTO auction_state (room_id, status, current_set, current_order)
       VALUES ($1, 'idle', 1, 0)
       ON CONFLICT (room_id) DO NOTHING`,
      [DEFAULT_ROOM_ID]
    );
    await pool.query(`
      ALTER TABLE auction_state
      ADD CONSTRAINT auction_state_bid_timer_seconds_check
      CHECK (bid_timer_seconds IN (5, 10, 15))
    `).catch(err => {
      if (err.code !== '42710') throw err;
    });
    await pool.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS auction_state_room_code_unique
      ON auction_state (room_code)
    `);
    await pool.query(`
      UPDATE auction_state
      SET room_code=UPPER(SUBSTRING(REPLACE(uuid_generate_v4()::text, '-', '') FROM 1 FOR 12))
      WHERE room_id='00000000-0000-4000-8000-000000000001'
        AND host_participant_id IS NOT NULL AND room_code IS NULL
    `);
    await pool.query(`
      UPDATE auction_state
      SET auction_queue_shuffled=TRUE
      WHERE current_set > 1 OR current_order > 0 OR current_player_id IS NOT NULL OR auto_advance=TRUE
    `);
    await pool.query(`
      DO $$
      DECLARE status_check_definition TEXT;
      BEGIN
        SELECT pg_get_constraintdef(oid) INTO status_check_definition
        FROM pg_constraint
        WHERE conrelid='players'::regclass AND conname='players_status_check';
        IF status_check_definition IS NULL THEN
          ALTER TABLE players ADD CONSTRAINT players_status_check
            CHECK (status IN ('unsold','sold','upcoming','withdrawn','passed'));
        ELSIF position('passed' in status_check_definition) = 0 THEN
          ALTER TABLE players DROP CONSTRAINT players_status_check;
          ALTER TABLE players ADD CONSTRAINT players_status_check
            CHECK (status IN ('unsold','sold','upcoming','withdrawn','passed'));
        END IF;
      END $$
    `);
    const syncedSets = await syncAuctionSets();
    console.log(`Synchronized auction sets in ${syncedSets.rooms} active rooms; added ${syncedSets.added} missing players`);
    const { rows: completedRooms } = await pool.query(
      `SELECT room_id FROM auction_state WHERE status='completed'`
    );
    for (const { room_id: roomId } of completedRooms) {
      await saveAuctionRoomResult(roomId);
    }
    console.log('PostgreSQL connected');

    // Initialize Socket.io
    initSocket(server);

    server.listen(PORT, () => {
      console.log(`IPL Auction Backend running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start:', err);
    process.exit(1);
  }
}

start();

export { app, server, getIO };

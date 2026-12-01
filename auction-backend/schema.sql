-- IPL MEGA AUCTION 2027 (2025 Cycle Ruleset) - PostgreSQL Schema
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

CREATE TABLE IF NOT EXISTS auction_rooms (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS auction_room_results (
    room_id UUID PRIMARY KEY REFERENCES auction_rooms(id) ON DELETE CASCADE,
    completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    result JSONB NOT NULL
);

INSERT INTO auction_rooms (id)
VALUES ('00000000-0000-4000-8000-000000000001')
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS franchises (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    short_code VARCHAR(10) NOT NULL,
    purse_remaining_cr DECIMAL(10,2) NOT NULL DEFAULT 120.00,
    purse_start_cr DECIMAL(10,2) NOT NULL DEFAULT 120.00,
    min_players INT NOT NULL DEFAULT 18,
    max_players INT NOT NULL DEFAULT 25,
    max_overseas INT NOT NULL DEFAULT 8,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(room_id, name),
    UNIQUE(room_id, short_code)
);

CREATE TABLE IF NOT EXISTS auction_participants (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
    client_id UUID,
    display_name VARCHAR(50) NOT NULL,
    franchise_id UUID NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
    token_hash CHAR(64) NOT NULL UNIQUE,
    is_host BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(room_id, franchise_id)
);

CREATE TABLE IF NOT EXISTS players (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    short_name VARCHAR(50),
    player_type VARCHAR(20) NOT NULL CHECK (player_type IN ('capped','uncapped')),
    origin VARCHAR(20) NOT NULL CHECK (origin IN ('Indian','Overseas')),
    category VARCHAR(30) NOT NULL CHECK (category IN ('Batter','Bowler','All-rounder','Wicketkeeper')),
    base_price_lakh INT NOT NULL CHECK (base_price_lakh IN (30,40,50,75,100,125,150,200)),
    is_marquee BOOLEAN NOT NULL DEFAULT FALSE,
    auction_set INT NOT NULL DEFAULT 1,
    auction_order INT NOT NULL DEFAULT 0,
    bcci_central_contract BOOLEAN NOT NULL DEFAULT FALSE,
    last_intl_xi_year INT,
    status VARCHAR(20) NOT NULL DEFAULT 'unsold' CHECK (status IN ('unsold','sold','upcoming','withdrawn','passed')),
    current_bid_cr DECIMAL(10,4) DEFAULT 0,
    current_bidder_id UUID REFERENCES franchises(id),
    sold_to_id UUID REFERENCES franchises(id),
    sold_price_cr DECIMAL(10,4),
    current_ipl_price_cr DECIMAL(10,4),
    is_retention BOOLEAN NOT NULL DEFAULT FALSE,
    is_rtm BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
CREATE TABLE IF NOT EXISTS franchise_players (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    franchise_id UUID NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    acquisition_type VARCHAR(20) NOT NULL CHECK (acquisition_type IN ('retention','rtm','auction','draft')),
    purchase_price_cr DECIMAL(10,4) NOT NULL,
    slab_deduction_cr DECIMAL(10,4),
    is_overseas_slot BOOLEAN NOT NULL DEFAULT FALSE,
    acquired_at TIMESTAMPTZ DEFAULT NOW(),
    draft_order INT,
    UNIQUE(franchise_id, player_id)
);

CREATE TABLE IF NOT EXISTS auction_state (
    id BIGSERIAL PRIMARY KEY,
    room_id UUID NOT NULL UNIQUE REFERENCES auction_rooms(id) ON DELETE CASCADE,
    mode VARCHAR(20) NOT NULL DEFAULT 'auction' CHECK (mode IN ('draft','auction')),
    current_player_id UUID REFERENCES players(id),
    current_bid_cr DECIMAL(10,4) DEFAULT 0,
    current_bidder_id UUID REFERENCES franchises(id),
    timer_ends_at TIMESTAMPTZ,
    paused_remaining_seconds INT,
    status VARCHAR(20) NOT NULL DEFAULT 'idle' CHECK (status IN ('idle','bidding','rtm','paused','completed')),
    current_set INT NOT NULL DEFAULT 1,
    current_order INT NOT NULL DEFAULT 0,
    auto_advance BOOLEAN NOT NULL DEFAULT FALSE,
    auction_queue_shuffled BOOLEAN NOT NULL DEFAULT FALSE,
    bid_timer_seconds INT NOT NULL DEFAULT 15 CHECK (bid_timer_seconds IN (5, 10, 15)),
    draft_round INT NOT NULL DEFAULT 1,
    draft_pick_order INT[] NOT NULL DEFAULT '{}',
    draft_turn_franchise_id UUID REFERENCES franchises(id),
    host_participant_id UUID REFERENCES auction_participants(id),
    room_code VARCHAR(24) UNIQUE,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS bids (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    player_id UUID NOT NULL REFERENCES players(id),
    franchise_id UUID NOT NULL REFERENCES franchises(id),
    amount_cr DECIMAL(10,4) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS rtm_sessions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    player_id UUID NOT NULL REFERENCES players(id),
    highest_bidder_id UUID NOT NULL REFERENCES franchises(id),
    highest_bid_cr DECIMAL(10,4) NOT NULL,
    previous_franchise_id UUID NOT NULL REFERENCES franchises(id),
    final_raise_cr DECIMAL(10,4),
    rtm_exercised BOOLEAN NOT NULL DEFAULT FALSE,
    rtm_match_price_cr DECIMAL(10,4),
    status VARCHAR(20) NOT NULL DEFAULT 'open' CHECK (status IN ('open','completed','declined')),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS chat_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    room_id UUID NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
    franchise_id UUID REFERENCES franchises(id),
    sender_name VARCHAR(100) NOT NULL,
    message TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_players_status_set ON players(status, auction_set, auction_order);
CREATE INDEX IF NOT EXISTS idx_franchise_players_fid ON franchise_players(franchise_id);
CREATE INDEX IF NOT EXISTS idx_bids_player ON bids(player_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rtm_player ON rtm_sessions(player_id);
CREATE INDEX IF NOT EXISTS idx_auction_participants_client_id ON auction_participants(client_id);

INSERT INTO franchises (room_id, name, short_code, purse_remaining_cr, purse_start_cr) VALUES
('00000000-0000-4000-8000-000000000001', 'Chennai Super Kings', 'CSK', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Mumbai Indians', 'MI', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Royal Challengers Bengaluru', 'RCB', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Kolkata Knight Riders', 'KKR', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Sunrisers Hyderabad', 'SRH', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Rajasthan Royals', 'RR', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Delhi Capitals', 'DC', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Lucknow Super Giants', 'LSG', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Punjab Kings', 'PBKS', 120.00, 120.00),
('00000000-0000-4000-8000-000000000001', 'Gujarat Titans', 'GT', 120.00, 120.00)
ON CONFLICT (room_id, short_code) DO NOTHING;

INSERT INTO auction_state (room_id, status, current_set, current_order)
VALUES ('00000000-0000-4000-8000-000000000001', 'idle', 1, 0)
ON CONFLICT (room_id) DO NOTHING;


CREATE TABLE IF NOT EXISTS rtm_claims (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    player_id UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
    franchise_id UUID NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
    claimed_at TIMESTAMPTZ DEFAULT NOW(),
    UNIQUE(player_id, franchise_id)
);
CREATE INDEX IF NOT EXISTS idx_rtm_claims_fid ON rtm_claims(franchise_id);
CREATE INDEX IF NOT EXISTS idx_rtm_claims_pid ON rtm_claims(player_id);

ALTER TABLE players ADD COLUMN IF NOT EXISTS previous_franchise_id UUID REFERENCES franchises(id);
ALTER TABLE players ADD COLUMN IF NOT EXISTS current_ipl_price_cr DECIMAL(10,4);
ALTER TABLE franchise_players ADD COLUMN IF NOT EXISTS draft_order INT;
ALTER TABLE auction_state ADD COLUMN IF NOT EXISTS mode VARCHAR(20) NOT NULL DEFAULT 'auction';
ALTER TABLE auction_state ADD COLUMN IF NOT EXISTS paused_remaining_seconds INT;
ALTER TABLE auction_state ADD COLUMN IF NOT EXISTS draft_round INT NOT NULL DEFAULT 1;
ALTER TABLE auction_state ADD COLUMN IF NOT EXISTS draft_pick_order INT[] NOT NULL DEFAULT '{}';
ALTER TABLE auction_state ADD COLUMN IF NOT EXISTS draft_turn_franchise_id UUID REFERENCES franchises(id);
ALTER TABLE auction_state ADD COLUMN IF NOT EXISTS host_participant_id UUID REFERENCES auction_participants(id);

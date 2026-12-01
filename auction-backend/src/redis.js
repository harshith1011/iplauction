import Redis from 'ioredis';
import dotenv from 'dotenv';

dotenv.config();

export const redis = new Redis({
  host: process.env.REDIS_HOST || 'localhost',
  port: parseInt(process.env.REDIS_PORT || '6379', 10),
  password: process.env.REDIS_PASSWORD || undefined,
  lazyConnect: true,
  maxRetriesPerRequest: 3,
});

redis.on('connect', () => {
  // console.log('Redis connected');
});

redis.on('error', (err) => {
  console.error('Redis error', err);
});

// Lua script: atomic bid placement with guardrail + increment check.
// KEYS[1] = bid lock key (player)
// KEYS[2] = purse guardrail key (franchise)
// ARGV[1] = franchise_id
// ARGV[2] = amount_cr (string)
// ARGV[3] = current_bid_cr (string)
// ARGV[4] = min_increment_cr (string)
// ARGV[5] = remaining_purse_cr (string)
// ARGV[6] = min_required_players_left (number)
// ARGV[7] = min_bid_30lakh_cr (string) = 0.30
export const PLACE_BID_LUA = `
local lockKey = KEYS[1]
local purseKey = KEYS[2]
local franchiseId = ARGV[1]
local amount = tonumber(ARGV[2])
local currentBid = tonumber(ARGV[3])
local minIncrement = tonumber(ARGV[4])
local remainingPurse = tonumber(ARGV[5])
local minReqPlayers = tonumber(ARGV[6])
local minBidFloor = tonumber(ARGV[7])

-- 1. Must exceed current bid by at least min increment
if amount <= currentBid then
  return {0, 'Bid must be higher than current bid'}
end
if (amount - currentBid) < minIncrement then
  return {0, 'Bid increment too small. Minimum increment: ' .. minIncrement}
end

-- 2. Purse guardrail: Remaining_Purse - X >= (Min_Required_Players_Left * 0.30 Cr)
local reserveNeeded = minReqPlayers * 0.30
if (remainingPurse - amount) < reserveNeeded then
  return {0, 'Insufficient purse: must reserve for minimum squad players'}
end

-- 3. Acquire short-lived lock (30s) to serialize bids on this player
local acquired = redis.call('SET', lockKey, franchiseId, 'NX', 'EX', 30)
if not acquired then
  local holder = redis.call('GET', lockKey)
  return {0, 'Bid locked by another bidder (' .. tostring(holder) .. '), retry'}
end

return {1, 'OK'}
`;

export async function ensureLuaLoaded() {
  // Scripts are loaded inline via EVALSHA/EVAL; ioredis handles EVAL.
  // We keep the source here for reference and reuse.
  return true;
}

export async function atomicPlaceBid(playerLockKey, franchiseLockKey, franchiseId, amount, currentBid, minIncrement, remainingPurse, minReqPlayers) {
  const result = await redis.eval(
    PLACE_BID_LUA,
    2,
    playerLockKey,
    franchiseLockKey,
    franchiseId,
    String(amount),
    String(currentBid),
    String(minIncrement),
    String(remainingPurse),
    String(minReqPlayers),
    '0.30'
  );
  return result; // [0|1, message]
}

export async function releaseBidLock(playerLockKey) {
  await redis.del(playerLockKey);
}

export async function setAuctionRoom(key, value, ttlSeconds) {
  await redis.set(key, JSON.stringify(value), 'EX', ttlSeconds);
}

export async function getAuctionRoom(key) {
  const raw = await redis.get(key);
  return raw ? JSON.parse(raw) : null;
}

export async function delAuctionRoom(key) {
  await redis.del(key);
}

export default { redis, PLACE_BID_LUA, ensureLuaLoaded, atomicPlaceBid, releaseBidLock, setAuctionRoom, getAuctionRoom, delAuctionRoom };

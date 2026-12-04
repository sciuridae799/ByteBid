-- KEYS[1] = {prefix}bb:auc:{auction_id}
-- KEYS[2] = {prefix}bb:active_ends
-- KEYS[3] = {prefix}bb:proxy_rank:{auction_id}
-- KEYS[4] = {prefix}bb:proxy_meta:{auction_id}
-- ARGV: [1]auction_id [2]reason (TIMEOUT|FORCE_END) [3]now_ms
local aucKey       = KEYS[1]
local zsetKey      = KEYS[2]
local proxyRankKey = KEYS[3]
local proxyMetaKey = KEYS[4]
local auctionId    = ARGV[1]
local reason       = ARGV[2]
local nowMs        = tonumber(ARGV[3])

if redis.call("EXISTS", aucKey) == 0 then
  redis.call("ZREM", zsetKey, auctionId)
  return {"SKIP", "missing"}
end

local vals = redis.call("HMGET", aucKey,
  "status", "current_price", "bid_count", "leader_user_id", "leader_name",
  "end_at", "extended_count", "version", "viewer_count"
)

local status        = vals[1]
local currentPrice  = vals[2] or "0"
local bidCount      = tonumber(vals[3]) or 0
local leaderUserId  = vals[4] or ""
local leaderName    = vals[5] or ""
local endAt         = tonumber(vals[6]) or 0
local extendedCount = vals[7] or "0"
local version       = (tonumber(vals[8]) or 0) + 1
local viewerCount   = vals[9] or "100"

if status ~= "LIVE" then
  redis.call("ZREM", zsetKey, auctionId)
  return {"SKIP", "not_live"}
end

-- Prevent race when an anti-sniping extension pushed end_at into the future
if reason == "TIMEOUT" and endAt > nowMs then
  redis.call("ZADD", zsetKey, endAt, auctionId)
  return {"SKIP", "extended"}
end

local finalStatus = "UNSOLD"
if bidCount > 0 and leaderUserId ~= "" then
  finalStatus = "SOLD"
end

redis.call("HSET", aucKey,
  "status", finalStatus,
  "is_explaining", "0",
  "ended_at", tostring(nowMs),
  "end_reason", reason,
  "version", tostring(version)
)
redis.call("ZREM", zsetKey, auctionId)
if proxyRankKey and proxyMetaKey then
  redis.call("DEL", proxyRankKey, proxyMetaKey)
end

return {
  "SETTLED",
  finalStatus,
  currentPrice,
  tostring(bidCount),
  leaderUserId,
  leaderName,
  tostring(endAt),
  extendedCount,
  tostring(version),
  viewerCount
}

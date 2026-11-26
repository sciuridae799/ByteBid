-- KEYS[1] = bb:auc:{auction_id}   (Hash)
-- KEYS[2] = bb:idem:{request_id}  (String)
-- KEYS[3] = bb:active_ends        (ZSET)
-- KEYS[4] = bb:bid_stream         (Stream)
-- ARGV: [1]auction_id [2]bid_id [3]user_id [4]user_name [5]amount [6]request_id [7]now_ms

local aucKey    = KEYS[1]
local idemKey   = KEYS[2]
local zsetKey   = KEYS[3]
local streamKey = KEYS[4]

local auctionId = ARGV[1]
local bidId     = ARGV[2]
local userId    = ARGV[3]
local userName  = ARGV[4]
local amount    = tonumber(ARGV[5])
local requestId = ARGV[6]
local nowMs     = tonumber(ARGV[7])

-- 1. Idempotency check
if redis.call("EXISTS", idemKey) == 1 then
  return {"REJECT", "idem", "重复提交，已幂等拦截"}
end

-- 2. Auction hot-state check
if redis.call("EXISTS", aucKey) == 0 then
  return {"REJECT", "ended", "竞拍场次未在热态中或已结束"}
end

local vals = redis.call("HMGET", aucKey,
  "status", "current_price", "bid_count", "leader_user_id", "leader_name",
  "start_price", "inc_mode", "fixed_inc", "buyout_price", "extend_sec",
  "end_at", "extended_count", "version", "viewer_count"
)

local status        = vals[1]
local currentPrice  = tonumber(vals[2]) or 0
local bidCount      = tonumber(vals[3]) or 0
local leaderUserId  = vals[4] or ""
local startPrice    = tonumber(vals[6]) or 0
local incMode       = vals[7] or "RULE_BASED"
local fixedInc      = tonumber(vals[8]) or 10
local buyoutPrice   = tonumber(vals[9]) or 0
local extendSec     = tonumber(vals[10]) or 0
local endAt         = tonumber(vals[11]) or 0
local extendedCount = tonumber(vals[12]) or 0
local version       = tonumber(vals[13]) or 0
local viewerCount   = tonumber(vals[14]) or 100

if status ~= "LIVE" or (endAt > 0 and nowMs >= endAt) then
  return {"REJECT", "ended", "本场竞拍已结束"}
end

if leaderUserId ~= "" and leaderUserId == userId then
  return {"REJECT", "self", "您当前已是最高领先者，无需连续给自己加价"}
end

-- 3. Official Douyin 8-tier adaptive increment rule
local function ruleStep(p)
  if p < 50 then return 5
  elseif p < 150 then return 10
  elseif p < 350 then return 20
  elseif p < 1000 then return 50
  elseif p < 2000 then return 100
  elseif p < 4000 then return 200
  elseif p < 10000 then return 500
  else return 1000 end
end

local step = fixedInc
if incMode ~= "FIXED" then
  step = ruleStep(currentPrice)
elseif step < 1 then
  step = 1
end

local minBid = 0
if bidCount == 0 then
  if startPrice == 0 then
    minBid = step
  else
    minBid = startPrice
  end
else
  minBid = currentPrice + step
end

if buyoutPrice > 0 and minBid > buyoutPrice then
  minBid = buyoutPrice
end

if amount < minBid then
  return {"REJECT", "low", "当前最低有效出价为 ¥" .. tostring(minBid)}
end

if buyoutPrice > 0 and amount > buyoutPrice then
  return {"REJECT", "high", "出价不能超过封顶价 ¥" .. tostring(buyoutPrice)}
end

-- 4. Buyout & Anti-sniping calculation
local isBuyout = 0
if buyoutPrice > 0 and amount >= buyoutPrice then
  isBuyout = 1
end

local triggeredExtend = 0
local newEndAt = endAt
local newExtendedCount = extendedCount
if isBuyout == 0 and extendSec > 0 and endAt > 0 then
  if (endAt - nowMs) <= (extendSec * 1000) then
    newEndAt = nowMs + (extendSec * 1000)
    newExtendedCount = extendedCount + 1
    triggeredExtend = 1
  end
end

local newBidCount = bidCount + 1
local newViewerCount = viewerCount + 1
local newVersion = version + 1
local newStatus = "LIVE"
local isExplaining = "1"
local endedAt = 0
local endReason = ""

if isBuyout == 1 then
  newStatus = "SOLD"
  isExplaining = "0"
  endedAt = nowMs
  endReason = "BUYOUT"
end

-- 5. Persist hot state atomically
redis.call("HSET", aucKey,
  "status", newStatus,
  "is_explaining", isExplaining,
  "current_price", tostring(amount),
  "bid_count", tostring(newBidCount),
  "viewer_count", tostring(newViewerCount),
  "leader_user_id", userId,
  "leader_name", userName,
  "end_at", tostring(newEndAt),
  "ended_at", tostring(endedAt),
  "end_reason", endReason,
  "extended_count", tostring(newExtendedCount),
  "version", tostring(newVersion)
)

if isBuyout == 1 then
  redis.call("ZREM", zsetKey, auctionId)
elseif triggeredExtend == 1 then
  redis.call("ZADD", zsetKey, newEndAt, auctionId)
end

-- 6. Mark idempotency key (TTL 10m) & append to durable Redis Stream
redis.call("SET", idemKey, bidId, "EX", 600)
redis.call("XADD", streamKey, "MAXLEN", "~", 50000, "*",
  "bid_id", bidId,
  "auction_id", auctionId,
  "user_id", userId,
  "user_name", userName,
  "amount", tostring(amount),
  "is_buyout", tostring(isBuyout),
  "triggered_extend", tostring(triggeredExtend),
  "request_id", requestId,
  "created_at", tostring(nowMs),
  "status", newStatus,
  "bid_count", tostring(newBidCount),
  "viewer_count", tostring(newViewerCount),
  "end_at", tostring(newEndAt),
  "ended_at", tostring(endedAt),
  "end_reason", endReason,
  "extended_count", tostring(newExtendedCount),
  "version", tostring(newVersion)
)

return {
  "OK",
  tostring(isBuyout),
  tostring(triggeredExtend),
  tostring(newEndAt),
  tostring(newVersion),
  leaderUserId,
  tostring(newBidCount),
  tostring(newExtendedCount),
  tostring(newViewerCount)
}

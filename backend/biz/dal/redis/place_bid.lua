-- KEYS[1] = {prefix}bb:auc:{auction_id}        (Hash)
-- KEYS[2] = {prefix}bb:idem:{request_id}       (String)
-- KEYS[3] = {prefix}bb:active_ends             (ZSET)
-- KEYS[4] = {prefix}bb:bid_stream              (Stream)
-- KEYS[5] = {prefix}bb:proxy_rank:{auction_id} (ZSET: member=user_id, score=max_price)
-- KEYS[6] = {prefix}bb:proxy_meta:{auction_id} (Hash: field=user_id, value=max_price|seq|user_name)
-- ARGV: [1]auction_id [2]bid_id [3]user_id [4]user_name [5]amount [6]request_id [7]now_ms [8]auto_bid_id

local aucKey       = KEYS[1]
local idemKey      = KEYS[2]
local zsetKey      = KEYS[3]
local streamKey    = KEYS[4]
local proxyRankKey = KEYS[5]
local proxyMetaKey = KEYS[6]

local auctionId = ARGV[1]
local bidId     = ARGV[2]
local userId    = ARGV[3]
local userName  = ARGV[4]
local amount    = tonumber(ARGV[5])
local requestId = ARGV[6]
local nowMs     = tonumber(ARGV[7])
local autoBidId = ARGV[8] or (bidId .. "_auto")

local function reject(code, reason)
  return cjson.encode({ accepted = false, code = code, reason = reason })
end

-- 1. Idempotency check
if redis.call("EXISTS", idemKey) == 1 then
  return reject("idem", "重复提交，已幂等拦截")
end

-- 2. Auction hot-state check
if redis.call("EXISTS", aucKey) == 0 then
  return reject("ended", "竞拍场次未在热态中或已结束")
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
local leaderName    = vals[5] or ""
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
  return reject("ended", "本场竞拍已结束")
end

if leaderUserId ~= "" and leaderUserId == userId then
  return reject("self", "您当前已是最高领先者，无需连续给自己加价")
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

local function stepFor(p)
  if incMode ~= "FIXED" then
    return ruleStep(p)
  end
  if fixedInc < 1 then return 1 end
  return fixedInc
end

local function nextMinBid(price, cnt)
  local st = stepFor(price)
  local m = 0
  if cnt == 0 then
    if startPrice == 0 then m = st else m = startPrice end
  else
    m = price + st
  end
  if buyoutPrice > 0 and m > buyoutPrice then
    m = buyoutPrice
  end
  return m
end

local function unpackMeta(raw)
  if not raw then return 0, 0, "" end
  local p1 = string.find(raw, "|", 1, true)
  if not p1 then return 0, 0, "" end
  local p2 = string.find(raw, "|", p1 + 1, true)
  if not p2 then return 0, 0, "" end
  local mp = tonumber(string.sub(raw, 1, p1 - 1)) or 0
  local sq = tonumber(string.sub(raw, p1 + 1, p2 - 1)) or 0
  local nm = string.sub(raw, p2 + 1)
  return mp, sq, nm
end

-- Pick highest proxy (max_price DESC, seq ASC) excluding excludeUid
local function pickTopProxy(excludeUid)
  local topPair = redis.call("ZREVRANGE", proxyRankKey, 0, 1, "WITHSCORES")
  if #topPair == 0 then return nil end

  local checkedScores = {}
  for idx = 1, #topPair, 2 do
    local sc = topPair[idx + 1]
    if not checkedScores[sc] then
      checkedScores[sc] = true
      local tied = redis.call("ZRANGEBYSCORE", proxyRankKey, sc, sc)
      local best = nil
      for _, uid in ipairs(tied) do
        if uid ~= excludeUid then
          local mp, sq, nm = unpackMeta(redis.call("HGET", proxyMetaKey, uid))
          if mp > 0 and (best == nil or sq < best.seq) then
            best = { userId = uid, maxPrice = mp, seq = sq, userName = nm }
          end
        end
      end
      if best ~= nil then
        return best
      end
    end
  end
  return nil
end

local minBid = nextMinBid(currentPrice, bidCount)
if amount < minBid then
  return reject("low", "当前最低有效出价为 ¥" .. tostring(minBid))
end
if buyoutPrice > 0 and amount > buyoutPrice then
  return reject("high", "出价不能超过封顶价 ¥" .. tostring(buyoutPrice))
end

local prevLeaderBeforeManual = leaderUserId

local function appendBidStream(bId, uId, uName, amt, buyoutFlag, extFlag, autoFlag, rId, ts)
  redis.call("XADD", streamKey, "MAXLEN", "~", 50000, "*",
    "bid_id", bId,
    "auction_id", auctionId,
    "user_id", uId,
    "user_name", uName,
    "amount", tostring(amt),
    "is_buyout", tostring(buyoutFlag),
    "triggered_extend", tostring(extFlag),
    "is_auto_bid", tostring(autoFlag),
    "request_id", rId,
    "created_at", tostring(ts)
  )
end

-- 4. Apply Manual Bid #1
local isBuyout1 = (buyoutPrice > 0 and amount >= buyoutPrice) and 1 or 0
local triggeredExtend1 = 0
local newEndAt = endAt
local newExtendedCount = extendedCount
if isBuyout1 == 0 and extendSec > 0 and endAt > 0 then
  if (endAt - nowMs) <= (extendSec * 1000) then
    newEndAt = nowMs + (extendSec * 1000)
    newExtendedCount = extendedCount + 1
    triggeredExtend1 = 1
  end
end

local finalPrice = amount
local finalLeaderId = userId
local finalLeaderName = userName
local newBidCount = bidCount + 1
local newViewerCount = viewerCount + 1
local newVersion = version + 1
local finalBuyout = isBuyout1

appendBidStream(bidId, userId, userName, amount, isBuyout1, triggeredExtend1, 0, requestId, nowMs)

local exhaustedList = {}
local exhaustedSet = {}
local function markExhausted(uid)
  if uid ~= "" and not exhaustedSet[uid] then
    exhaustedSet[uid] = true
    table.insert(exhaustedList, uid)
  end
end

local autoBidObj = nil
local endedAllProxies = false

-- 5. Atomic Sky-Lamp Proxy Defense
if isBuyout1 == 1 then
  redis.call("DEL", proxyRankKey, proxyMetaKey)
  endedAllProxies = true
else
  local minAuto = nextMinBid(amount, newBidCount)

  -- If manual bidder also had an active proxy <= amount, exhaust it
  local selfScore = redis.call("ZSCORE", proxyRankKey, userId)
  if selfScore and tonumber(selfScore) <= amount then
    redis.call("ZREM", proxyRankKey, userId)
    redis.call("HDEL", proxyMetaKey, userId)
    markExhausted(userId)
  end

  -- Prune all other proxies that cannot cover a full next step (< minAuto)
  local weak = redis.call("ZRANGEBYSCORE", proxyRankKey, "-inf", tostring(minAuto - 1))
  for _, uid in ipairs(weak) do
    if uid ~= userId then
      redis.call("ZREM", proxyRankKey, uid)
      redis.call("HDEL", proxyMetaKey, uid)
      markExhausted(uid)
    end
  end

  -- Check if any defending proxy can counter at minAuto
  local defender = pickTopProxy(userId)
  if defender ~= nil and defender.maxPrice >= minAuto then
    local autoAmt = minAuto
    local autoBuyout = (buyoutPrice > 0 and autoAmt >= buyoutPrice) and 1 or 0
    local autoExtend = 0
    if autoBuyout == 0 and triggeredExtend1 == 0 and extendSec > 0 and newEndAt > 0 then
      if (newEndAt - nowMs) <= (extendSec * 1000) then
        newEndAt = nowMs + (extendSec * 1000)
        newExtendedCount = newExtendedCount + 1
        autoExtend = 1
      end
    end

    local autoTs = nowMs + 1
    newBidCount = newBidCount + 1
    newVersion = newVersion + 1
    finalPrice = autoAmt
    finalLeaderId = defender.userId
    finalLeaderName = defender.userName
    finalBuyout = autoBuyout

    appendBidStream(autoBidId, defender.userId, defender.userName, autoAmt, autoBuyout, autoExtend, 1, requestId .. ":auto", autoTs)

    autoBidObj = {
      id = autoBidId,
      userId = defender.userId,
      userName = defender.userName,
      amount = autoAmt,
      isBuyout = (autoBuyout == 1),
      triggeredExtend = (autoExtend == 1),
      createdAt = autoTs
    }

    if autoBuyout == 1 then
      redis.call("DEL", proxyRankKey, proxyMetaKey)
      endedAllProxies = true
    else
      local afterMin = nextMinBid(autoAmt, newBidCount)
      local weakAfter = redis.call("ZRANGEBYSCORE", proxyRankKey, "-inf", tostring(afterMin - 1))
      for _, uid in ipairs(weakAfter) do
        if uid ~= defender.userId then
          redis.call("ZREM", proxyRankKey, uid)
          redis.call("HDEL", proxyMetaKey, uid)
          markExhausted(uid)
        end
      end
    end
  end
end

local newStatus = "LIVE"
local isExplaining = "1"
local endedAt = 0
local endReason = ""
if finalBuyout == 1 then
  newStatus = "SOLD"
  isExplaining = "0"
  endedAt = (autoBidObj ~= nil) and autoBidObj.createdAt or nowMs
  endReason = "BUYOUT"
end

-- 6. Persist final hot state atomically
redis.call("HSET", aucKey,
  "status", newStatus,
  "is_explaining", isExplaining,
  "current_price", tostring(finalPrice),
  "bid_count", tostring(newBidCount),
  "viewer_count", tostring(newViewerCount),
  "leader_user_id", finalLeaderId,
  "leader_name", finalLeaderName,
  "end_at", tostring(newEndAt),
  "ended_at", tostring(endedAt),
  "end_reason", endReason,
  "extended_count", tostring(newExtendedCount),
  "version", tostring(newVersion)
)

if finalBuyout == 1 then
  redis.call("ZREM", zsetKey, auctionId)
elseif triggeredExtend1 == 1 or (autoBidObj ~= nil and autoBidObj.triggeredExtend) then
  redis.call("ZADD", zsetKey, newEndAt, auctionId)
end

redis.call("SET", idemKey, bidId, "EX", 600)
local proxyCount = tonumber(redis.call("ZCARD", proxyRankKey)) or 0

return cjson.encode({
  accepted = true,
  manualIsBuyout = (isBuyout1 == 1),
  manualTriggeredExtend = (triggeredExtend1 == 1),
  finalIsBuyout = (finalBuyout == 1),
  finalPrice = finalPrice,
  finalLeaderId = finalLeaderId,
  finalLeaderName = finalLeaderName,
  prevLeaderId = prevLeaderBeforeManual,
  newEndAt = newEndAt,
  newVersion = newVersion,
  newBidCount = newBidCount,
  newExtendedCount = newExtendedCount,
  newViewerCount = newViewerCount,
  proxyCount = proxyCount,
  endedAllProxies = endedAllProxies,
  exhaustedCsv = table.concat(exhaustedList, ","),
  autoBid = autoBidObj
})

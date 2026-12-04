-- KEYS[1] = {prefix}bb:auc:{auction_id}        (Hash)
-- KEYS[2] = {prefix}bb:idem:{request_id}       (String)
-- KEYS[3] = {prefix}bb:active_ends             (ZSET)
-- KEYS[4] = {prefix}bb:bid_stream              (Stream)
-- KEYS[5] = {prefix}bb:proxy_rank:{auction_id} (ZSET)
-- KEYS[6] = {prefix}bb:proxy_meta:{auction_id} (Hash)
-- KEYS[7] = {prefix}bb:proxy_seq               (String counter)
-- ARGV: [1]auction_id [2]user_id [3]user_name [4]max_price [5]request_id [6]now_ms [7]bid_id_1 [8]bid_id_2

local aucKey       = KEYS[1]
local idemKey      = KEYS[2]
local zsetKey      = KEYS[3]
local streamKey    = KEYS[4]
local proxyRankKey = KEYS[5]
local proxyMetaKey = KEYS[6]
local proxySeqKey  = KEYS[7]

local auctionId = ARGV[1]
local userId    = ARGV[2]
local userName  = ARGV[3]
local maxPrice  = tonumber(ARGV[4]) or 0
local requestId = ARGV[5]
local nowMs     = tonumber(ARGV[6])
local bidId1    = ARGV[7]
local bidId2    = ARGV[8]

local function fail(code, reason)
  return cjson.encode({ ok = false, code = code, reason = reason })
end

if requestId ~= "" and redis.call("EXISTS", idemKey) == 1 then
  return fail("idem", "重复提交，已幂等拦截")
end

if redis.call("EXISTS", aucKey) == 0 then
  return fail("ended", "竞拍场次未在热态中或已结束")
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
  return fail("ended", "本场竞拍已结束，无法设置点天灯")
end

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

local function packMeta(mp, sq, nm)
  return tostring(mp) .. "|" .. tostring(sq) .. "|" .. nm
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
if maxPrice < minBid then
  return fail("low", "天灯上限不能低于当前最低有效出价 ¥" .. tostring(minBid))
end
if buyoutPrice > 0 and maxPrice > buyoutPrice then
  return fail("high", "天灯上限不能超过封顶价 ¥" .. tostring(buyoutPrice))
end

local prevLeaderInitial = leaderUserId
local newEndAt = endAt
local newExtendedCount = extendedCount
local extendedOnce = false
local finalBuyout = 0
local bid1Obj = nil
local bid2Obj = nil

local function emitAutoBid(slot, bId, uId, uName, amt, rId, ts)
  local isB = (buyoutPrice > 0 and amt >= buyoutPrice) and 1 or 0
  local isExt = 0
  if isB == 0 and not extendedOnce and extendSec > 0 and newEndAt > 0 then
    if (newEndAt - nowMs) <= (extendSec * 1000) then
      newEndAt = nowMs + (extendSec * 1000)
      newExtendedCount = newExtendedCount + 1
      extendedOnce = true
      isExt = 1
    end
  end

  currentPrice = amt
  bidCount = bidCount + 1
  version = version + 1
  leaderUserId = uId
  leaderName = uName
  finalBuyout = isB

  redis.call("XADD", streamKey, "MAXLEN", "~", 50000, "*",
    "bid_id", bId,
    "auction_id", auctionId,
    "user_id", uId,
    "user_name", uName,
    "amount", tostring(amt),
    "is_buyout", tostring(isB),
    "triggered_extend", tostring(isExt),
    "is_auto_bid", "1",
    "request_id", rId,
    "created_at", tostring(ts)
  )

  local obj = {
    id = bId,
    userId = uId,
    userName = uName,
    amount = amt,
    isBuyout = (isB == 1),
    triggeredExtend = (isExt == 1),
    createdAt = ts
  }
  if slot == 1 then bid1Obj = obj else bid2Obj = obj end
end

local exhaustedList = {}
local exhaustedSet = {}
local function markExhausted(uid)
  if uid ~= "" and not exhaustedSet[uid] then
    exhaustedSet[uid] = true
    table.insert(exhaustedList, uid)
  end
end

local function clearOtherProxies(keepUid)
  local all = redis.call("ZRANGE", proxyRankKey, 0, -1)
  for _, uid in ipairs(all) do
    if uid ~= keepUid then
      redis.call("ZREM", proxyRankKey, uid)
      redis.call("HDEL", proxyMetaKey, uid)
      markExhausted(uid)
    end
  end
end

-- Preserve existing seq if user already had a proxy and is not raising maxPrice
local oldMp, oldSeq, _ = unpackMeta(redis.call("HGET", proxyMetaKey, userId))
local mySeq = 0
if oldMp > 0 and maxPrice <= oldMp then
  mySeq = oldSeq
else
  mySeq = tonumber(redis.call("INCR", proxySeqKey)) or 1
end

local myStatus = "ACTIVE"
local tieLost = false
local endedAllProxies = false
local myAutoInc = 0
local otherAutoUserId = ""
local otherAutoInc = 0

if leaderUserId == userId then
  -- Already leading: save/update protection cap without self-outbidding
  redis.call("ZADD", proxyRankKey, maxPrice, userId)
  redis.call("HSET", proxyMetaKey, userId, packMeta(maxPrice, mySeq, userName))
  clearOtherProxies(userId)
else
  viewerCount = viewerCount + 1
  local def = pickTopProxy(userId)

  if def == nil or def.maxPrice < minBid then
    -- Outcome 4: no competitive rival proxy
    clearOtherProxies(userId)
    emitAutoBid(1, bidId1, userId, userName, minBid, requestId .. ":1", nowMs)
    myAutoInc = 1
    if finalBuyout == 1 then
      redis.call("DEL", proxyRankKey, proxyMetaKey)
      endedAllProxies = true
      myStatus = "ENDED"
    else
      redis.call("ZADD", proxyRankKey, maxPrice, userId)
      redis.call("HSET", proxyMetaKey, userId, packMeta(maxPrice, mySeq, userName))
      myStatus = "ACTIVE"
    end
  elseif maxPrice > def.maxPrice then
    -- Outcome 1: challenger wins!
    local winAfterDef = nextMinBid(def.maxPrice, bidCount + 1)
    if def.maxPrice > currentPrice and def.maxPrice >= minBid and winAfterDef <= maxPrice then
      emitAutoBid(1, bidId1, def.userId, def.userName, def.maxPrice, requestId .. ":1", nowMs)
      otherAutoUserId = def.userId
      otherAutoInc = 1
      emitAutoBid(2, bidId2, userId, userName, winAfterDef, requestId .. ":2", nowMs + 1)
      myAutoInc = 1
    else
      emitAutoBid(1, bidId1, userId, userName, maxPrice, requestId .. ":1", nowMs)
      myAutoInc = 1
    end
    clearOtherProxies(userId)
    if finalBuyout == 1 then
      redis.call("DEL", proxyRankKey, proxyMetaKey)
      endedAllProxies = true
      myStatus = "ENDED"
    else
      redis.call("ZADD", proxyRankKey, maxPrice, userId)
      redis.call("HSET", proxyMetaKey, userId, packMeta(maxPrice, mySeq, userName))
      myStatus = "ACTIVE"
    end
  elseif maxPrice == def.maxPrice then
    -- Outcome 2: exact tie -> earlier defender wins!
    emitAutoBid(1, bidId1, def.userId, def.userName, def.maxPrice, requestId .. ":1", nowMs)
    otherAutoUserId = def.userId
    otherAutoInc = 1
    redis.call("ZREM", proxyRankKey, userId)
    redis.call("HDEL", proxyMetaKey, userId)
    clearOtherProxies(def.userId)
    myStatus = "EXHAUSTED"
    tieLost = true
    if finalBuyout == 1 then
      redis.call("DEL", proxyRankKey, proxyMetaKey)
      endedAllProxies = true
    end
  else
    -- Outcome 3: challenger maxPrice < defender maxPrice -> defender wins!
    local defCounter = nextMinBid(maxPrice, bidCount + 1)
    if defCounter <= def.maxPrice then
      emitAutoBid(1, bidId1, userId, userName, maxPrice, requestId .. ":1", nowMs)
      myAutoInc = 1
      emitAutoBid(2, bidId2, def.userId, def.userName, defCounter, requestId .. ":2", nowMs + 1)
      otherAutoUserId = def.userId
      otherAutoInc = 1
    else
      emitAutoBid(1, bidId1, def.userId, def.userName, def.maxPrice, requestId .. ":1", nowMs)
      otherAutoUserId = def.userId
      otherAutoInc = 1
    end
    redis.call("ZREM", proxyRankKey, userId)
    redis.call("HDEL", proxyMetaKey, userId)
    clearOtherProxies(def.userId)
    myStatus = "EXHAUSTED"
    if finalBuyout == 1 then
      redis.call("DEL", proxyRankKey, proxyMetaKey)
      endedAllProxies = true
    end
  end
end

-- Persist auction hot state whenever a bid was emitted
if bid1Obj ~= nil then
  local newStatus = "LIVE"
  local isExplaining = "1"
  local endedAt = 0
  local endReason = ""
  if finalBuyout == 1 then
    newStatus = "SOLD"
    isExplaining = "0"
    endedAt = (bid2Obj ~= nil) and bid2Obj.createdAt or bid1Obj.createdAt
    endReason = "BUYOUT"
  end
  redis.call("HSET", aucKey,
    "status", newStatus,
    "is_explaining", isExplaining,
    "current_price", tostring(currentPrice),
    "bid_count", tostring(bidCount),
    "viewer_count", tostring(viewerCount),
    "leader_user_id", leaderUserId,
    "leader_name", leaderName,
    "end_at", tostring(newEndAt),
    "ended_at", tostring(endedAt),
    "end_reason", endReason,
    "extended_count", tostring(newExtendedCount),
    "version", tostring(version)
  )
  if finalBuyout == 1 then
    redis.call("ZREM", zsetKey, auctionId)
  elseif extendedOnce then
    redis.call("ZADD", zsetKey, newEndAt, auctionId)
  end
end

if requestId ~= "" then
  redis.call("SET", idemKey, myStatus, "EX", 600)
end

local proxyCount = tonumber(redis.call("ZCARD", proxyRankKey)) or 0

return cjson.encode({
  ok = true,
  myStatus = myStatus,
  mySeq = mySeq,
  tieLost = tieLost,
  myAutoInc = myAutoInc,
  otherAutoUserId = otherAutoUserId,
  otherAutoInc = otherAutoInc,
  finalIsBuyout = (finalBuyout == 1),
  finalPrice = currentPrice,
  finalLeaderId = leaderUserId,
  finalLeaderName = leaderName,
  prevLeaderId = prevLeaderInitial,
  newEndAt = newEndAt,
  newVersion = version,
  newBidCount = bidCount,
  newExtendedCount = newExtendedCount,
  newViewerCount = viewerCount,
  proxyCount = proxyCount,
  endedAllProxies = endedAllProxies,
  exhaustedCsv = table.concat(exhaustedList, ","),
  bid1 = bid1Obj,
  bid2 = bid2Obj
})

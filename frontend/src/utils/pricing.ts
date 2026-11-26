import type { AuctionRule, AuctionSession } from '@/types/auction'

export interface IncrementTier {
  min: number
  max: number | null
  step: number
  label: string
}

/** 抖音官方《新竞拍工具商家使用手册》8 档自适应阶梯加价规则 */
export const RULE_INCREMENT_TIERS: IncrementTier[] = [
  { min: 0, max: 50, step: 5, label: '¥0 – ¥49' },
  { min: 50, max: 150, step: 10, label: '¥50 – ¥149' },
  { min: 150, max: 350, step: 20, label: '¥150 – ¥349' },
  { min: 350, max: 1000, step: 50, label: '¥350 – ¥999' },
  { min: 1000, max: 2000, step: 100, label: '¥1,000 – ¥1,999' },
  { min: 2000, max: 4000, step: 200, label: '¥2,000 – ¥3,999' },
  { min: 4000, max: 10000, step: 500, label: '¥4,000 – ¥9,999' },
  { min: 10000, max: null, step: 1000, label: '≥ ¥10,000' },
]

export function getRuleBasedStep(price: number): number {
  const tier = RULE_INCREMENT_TIERS.find(
    (t) => price >= t.min && (t.max === null || price < t.max),
  )
  return tier ? tier.step : 1000
}

export function getStepIncrement(currentPrice: number, rule: AuctionRule): number {
  if (rule.incrementMode === 'FIXED') {
    return Math.max(1, rule.fixedIncrement)
  }
  return getRuleBasedStep(currentPrice)
}

export function getNextMinBid(auction: AuctionSession): number {
  const step = getStepIncrement(auction.currentPrice, auction.rule)
  let next: number
  if (auction.bidCount === 0) {
    next = auction.rule.startPrice === 0 ? step : auction.rule.startPrice
  } else {
    next = auction.currentPrice + step
  }
  if (auction.rule.buyoutPrice !== null && next > auction.rule.buyoutPrice) {
    return auction.rule.buyoutPrice
  }
  return next
}

export interface QuickBidOption {
  label: string
  amount: number
  isBuyout: boolean
}

export function getQuickBidOptions(auction: AuctionSession): QuickBidOption[] {
  const base = getNextMinBid(auction)
  const step = getStepIncrement(base, auction.rule)
  const buyout = auction.rule.buyoutPrice
  const candidates = [
    { label: '+1手', amount: base },
    { label: '+2手', amount: base + step },
    { label: '+5手', amount: base + step * 4 },
  ]

  const seen = new Set<number>()
  const result: QuickBidOption[] = []
  for (const item of candidates) {
    const capped = buyout !== null ? Math.min(item.amount, buyout) : item.amount
    if (seen.has(capped)) continue
    seen.add(capped)
    result.push({
      label: buyout !== null && capped === buyout ? '封顶直拍' : item.label,
      amount: capped,
      isBuyout: buyout !== null && capped === buyout,
    })
  }
  return result
}

export interface ForceEndEligibility {
  allowed: boolean
  reason?: string
  remainingSec?: number
}

/** 官方规则：仅当 延时时间 > 0 && 无封顶价 && 已持续时长 >= 2 × 设定时长 时允许强制结拍 */
export function checkForceEndEligibility(
  auction: AuctionSession,
  nowMs: number,
): ForceEndEligibility {
  if (auction.status !== 'LIVE' || auction.startedAt === null) {
    return { allowed: false, reason: '当前场次未在竞拍中' }
  }
  if (auction.rule.extendSec <= 0) {
    return { allowed: false, reason: '未开启延时加价（延时=0s），不可强制结拍' }
  }
  if (auction.rule.buyoutPrice !== null) {
    return { allowed: false, reason: '已设置封顶价，不可强制结拍' }
  }
  const requiredMs = auction.rule.durationSec * 2 * 1000
  const elapsedMs = nowMs - auction.startedAt
  if (elapsedMs < requiredMs) {
    const remainingSec = Math.ceil((requiredMs - elapsedMs) / 1000)
    return {
      allowed: false,
      remainingSec,
      reason: `需持续满 2 倍时长（还差 ${remainingSec}s）方可强制结拍`,
    }
  }
  return { allowed: true }
}

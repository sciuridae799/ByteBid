import { useEffect, useState } from 'react'
import {
  Minus,
  Plus,
  Zap,
  ShieldCheck,
  AlertTriangle,
  Clock,
  Crown,
  Sparkles,
  Flame,
  ChevronDown,
  ChevronUp,
  X,
} from 'lucide-react'
import type { AuctionSession, Product } from '@/types/auction'
import { formatCountdown, formatYuan, maskUserName } from '@/utils/format'
import { getNextMinBid, getQuickBidOptions, getStepIncrement } from '@/utils/pricing'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useSessionStore } from '@/stores/useSessionStore'

interface BidPanelProps {
  auction: AuctionSession | null
  product: Product | null
  nowMs: number
}

export function BidPanel({ auction, product, nowMs }: BidPanelProps) {
  const currentUser = useSessionStore((s) => s.currentUser)
  const openAuthModal = useSessionStore((s) => s.openAuthModal)
  const currentUserId = currentUser?.id ?? ''
  const placeBid = useAuctionStore((s) => s.placeBid)
  const outbidBanner = useAuctionStore((s) => s.outbidBanner)
  const dismissOutbid = useAuctionStore((s) => s.dismissOutbid)
  const extendFlashTs = useAuctionStore((s) => s.extendFlashTs)
  const myProxyBids = useAuctionStore((s) => s.myProxyBids)
  const fetchMyProxyBid = useAuctionStore((s) => s.fetchMyProxyBid)
  const setProxyBid = useAuctionStore((s) => s.setProxyBid)
  const cancelProxyBid = useAuctionStore((s) => s.cancelProxyBid)
  const skyLampExhaustedBanner = useAuctionStore((s) => s.skyLampExhaustedBanner)
  const dismissSkyLampExhausted = useAuctionStore((s) => s.dismissSkyLampExhausted)

  const [bidAmount, setBidAmount] = useState(0)
  const [submitting, setSubmitting] = useState(false)
  const [lampOpen, setLampOpen] = useState(false)
  const [lampInput, setLampInput] = useState('')
  const [lampBusy, setLampBusy] = useState(false)

  const minBid = auction ? getNextMinBid(auction) : 0
  const step = auction ? getStepIncrement(auction.currentPrice, auction.rule) : 10

  useEffect(() => {
    if (auction) {
      setBidAmount(getNextMinBid(auction))
    }
  }, [auction?.id, auction?.currentPrice, auction?.bidCount])

  useEffect(() => {
    if (auction?.id && currentUser?.role === 'BUYER') {
      void fetchMyProxyBid(auction.id)
    }
  }, [auction?.id, currentUser?.id, currentUser?.role, fetchMyProxyBid])

  if (!auction || !product) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center text-sm text-white/50">
        主播暂未开启本轮竞拍，可先在「拍品预展」查看即将上拍的好物。
      </div>
    )
  }

  const isLive = auction.status === 'LIVE'
  const isMerchant = currentUser?.role === 'MERCHANT'
  const isLeading = Boolean(isLive && currentUserId && auction.leaderUserId === currentUserId)
  const remainingMs = auction.endAt ? Math.max(0, auction.endAt - nowMs) : 0
  const isUrgent = isLive && remainingMs > 0 && remainingMs <= 10_000
  const showExtendFlash = extendFlashTs !== null && nowMs - extendFlashTs < 3500
  const quickOptions = getQuickBidOptions(auction)
  const buyout = auction.rule.buyoutPrice
  const myProxy = myProxyBids[auction.id] ?? null
  const isLampActive = Boolean(isLive && currentUser?.role === 'BUYER' && myProxy?.status === 'ACTIVE')
  const isLampAtCap = Boolean(isLampActive && myProxy && isLeading && auction.currentPrice >= myProxy.maxPrice)
  const proxyCount = auction.proxyBidCount ?? 0

  const defaultLampTarget = () => {
    const base = minBid + step * 3
    if (buyout !== null) return Math.min(buyout, base)
    return base
  }

  const openLampEditor = (seed?: number) => {
    if (!currentUser) {
      openAuthModal({ hint: '请先登录买家账号后开启点天灯', preferRole: 'BUYER' })
      return
    }
    if (isMerchant) {
      openAuthModal({ hint: '商家主播不能参与点天灯，请切换买家账号', preferRole: 'BUYER' })
      return
    }
    const preset = seed ?? (isLampActive && myProxy ? Math.max(myProxy.maxPrice, minBid) : defaultLampTarget())
    setLampInput(String(preset))
    setLampOpen(true)
  }

  const handleSaveLamp = async () => {
    if (!isLive || lampBusy) return
    const parsed = Math.floor(Number(lampInput))
    if (!Number.isFinite(parsed) || parsed < minBid) {
      useAuctionStore.getState().showToast('warning', `天灯上限不能低于最低有效出价 ${formatYuan(minBid)}`)
      return
    }
    if (buyout !== null && parsed > buyout) {
      useAuctionStore.getState().showToast('warning', `天灯上限不能超过封顶价 ${formatYuan(buyout)}`)
      return
    }
    setLampBusy(true)
    try {
      const ok = await setProxyBid(auction.id, parsed)
      if (ok) setLampOpen(false)
    } finally {
      setLampBusy(false)
    }
  }

  const handleCancelLamp = async () => {
    if (lampBusy) return
    setLampBusy(true)
    try {
      await cancelProxyBid(auction.id)
      setLampOpen(false)
    } finally {
      setLampBusy(false)
    }
  }

  const lampQuickPresets = (() => {
    const list: { label: string; amount: number }[] = []
    const clamp = (v: number) => (buyout !== null ? Math.min(buyout, v) : v)
    const p3 = clamp(minBid + step * 2)
    const p5 = clamp(minBid + step * 4)
    list.push({ label: '+3手', amount: p3 })
    if (p5 > p3) list.push({ label: '+5手', amount: p5 })
    if (buyout !== null && buyout > (list[list.length - 1]?.amount ?? 0)) {
      list.push({ label: '封顶价', amount: buyout })
    } else {
      const p10 = clamp(minBid + step * 9)
      if (p10 > (list[list.length - 1]?.amount ?? 0)) {
        list.push({ label: '+10手', amount: p10 })
      }
    }
    return list
  })()

  const buyoutPct =
    buyout && buyout > 0 ? Math.min(100, Math.round((auction.currentPrice / buyout) * 100)) : null

  const adjustAmount = (delta: number) => {
    const next = bidAmount + delta
    const clampedMin = Math.max(minBid, next)
    setBidAmount(buyout !== null ? Math.min(buyout, clampedMin) : clampedMin)
  }

  const handleSubmit = async (amount = bidAmount) => {
    if (!isLive || isLeading || submitting) return
    if (!currentUser) {
      openAuthModal({ hint: '请先登录买家账号后参与出价', preferRole: 'BUYER' })
      return
    }
    if (isMerchant) {
      openAuthModal({ hint: '商家主播不能参与自己直播间竞拍，请切换买家账号', preferRole: 'BUYER' })
      return
    }
    setSubmitting(true)
    try {
      await placeBid(auction.id, amount)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-3">
      {outbidBanner && outbidBanner.auctionId === auction.id && isLive && (
        <div className="animate-slide-up flex items-center justify-between gap-2 rounded-xl border border-amber-400/35 bg-amber-500/15 px-3.5 py-2.5 text-xs text-amber-200">
          <span className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
            <span>
              您已被 <strong>{maskUserName(outbidBanner.newLeaderName)}</strong>{outbidBanner.isAutoBid ? ' 的天灯自动' : ''}超越（最新{' '}
              <strong className="text-amber-300">{formatYuan(outbidBanner.newPrice)}</strong>）
            </span>
          </span>
          <button
            type="button"
            onClick={dismissOutbid}
            className="shrink-0 whitespace-nowrap text-amber-300/75 hover:text-amber-100"
          >
            知道了
          </button>
        </div>
      )}

      {skyLampExhaustedBanner && skyLampExhaustedBanner.auctionId === auction.id && isLive && (
        <div className="animate-slide-up flex items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-gradient-to-r from-amber-500/20 to-orange-500/15 px-3.5 py-2.5 text-xs text-amber-100">
          <span className="flex items-center gap-2 min-w-0">
            <Flame className="h-4 w-4 shrink-0 text-amber-400" />
            <span className="truncate">
              天灯上限已被超越（现价 <strong className="text-amber-300">{formatYuan(skyLampExhaustedBanner.currentPrice)}</strong>）
            </span>
          </span>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                dismissSkyLampExhausted()
                openLampEditor(defaultLampTarget())
              }}
              className="whitespace-nowrap rounded-md bg-amber-400 px-2 py-0.5 text-[11px] font-bold text-zinc-950 hover:bg-amber-300"
            >
              提高上限
            </button>
            <button
              type="button"
              onClick={dismissSkyLampExhausted}
              className="text-amber-200/70 hover:text-white"
              aria-label="关闭提醒"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {showExtendFlash && (
        <div className="animate-slide-up flex items-center gap-2 rounded-xl border border-orange-400/35 bg-gradient-to-r from-orange-500/20 to-rose-500/20 px-3.5 py-2 text-xs font-medium text-orange-200">
          <Sparkles className="h-4 w-4 text-orange-400 shrink-0" />
          结拍前有新出价，本场已自动顺延 +{auction.rule.extendSec} 秒！
        </div>
      )}

      {/* Price & Countdown Hero */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 text-xs text-white/70">
              <span>{auction.bidCount > 0 ? '当前最高价' : '起拍价'}</span>
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-medium text-white/80">
                {auction.bidCount} 次出价
              </span>
              {isLive && proxyCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                  <Flame className="h-2.5 w-2.5" />
                  {proxyCount} 人点天灯
                </span>
              )}
            </div>
            <div
              key={auction.version}
              className="animate-price-pop mt-1 tabular-nums text-3xl font-extrabold tracking-tight text-white"
            >
              {formatYuan(auction.currentPrice)}
            </div>
          </div>

          <div className="text-right">
            <div className="text-[11px] text-white/65">
              {isLive ? '距结拍剩余' : '场次状态'}
            </div>
            <div
              className={`mt-1 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 tabular-nums text-sm font-bold ${
                isUrgent
                  ? 'bg-[#FE2C55] text-white animate-pulse'
                  : isLive
                    ? 'bg-white/10 text-white'
                    : 'bg-white/5 text-white/50'
              }`}
            >
              <Clock className="h-3.5 w-3.5 shrink-0" />
              {isLive ? formatCountdown(remainingMs) : auction.status === 'PREVIEW' ? '即将开拍' : auction.status === 'SOLD' ? '已成交' : '已流拍'}
            </div>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3 text-xs">
          <div className="flex items-center gap-1.5 text-white/85">
            <Crown className={`h-3.5 w-3.5 shrink-0 ${auction.leaderName ? 'text-amber-400' : 'text-white/30'}`} />
            {auction.leaderName ? (
              <span>
                领先：
                <strong className={isLeading ? 'text-emerald-400' : 'text-white'}>
                  {isLeading ? `${auction.leaderName}（我）` : maskUserName(auction.leaderName)}
                </strong>
              </span>
            ) : (
              <span className="text-white/60">暂无人出价，抢占首拍</span>
            )}
          </div>
          <div className="text-[11px] text-white/65">
            {auction.rule.incrementMode === 'RULE_BASED'
              ? `阶梯加价 +${formatYuan(step)}`
              : `固定加价 +${formatYuan(step)}`}
            {auction.rule.extendSec > 0 ? ` · 延时 ${auction.rule.extendSec}s` : ''}
          </div>
        </div>

        {buyout !== null && buyoutPct !== null && (
          <div className="mt-3">
            <div className="flex items-center justify-between text-[11px] text-white/60">
              <span>封顶一口价 {formatYuan(buyout)}</span>
              <span className="tabular-nums">{buyoutPct}%</span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/10">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber-400 to-[#FE2C55] transition-all duration-300"
                style={{ width: `${buyoutPct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* Consumer Bidding Controls */}
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/30 p-1.5">
          <button
            type="button"
            disabled={!isLive || bidAmount <= minBid}
            onClick={() => adjustAmount(-step)}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/15 disabled:opacity-30"
          >
            <Minus className="h-4 w-4" />
          </button>
          <div className="text-center">
            <div className="text-[11px] text-white/60">我的出价（最低 {formatYuan(minBid)}）</div>
            <div className="tabular-nums text-xl font-bold text-white">{formatYuan(bidAmount)}</div>
          </div>
          <button
            type="button"
            disabled={!isLive || (buyout !== null && bidAmount >= buyout)}
            onClick={() => adjustAmount(step)}
            className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/10 text-white hover:bg-white/15 disabled:opacity-30"
          >
            <Plus className="h-4 w-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {quickOptions.map((opt) => (
            <button
              key={opt.amount}
              type="button"
              disabled={!isLive || isLeading}
              onClick={() => setBidAmount(opt.amount)}
              className={`rounded-xl border px-2 py-2 text-center transition-all disabled:opacity-35 ${
                bidAmount === opt.amount
                  ? opt.isBuyout
                    ? 'border-amber-400 bg-amber-400/15 text-amber-300'
                    : 'border-[#FE2C55] bg-[#FE2C55]/15 text-white'
                  : 'border-white/10 bg-white/[0.03] text-white/80 hover:border-white/25'
              }`}
            >
              <div className="text-[11px] font-medium opacity-80">{opt.label}</div>
              <div className="tabular-nums text-xs font-bold">{formatYuan(opt.amount)}</div>
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={!isLive || isLeading || submitting}
          onClick={() => void handleSubmit()}
          className={`flex w-full items-center justify-center gap-2 rounded-xl min-h-[48px] py-3.5 text-sm font-bold transition-all ${
            !isLive
              ? 'bg-white/10 text-white/40 cursor-not-allowed'
              : isLeading
                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 cursor-not-allowed'
                : 'bg-gradient-to-r from-[#FE2C55] to-orange-500 text-white shadow-lg shadow-rose-500/25 hover:brightness-110 active:scale-[0.99]'
          }`}
        >
          {!isLive ? (
            auction.status === 'PREVIEW' ? '即将开拍，敬请期待' : '本场竞拍已结束'
          ) : isLeading ? (
            <>
              <ShieldCheck className="h-4 w-4" />
              您当前已领先，暂无需加价
            </>
          ) : buyout !== null && bidAmount >= buyout ? (
            <>
              <Zap className="h-4 w-4" />
              封顶直拍立即成交 · {formatYuan(bidAmount)}
            </>
          ) : !currentUser ? (
            <>
              <Zap className="h-4 w-4" />
              登录买家账号并出价 · {formatYuan(bidAmount)}
            </>
          ) : isMerchant ? (
            <>
              <Zap className="h-4 w-4" />
              切换买家账号参与竞拍
            </>
          ) : (
            <>
              <Zap className="h-4 w-4" />
              立即出价 · {formatYuan(bidAmount)}
            </>
          )}
        </button>

        {isLive && (
          <div className="rounded-xl border border-amber-400/25 bg-amber-500/[0.07] p-2.5 space-y-2.5">
            {isLampActive && myProxy && !lampOpen ? (
              <div className="flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300">
                    <Flame className="h-3.5 w-3.5" />
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="flex items-center gap-1.5 font-semibold text-amber-200">
                      <span className="truncate">天灯守护中 · 上限 {formatYuan(myProxy.maxPrice)}</span>
                    </div>
                    <div className="mt-0.5 text-[10px] text-amber-200/65">
                      {isLampAtCap
                        ? '已出至上限 · 暂列领先（仅本人可见）'
                        : `已自动出价 ${myProxy.autoBidCount} 次 · 仅本人可见`}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => openLampEditor(Math.max(myProxy.maxPrice, minBid))}
                    className="rounded-lg border border-amber-400/35 bg-amber-400/15 px-2 py-1 text-[11px] font-semibold text-amber-200 hover:bg-amber-400/25"
                  >
                    修改
                  </button>
                  <button
                    type="button"
                    disabled={lampBusy}
                    onClick={() => void handleCancelLamp()}
                    className="rounded-lg border border-white/15 bg-white/5 px-2 py-1 text-[11px] font-medium text-white/75 hover:bg-white/10 disabled:opacity-40"
                  >
                    取消
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => (lampOpen ? setLampOpen(false) : openLampEditor())}
                className="flex w-full items-center justify-between gap-2 text-left text-xs"
              >
                <span className="flex items-center gap-2">
                  <Flame className="h-4 w-4 shrink-0 text-amber-400" />
                  <span className="font-semibold text-amber-200">点天灯 · 自动跟拍</span>
                  <span className="text-[11px] text-white/50">设上限，被超自动加一手</span>
                </span>
                {lampOpen ? (
                  <ChevronUp className="h-4 w-4 shrink-0 text-amber-300/80" />
                ) : (
                  <ChevronDown className="h-4 w-4 shrink-0 text-amber-300/80" />
                )}
              </button>
            )}

            {lampOpen && (
              <div className="space-y-2 border-t border-amber-400/20 pt-2.5">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs font-bold text-amber-300">
                      ¥
                    </span>
                    <input
                      type="number"
                      min={minBid}
                      max={buyout ?? undefined}
                      step={step}
                      value={lampInput}
                      onChange={(e) => setLampInput(e.target.value)}
                      placeholder={`最低 ${minBid}`}
                      className="w-full rounded-lg border border-amber-400/35 bg-black/40 py-2 pl-7 pr-3 tabular-nums text-sm font-bold text-white placeholder:text-white/30 focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={lampBusy}
                    onClick={() => void handleSaveLamp()}
                    className="shrink-0 whitespace-nowrap rounded-lg bg-gradient-to-r from-amber-400 to-orange-400 px-3.5 py-2 text-xs font-bold text-zinc-950 hover:brightness-105 disabled:opacity-50"
                  >
                    {lampBusy ? '提交中...' : isLampActive ? '保存上限' : '开启天灯'}
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {lampQuickPresets.map((opt) => (
                    <button
                      key={opt.amount}
                      type="button"
                      onClick={() => setLampInput(String(opt.amount))}
                      className={`rounded-md border px-2 py-0.5 text-[11px] tabular-nums transition-colors ${
                        Number(lampInput) === opt.amount
                          ? 'border-amber-400 bg-amber-400/25 font-semibold text-amber-200'
                          : 'border-white/10 bg-white/5 text-white/70 hover:border-amber-400/40'
                      }`}
                    >
                      {opt.label} {formatYuan(opt.amount)}
                    </button>
                  ))}
                  {isLampActive && (
                    <button
                      type="button"
                      disabled={lampBusy}
                      onClick={() => void handleCancelLamp()}
                      className="ml-auto text-[11px] text-rose-300/90 hover:text-rose-200"
                    >
                      取消守护
                    </button>
                  )}
                </div>

                <p className="text-[10px] leading-relaxed text-white/50">
                  最低 {formatYuan(minBid)}{buyout !== null ? ` · 最高 ${formatYuan(buyout)}` : ''}；上限严格保密，同价先到先得，可随时取消后续跟拍（已出价不可撤回）。
                </p>
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-center gap-3 text-[11px] text-white/60">
          {product.serviceTags.slice(0, 3).map((tag) => (
            <span key={tag} className="inline-flex items-center gap-1">
              <span className="h-1 w-1 rounded-full bg-white/35" />
              {tag}
            </span>
          ))}
        </div>
      </div>
    </div>
  )
}

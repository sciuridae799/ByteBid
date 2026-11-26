import { Flame, Clock, Eye } from 'lucide-react'
import type { AuctionSession, Product } from '@/types/auction'
import { ProductArtwork } from '@/components/common/ProductArtwork'
import { formatYuan } from '@/utils/format'
import { getNextMinBid } from '@/utils/pricing'

interface ExplainCardProps {
  auction: AuctionSession
  product: Product
  nowMs: number
  isLeading: boolean
  onBidClick?: () => void
  compact?: boolean
}

export function ExplainCard({
  auction,
  product,
  nowMs,
  isLeading,
  onBidClick,
  compact = false,
}: ExplainCardProps) {
  const remainingMs = auction.endAt ? Math.max(0, auction.endAt - nowMs) : 0
  const remainingSec = Math.ceil(remainingMs / 1000)
  const isUrgent = auction.status === 'LIVE' && remainingSec > 0 && remainingSec <= 10
  const nextBid = getNextMinBid(auction)

  const atmosphere =
    auction.status !== 'LIVE'
      ? {
          bg: 'from-zinc-700 to-zinc-800',
          icon: Eye,
          text: auction.status === 'PREVIEW' ? `围观预展 x${auction.viewerCount}` : '本场已结束',
        }
      : isUrgent
        ? {
            bg: 'from-[#FE2C55] to-orange-500 animate-pulse',
            icon: Clock,
            text: `倒数 ${remainingSec} 秒 · 抓紧出价`,
          }
        : auction.bidCount > 0
          ? {
              bg: 'from-orange-500 to-rose-500',
              icon: Flame,
              text: `被加价 x${auction.bidCount} · 热拍中`,
            }
          : {
              bg: 'from-amber-500 to-orange-500',
              icon: Eye,
              text: `围观中 x${auction.viewerCount}`,
            }

  const AtmoIcon = atmosphere.icon

  return (
    <div
      className={`overflow-hidden rounded-2xl shadow-2xl ring-1 ring-white/15 backdrop-blur-md ${
        compact ? 'w-[248px]' : 'w-[292px] sm:w-[310px]'
      }`}
    >
      {/* Top Douyin Live Atmosphere Pill */}
      <div
        className={`flex items-center justify-between bg-gradient-to-r ${atmosphere.bg} px-3 py-1.5 text-[11px] font-semibold text-white`}
      >
        <span className="flex items-center gap-1">
          <AtmoIcon className="h-3.5 w-3.5" />
          {atmosphere.text}
        </span>
        {auction.status === 'LIVE' && (
          <span className="tabular-nums opacity-95">
            {Math.floor(remainingSec / 60)}:{String(remainingSec % 60).padStart(2, '0')}
          </span>
        )}
      </div>

      {/* White Explanation Card Body */}
      <div className="bg-white p-2.5 text-zinc-900">
        <div className="flex gap-2.5">
          <ProductArtwork product={product} size="sm" showAuctionTag />
          <div className="min-w-0 flex-1 flex flex-col justify-between">
            <div className="line-clamp-2 text-xs font-semibold leading-snug text-zinc-900">
              {product.title}
            </div>
            <div className="mt-1 flex items-center gap-1 text-[10px] text-zinc-500">
              <span className="rounded bg-rose-50 px-1.5 py-0.5 font-medium text-[#FE2C55]">
                {auction.rule.incrementMode === 'RULE_BASED'
                  ? '阶梯加价'
                  : `加价 ¥${auction.rule.fixedIncrement}`}
              </span>
              {auction.rule.extendSec > 0 && (
                <span className="rounded bg-orange-50 px-1.5 py-0.5 text-orange-600">
                  延时 {auction.rule.extendSec}s
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="mt-2.5 flex items-end justify-between border-t border-zinc-100 pt-2">
          <div>
            <div className="text-[10px] text-zinc-400">
              {auction.bidCount > 0 ? '当前价' : '起拍价'}
            </div>
            <div
              key={auction.version}
              className="animate-price-pop tabular-nums text-lg font-extrabold leading-none text-[#FE2C55]"
            >
              {formatYuan(auction.currentPrice)}
            </div>
          </div>

          {onBidClick ? (
            <button
              type="button"
              onClick={onBidClick}
              disabled={auction.status !== 'LIVE'}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-all ${
                auction.status !== 'LIVE'
                  ? 'bg-zinc-100 text-zinc-400 cursor-not-allowed'
                  : isLeading
                    ? 'bg-emerald-500 text-white hover:bg-emerald-600'
                    : 'bg-gradient-to-r from-[#FE2C55] to-orange-500 text-white shadow-md shadow-rose-500/25 hover:brightness-110 active:scale-95'
              }`}
            >
              {auction.status !== 'LIVE'
                ? '已结拍'
                : isLeading
                  ? '当前领先'
                  : `出价 ${formatYuan(nextBid)}`}
            </button>
          ) : (
            <span className="rounded-full bg-[#FE2C55] px-3 py-1 text-[11px] font-semibold text-white">
              去出价
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

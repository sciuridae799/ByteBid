import { Eye, Radio, Sparkles, Users } from 'lucide-react'
import type { AuctionSession, LiveFeedEvent, Product } from '@/types/auction'
import { ProductArtwork } from '@/components/common/ProductArtwork'
import { ExplainCard } from '@/components/live/ExplainCard'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useSessionStore } from '@/stores/useSessionStore'
import { getNextMinBid } from '@/utils/pricing'

interface PhonePreviewProps {
  auction: AuctionSession | null
  product: Product | null
  feed: LiveFeedEvent[]
  nowMs: number
}

export function PhonePreview({ auction, product, feed, nowMs }: PhonePreviewProps) {
  const simulateOtherBid = useAuctionStore((s) => s.simulateOtherBid)
  const users = useSessionStore((s) => s.users)

  const handleSimulateBid = async () => {
    if (!auction || auction.status !== 'LIVE') return
    const rival = users.find((u) => u.id !== auction.leaderUserId) ?? users[0]
    await simulateOtherBid(auction.id, rival, getNextMinBid(auction))
  }

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-[264px] overflow-hidden rounded-[32px] border-[6px] border-slate-900 bg-[#0f1117] shadow-lg">
        <div className="relative h-[476px] w-full overflow-hidden">
          {product ? (
            <ProductArtwork product={product} size="phone" className="h-full w-full" />
          ) : (
            <div className="flex h-full items-center justify-center bg-gradient-to-b from-slate-900 to-zinc-950 text-xs text-white/40">
              等待开拍商品
            </div>
          )}

          {/* Top Streamer Pill */}
          <div className="absolute left-2.5 right-2.5 top-2.5 z-20 flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 rounded-full bg-black/55 py-1 pl-1.5 pr-2.5 backdrop-blur-md">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#FE2C55] to-orange-500 text-[9px] font-bold text-white">
                B
              </span>
              <div className="leading-none">
                <div className="text-[10px] font-semibold text-white whitespace-nowrap">ByteBid 臻品馆</div>
                <div className="mt-0.5 flex items-center gap-0.5 text-[9px] text-rose-300">
                  <Radio className="h-2.5 w-2.5 animate-pulse" />
                  实时画面
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10px] text-white/90 backdrop-blur-md tabular-nums">
              <Eye className="h-3 w-3" />
              {auction?.viewerCount ?? 128}
            </span>
          </div>

          {/* Bottom HUD cleanly below upper-middle product safe zone */}
          <div className="absolute inset-x-2.5 bottom-2.5 z-20 flex flex-col gap-1.5">
            {feed.slice(0, 1).map((ev) => (
              <div
                key={ev.id}
                className="inline-flex max-w-full items-center gap-1 rounded-full bg-black/70 px-2.5 py-1 text-[10px] text-white backdrop-blur-md border border-white/10"
              >
                <Sparkles className="h-2.5 w-2.5 shrink-0 text-amber-400" />
                <span className="truncate">{ev.text}</span>
                {ev.highlight && (
                  <span className="shrink-0 font-bold text-amber-300">{ev.highlight}</span>
                )}
              </div>
            ))}

            {auction && product && auction.isExplaining && (
              <div className="flex justify-center">
                <ExplainCard
                  auction={auction}
                  product={product}
                  nowMs={nowMs}
                  isLeading={false}
                  compact
                />
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-3 w-[264px] rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-700">买家端实时镜像</span>
          <span className="text-[11px] text-emerald-600 font-semibold">● 同步在线</span>
        </div>
        {auction?.status === 'LIVE' && (
          <button
            type="button"
            onClick={() => void handleSimulateBid()}
            className="mt-2.5 flex w-full items-center justify-center gap-1.5 whitespace-nowrap rounded-lg border border-blue-200 bg-blue-50 py-2 text-xs font-medium text-[#1664FF] hover:bg-blue-100 transition-colors"
          >
            <Users className="h-3.5 w-3.5 shrink-0" />
            模拟直播间买家出价
          </button>
        )}
      </div>
    </div>
  )
}

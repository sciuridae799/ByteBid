import { Eye, Radio, Sparkles, Clock } from 'lucide-react'
import type { AuctionSession, LiveFeedEvent, Product } from '@/types/auction'
import { ProductArtwork } from '@/components/common/ProductArtwork'
import { ExplainCard } from '@/components/live/ExplainCard'
import { formatYuan } from '@/utils/format'

interface PhonePreviewProps {
  auction: AuctionSession | null
  product: Product | null
  previewAuction?: AuctionSession | null
  previewProduct?: Product | null
  feed: LiveFeedEvent[]
  nowMs: number
}

export function PhonePreview({
  auction,
  product,
  previewAuction = null,
  previewProduct = null,
  feed,
  nowMs,
}: PhonePreviewProps) {
  const isLiveMode = Boolean(auction && product)
  const displayAuction = isLiveMode ? auction : previewAuction
  const displayProduct = isLiveMode ? product : previewProduct

  return (
    <div className="flex flex-col items-center">
      <div className="relative w-[264px] overflow-hidden rounded-[32px] border-[6px] border-slate-900 bg-[#0f1117] shadow-lg">
        <div className="relative h-[476px] w-full overflow-hidden">
          {displayProduct ? (
            <ProductArtwork product={displayProduct} size="phone" className="h-full w-full" />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 bg-gradient-to-b from-slate-900 to-zinc-950 px-6 text-center text-xs text-white/45">
              <Radio className="h-6 w-6 text-white/25" />
              <span>暂无可展示的竞拍商品</span>
            </div>
          )}

          {/* Top Streamer Pill */}
          <div className="absolute left-2.5 right-2.5 top-2.5 z-20 flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 rounded-full bg-black/55 py-1 pl-1.5 pr-2.5 backdrop-blur-md border border-white/10">
              <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#FE2C55] to-orange-500 text-[9px] font-bold text-white">
                B
              </span>
              <div className="leading-none">
                <div className="text-[10px] font-semibold text-white whitespace-nowrap">ByteBid 臻品馆</div>
                {isLiveMode ? (
                  <div className="mt-0.5 flex items-center gap-0.5 text-[9px] text-rose-300">
                    <Radio className="h-2.5 w-2.5 animate-pulse" />
                    实时画面
                  </div>
                ) : (
                  <div className="mt-0.5 flex items-center gap-0.5 text-[9px] text-amber-300">
                    <Sparkles className="h-2.5 w-2.5" />
                    预展预览
                  </div>
                )}
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-black/55 px-2 py-1 text-[10px] text-white/90 backdrop-blur-md border border-white/10 tabular-nums">
              <Eye className="h-3 w-3" />
              {displayAuction?.viewerCount ?? 128}
            </span>
          </div>

          {/* Bottom HUD */}
          <div className="absolute inset-x-2.5 bottom-2.5 z-20 flex flex-col gap-1.5">
            {isLiveMode ? (
              <>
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
              </>
            ) : (
              displayAuction && (
                <div className="rounded-2xl border border-white/15 bg-black/65 p-2.5 text-white backdrop-blur-md shadow-lg space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[10px]">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 px-2 py-0.5 font-semibold text-amber-300">
                      <Clock className="h-2.5 w-2.5" />
                      {displayAuction.status === 'PREVIEW'
                        ? '即将开拍'
                        : displayAuction.status === 'SOLD'
                          ? '已成交 · 可返场'
                          : '已流拍 · 可返场'}
                    </span>
                    <span className="tabular-nums font-bold text-rose-300">
                      {displayAuction.status === 'SOLD' ? '落槌 ' : '起拍 '}
                      {formatYuan(
                        displayAuction.status === 'SOLD'
                          ? displayAuction.currentPrice
                          : displayAuction.rule.startPrice,
                      )}
                    </span>
                  </div>
                  <div className="text-[10px] text-white/70 leading-snug">
                    点击右侧「{displayAuction.status === 'PREVIEW' ? '开始竞拍' : '再次开拍'}」即可同步推流至买家端
                  </div>
                </div>
              )
            )}
          </div>
        </div>
      </div>

      <div className="mt-3 w-[264px] rounded-xl border border-slate-200 bg-white p-3">
        <div className="flex items-center justify-between text-xs">
          <span className="font-medium text-slate-700">
            {isLiveMode ? '买家端实时镜像' : '选中拍品预展镜像'}
          </span>
          <span
            className={`text-[11px] font-semibold ${
              isLiveMode ? 'text-emerald-600' : 'text-[#1664FF]'
            }`}
          >
            {isLiveMode ? '● 同步在线' : '● 联动预览'}
          </span>
        </div>
      </div>
    </div>
  )
}

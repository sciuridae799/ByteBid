import { useMemo, useRef, useState } from 'react'
import {
  Eye,
  Heart,
  Radio,
  Clock,
  Sparkles,
  ShoppingBag,
  Gavel,
  ListChecks,
  AlertCircle,
} from 'lucide-react'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useSessionStore } from '@/stores/useSessionStore'
import { useNow } from '@/utils/useNow'
import { ProductArtwork } from '@/components/common/ProductArtwork'
import { AuctionStatusBadge } from '@/components/common/StatusBadge'
import { ExplainCard } from '@/components/live/ExplainCard'
import { BidPanel } from '@/components/live/BidPanel'
import { LeaderboardPanel } from '@/components/live/LeaderboardPanel'
import { OrdersPanel } from '@/components/live/OrdersPanel'
import { formatYuan } from '@/utils/format'

type RightTab = 'bid' | 'preview' | 'orders'

export function LiveRoomPage() {
  const { products, auctions, bids, orders, feed } = useAuctionStore()
  const { currentUserId, followedStreamer, toggleFollow } = useSessionStore()
  const now = useNow(250)

  const [rightTab, setRightTab] = useState<RightTab>('bid')
  const [selectedAuctionId, setSelectedAuctionId] = useState<string | null>(null)
  const bidPanelRef = useRef<HTMLDivElement | null>(null)

  const liveAuction = useMemo(
    () => auctions.find((a) => a.status === 'LIVE') ?? null,
    [auctions],
  )

  const activeAuction = useMemo(() => {
    if (selectedAuctionId) {
      const found = auctions.find((a) => a.id === selectedAuctionId)
      if (found) return found
    }
    return liveAuction ?? auctions[0] ?? null
  }, [auctions, liveAuction, selectedAuctionId])

  const activeProduct = useMemo(
    () => products.find((p) => p.id === activeAuction?.productId) ?? null,
    [products, activeAuction],
  )

  const activeBids = useMemo(
    () => (activeAuction ? bids.filter((b) => b.auctionId === activeAuction.id) : []),
    [bids, activeAuction],
  )

  const myOrders = useMemo(
    () => orders.filter((o) => o.winnerUserId === currentUserId),
    [orders, currentUserId],
  )

  const pendingPayOrders = myOrders.filter((o) => o.status === 'PENDING_PAY')

  const remainingMs =
    liveAuction?.endAt !== null && liveAuction?.endAt !== undefined
      ? Math.max(0, liveAuction.endAt - now)
      : 0
  const remainingSec = Math.ceil(remainingMs / 1000)
  const isUrgent = Boolean(liveAuction && remainingSec > 0 && remainingSec <= 10)

  const liveProduct = products.find((p) => p.id === liveAuction?.productId) ?? null

  const focusBidArea = () => {
    if (liveAuction) setSelectedAuctionId(liveAuction.id)
    setRightTab('bid')
    bidPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="bg-[#0b0d13] text-white lg:h-[calc(100vh-3.5rem)] lg:overflow-hidden">
      <div className="mx-auto grid max-w-[1600px] grid-cols-1 lg:grid-cols-[1fr_416px] lg:h-full">
        {/* LEFT: Full-bleed Immersive Douyin Live Stage */}
        <section className="relative flex min-h-[410px] sm:min-h-0 sm:h-[580px] lg:h-full flex-col justify-between overflow-hidden border-b border-white/10 lg:border-b-0 lg:border-r">
          {activeProduct ? (
            <ProductArtwork product={activeProduct} size="stage" className="absolute inset-0 h-full w-full" />
          ) : (
            <div className="absolute inset-0 bg-gradient-to-br from-slate-900 to-black" />
          )}

          {/* Top-Left Streamer Pill + Top-Right Status */}
          <div className="relative z-20 p-3 sm:p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-3 rounded-full bg-black/55 py-1.5 pl-2 pr-3 backdrop-blur-md border border-white/15 shadow-lg">
                <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#FE2C55] to-orange-500 text-sm font-extrabold text-white ring-2 ring-[#FE2C55]/50">
                  B
                  <span className="absolute -bottom-1 rounded-full bg-[#FE2C55] px-1.5 text-[8px] font-bold uppercase tracking-wider">
                    LIVE
                  </span>
                </div>
                <div className="leading-tight">
                  <div className="text-sm font-bold text-white whitespace-nowrap">ByteBid 臻品直拍间</div>
                  <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-white/75 whitespace-nowrap">
                    <Radio className="h-3 w-3 text-[#FE2C55]" />
                    源头好物 · 官方直发
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleFollow}
                  className={`ml-1 inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full px-3 py-1 text-xs font-semibold transition-all ${
                    followedStreamer
                      ? 'bg-white/15 text-white/85 hover:bg-white/25'
                      : 'bg-[#FE2C55] text-white hover:bg-[#e8244b]'
                  }`}
                >
                  <Heart className={`h-3 w-3 ${followedStreamer ? 'fill-current text-rose-400' : ''}`} />
                  {followedStreamer ? '已关注' : '关注'}
                </button>
              </div>

              <div className="flex items-center gap-2">
                {activeAuction && <AuctionStatusBadge status={activeAuction.status} dark />}
                {liveAuction && liveAuction.isExplaining && activeAuction?.id === liveAuction.id && (
                  <span className="sm:hidden inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#FE2C55]/90 px-2.5 py-1 text-[11px] font-semibold text-white shadow-sm">
                    <Radio className="h-3 w-3 animate-pulse" />
                    讲解中
                  </span>
                )}
                <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-black/55 px-3 py-1.5 text-xs font-medium text-white/95 backdrop-blur-md border border-white/15 tabular-nums">
                  <Eye className="h-3.5 w-3.5 text-white/75" />
                  {activeAuction?.viewerCount ?? 128} 围观
                </span>
              </div>
            </div>

            {isUrgent && (
              <div className="hidden sm:flex mx-auto max-w-md items-center justify-center gap-2 rounded-full bg-gradient-to-r from-[#FE2C55] to-orange-500 px-4 py-1.5 text-xs font-bold text-white shadow-lg shadow-rose-600/30 animate-pulse">
                <Clock className="h-3.5 w-3.5" />
                距竞拍还有 {remainingSec} 秒结束，抓紧出价！
              </div>
            )}

            {pendingPayOrders.length > 0 && (
              <button
                type="button"
                onClick={() => setRightTab('orders')}
                className="mx-auto flex max-w-lg items-center justify-between gap-3 rounded-xl border border-rose-300/35 bg-rose-500/25 px-4 py-2 text-xs text-rose-50 backdrop-blur-md hover:bg-rose-500/35 transition-colors"
              >
                <span className="flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 text-rose-200 shrink-0" />
                  <span>
                    <strong>待支付：</strong>您有 {pendingPayOrders.length} 笔中拍订单待确认，请及时支付
                  </span>
                </span>
                <span className="shrink-0 whitespace-nowrap rounded-full bg-[#FE2C55] px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  立即支付
                </span>
              </button>
            )}
          </div>

          {/* Bottom HUD: Mobile Urgent Banner + Desktop Danmaku Left & Floating ExplainCard Right */}
          <div className="relative z-20 mt-auto flex flex-col sm:flex-row sm:items-end justify-between gap-3 sm:gap-4 px-4 pb-3 pt-2 sm:p-5 bg-gradient-to-t from-black/85 via-black/35 to-transparent">
            {isUrgent && (
              <div className="sm:hidden mx-auto flex w-full max-w-xs items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#FE2C55] to-orange-500 px-3.5 py-1.5 text-[11px] font-bold text-white shadow-lg shadow-rose-600/30 animate-pulse">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                距竞拍还有 {remainingSec} 秒结束，抓紧出价！
              </div>
            )}
            <div className="hidden sm:block max-w-sm space-y-1.5">
              {feed.slice(0, 4).reverse().map((ev) => (
                <div
                  key={ev.id}
                  className="animate-slide-up inline-flex max-w-full items-center gap-1.5 rounded-full bg-black/65 px-3 py-1.5 text-xs text-white backdrop-blur-md border border-white/15 shadow-md"
                >
                  <Sparkles
                    className={`h-3.5 w-3.5 shrink-0 ${
                      ev.type === 'EXTEND'
                        ? 'text-orange-400'
                        : ev.type === 'SOLD'
                          ? 'text-emerald-400'
                          : 'text-amber-400'
                    }`}
                  />
                  <span className="truncate font-medium">{ev.text}</span>
                  {ev.highlight && (
                    <span className="shrink-0 font-bold text-amber-300 tabular-nums">
                      {ev.highlight}
                    </span>
                  )}
                </div>
              ))}
            </div>

            {liveAuction && liveProduct && liveAuction.isExplaining && (
              <div className="hidden sm:flex sm:w-auto justify-end sm:self-end">
                <ExplainCard
                  auction={liveAuction}
                  product={liveProduct}
                  nowMs={now}
                  isLeading={liveAuction.leaderUserId === currentUserId}
                  onBidClick={focusBidArea}
                />
              </div>
            )}
          </div>
        </section>

        {/* RIGHT: Interactive Bidding / Preview / Orders Rail */}
        <aside
          ref={bidPanelRef}
          className="flex flex-col bg-[#12151f] lg:h-full lg:overflow-hidden"
        >
          <div className="sticky top-14 z-30 lg:static grid shrink-0 grid-cols-3 border-b border-white/10 bg-[#12151f]/95 backdrop-blur-md px-3 pt-3">
            {(
              [
                { key: 'bid', label: '实时出价', icon: Gavel, badge: liveAuction ? 'LIVE' : null },
                { key: 'preview', label: '拍品预展', icon: ListChecks, badge: String(auctions.length) },
                {
                  key: 'orders',
                  label: '我的订单',
                  icon: ShoppingBag,
                  badge: pendingPayOrders.length > 0 ? String(pendingPayOrders.length) : null,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon
              const active = rightTab === tab.key
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setRightTab(tab.key)}
                  className={`relative flex items-center justify-center gap-1.5 whitespace-nowrap pb-3 text-xs font-semibold transition-colors ${
                    active ? 'text-white' : 'text-white/50 hover:text-white/80'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`rounded-full px-1.5 py-0.5 text-[10px] leading-none font-bold ${
                        tab.key === 'bid'
                          ? 'bg-[#FE2C55] text-white'
                          : tab.key === 'orders'
                            ? 'bg-rose-500 text-white'
                            : 'bg-white/10 text-white/70'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                  {active && (
                    <span className="absolute inset-x-4 bottom-0 h-0.5 rounded-full bg-[#FE2C55]" />
                  )}
                </button>
              )
            })}
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
            {rightTab === 'bid' && (
              <>
                <BidPanel auction={activeAuction} product={activeProduct} nowMs={now} />
                <LeaderboardPanel bids={activeBids} />
              </>
            )}

            {rightTab === 'preview' && (
              <div className="space-y-2.5">
                {auctions.map((a) => {
                  const prod = products.find((p) => p.id === a.productId)
                  if (!prod) return null
                  const isSelected = a.id === activeAuction?.id
                  return (
                    <div
                      key={a.id}
                      onClick={() => {
                        setSelectedAuctionId(a.id)
                        setRightTab('bid')
                      }}
                      className={`flex gap-3 rounded-2xl border p-3 cursor-pointer transition-all ${
                        isSelected
                          ? 'border-[#FE2C55]/60 bg-[#FE2C55]/10'
                          : 'border-white/10 bg-white/[0.03] hover:border-white/20'
                      }`}
                    >
                      <ProductArtwork product={prod} size="sm" showAuctionTag />
                      <div className="min-w-0 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="truncate text-xs font-semibold text-white">
                            {prod.title}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {prod.serviceTags.slice(0, 3).map((t) => (
                              <span
                                key={t}
                                className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-white/65"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2">
                          <div className="flex items-baseline gap-1.5">
                            <span className="text-[10px] text-white/45">
                              {a.bidCount > 0 ? '当前价' : '起拍'}
                            </span>
                            <span className="tabular-nums text-sm font-bold text-[#FE2C55]">
                              {formatYuan(a.currentPrice)}
                            </span>
                          </div>
                          <AuctionStatusBadge status={a.status} dark />
                        </div>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}

            {rightTab === 'orders' && <OrdersPanel orders={myOrders} nowMs={now} />}
          </div>
        </aside>
      </div>
    </div>
  )
}

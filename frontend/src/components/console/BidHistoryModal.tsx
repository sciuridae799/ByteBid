import { X, AlertOctagon, Sparkles, Flame, Zap } from 'lucide-react'
import type { AuctionSession, BidRecord, OrderItem, Product } from '@/types/auction'
import { AuctionStatusBadge, OrderStatusBadge } from '@/components/common/StatusBadge'
import { formatDateTime, formatYuan, maskUserName } from '@/utils/format'
import { checkForceEndEligibility } from '@/utils/pricing'

interface BidHistoryModalProps {
  auction: AuctionSession | null
  product: Product | null
  bids: BidRecord[]
  order?: OrderItem
  nowMs: number
  onClose: () => void
  onForceEnd: (auctionId: string) => Promise<void>
}

export function BidHistoryModal({
  auction,
  product,
  bids,
  order,
  nowMs,
  onClose,
  onForceEnd,
}: BidHistoryModalProps) {
  if (!auction || !product) return null

  const eligibility = checkForceEndEligibility(auction, nowMs)

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 p-0 sm:p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-lg overflow-hidden rounded-t-2xl sm:rounded-2xl bg-white shadow-2xl animate-slide-up">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
          <div className="flex items-center gap-2 min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-900">竞拍出价管理</h3>
            <AuctionStatusBadge status={auction.status} />
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-slate-600">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-slate-50 p-3.5 border border-slate-200/80">
            <div className="text-xs font-semibold text-slate-900">{product.title}</div>
            <div className="mt-2 grid grid-cols-3 gap-2 text-xs">
              <div>
                <span className="text-slate-400">当前价</span>
                <div className="mt-0.5 tabular-nums font-bold text-[#FE2C55]">
                  {formatYuan(auction.currentPrice)}
                </div>
              </div>
              <div>
                <span className="text-slate-400">出价次数</span>
                <div className="mt-0.5 tabular-nums font-bold text-slate-800">
                  {auction.bidCount} 次
                </div>
              </div>
              <div>
                <span className="text-slate-400">触发延时</span>
                <div className="mt-0.5 tabular-nums font-bold text-slate-800">
                  {auction.extendedCount} 次
                </div>
              </div>
            </div>
          </div>

          {order && (
            <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs">
              <div>
                <span className="font-semibold text-emerald-900">成交订单：</span>
                <span className="text-emerald-800">
                  {maskUserName(order.winnerName)} · {formatYuan(order.finalPrice)}
                </span>
              </div>
              <OrderStatusBadge status={order.status} />
            </div>
          )}

          {/* Bid Table */}
          <div className="max-h-64 overflow-y-auto rounded-xl border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">竞拍者</th>
                  <th className="px-3.5 py-2.5 font-medium">出价金额</th>
                  <th className="px-3.5 py-2.5 font-medium">标记</th>
                  <th className="px-3.5 py-2.5 font-medium text-right">出价时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bids.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-8 text-center text-slate-400">
                      暂无出价流水
                    </td>
                  </tr>
                ) : (
                  bids.map((b, i) => (
                    <tr key={b.id} className={i === 0 ? 'bg-rose-50/40' : ''}>
                      <td className="px-3.5 py-2.5 font-medium text-slate-800">
                        {maskUserName(b.userName)}
                        {i === 0 && (
                          <span className="ml-1.5 rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-600">
                            最高
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 tabular-nums font-bold text-slate-900">
                        {formatYuan(b.amount)}
                      </td>
                      <td className="px-3.5 py-2.5">
                        <div className="flex flex-wrap items-center gap-1">
                          {b.isAutoBid && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-50 border border-amber-200 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                              <Flame className="h-3 w-3" />天灯自动
                            </span>
                          )}
                          {b.isBuyout ? (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                              <Zap className="h-3 w-3" />封顶成交
                            </span>
                          ) : b.triggeredExtend ? (
                            <span className="inline-flex items-center gap-0.5 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-semibold text-orange-700">
                              <Sparkles className="h-3 w-3" />触发延时
                            </span>
                          ) : !b.isAutoBid ? (
                            <span className="text-slate-400">正常加价</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums text-slate-500">
                        {formatDateTime(b.createdAt)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Official Force End Controls */}
          {auction.status === 'LIVE' && (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-semibold text-slate-800">强制结束竞拍</div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {eligibility.allowed
                      ? '已满足强制结拍条件（已开启延时、未设封顶价且持续满 2 倍时长）'
                      : eligibility.reason}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={!eligibility.allowed}
                  onClick={() => void onForceEnd(auction.id)}
                  className="shrink-0 inline-flex items-center gap-1.5 rounded-lg bg-[#FE2C55] px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-600 disabled:bg-slate-200 disabled:text-slate-400 disabled:cursor-not-allowed"
                >
                  <AlertOctagon className="h-3.5 w-3.5" />
                  强制结拍
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

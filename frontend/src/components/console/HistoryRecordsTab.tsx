import { useState } from 'react'
import { FileText } from 'lucide-react'
import type { AuctionSession, OrderItem, Product } from '@/types/auction'
import { AuctionStatusBadge, OrderStatusBadge } from '@/components/common/StatusBadge'
import { ProductArtwork } from '@/components/common/ProductArtwork'
import { formatDateTime, formatShortDuration, formatYuan, maskUserName } from '@/utils/format'

interface HistoryRecordsTabProps {
  auctions: AuctionSession[]
  products: Product[]
  orders: OrderItem[]
  onInspectBids: (auctionId: string) => void
}

const PAGE_SIZE = 10

export function HistoryRecordsTab({
  auctions,
  products,
  orders,
  onInspectBids,
}: HistoryRecordsTabProps) {
  const [filter, setFilter] = useState<'ALL' | 'SOLD' | 'UNSOLD'>('ALL')
  const [page, setPage] = useState(1)

  const ended = auctions
    .filter((a) => a.status === 'SOLD' || a.status === 'UNSOLD')
    .filter((a) => (filter === 'ALL' ? true : a.status === filter))
    .sort((a, b) => (b.endedAt ?? 0) - (a.endedAt ?? 0))

  const totalPages = Math.max(1, Math.ceil(ended.length / PAGE_SIZE))
  const current = ended.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">竞拍记录与订单履约</h2>
          <p className="text-xs text-slate-500">按结拍时间倒序查看成交、流拍、出价流水与支付状态</p>
        </div>
        <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1 text-xs font-medium">
          {(
            [
              { key: 'ALL', label: '全部' },
              { key: 'SOLD', label: '已成交' },
              { key: 'UNSOLD', label: '已流拍' },
            ] as const
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => {
                setFilter(t.key)
                setPage(1)
              }}
              className={`whitespace-nowrap rounded-md px-3 py-1 transition-colors ${
                filter === t.key ? 'bg-white text-[#1664FF] shadow-xs' : 'text-slate-600'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mobile Card List */}
      <div className="md:hidden space-y-2.5">
        {current.length === 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white py-10 text-center text-xs text-slate-400">
            暂无符合条件的竞拍历史记录
          </div>
        ) : (
          current.map((a) => {
            const product = products.find((p) => p.id === a.productId)
            const order = orders.find((o) => o.auctionId === a.id)
            return (
              <div key={a.id} className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs">
                <div className="flex gap-2.5">
                  {product && <ProductArtwork product={product} size="xs" showAuctionTag />}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-semibold text-slate-900 line-clamp-1">{product?.title ?? a.productId}</span>
                      <AuctionStatusBadge status={a.status} />
                    </div>
                    <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                      <span>落槌 <strong className="text-slate-900">{a.status === 'SOLD' ? formatYuan(a.currentPrice) : '—'}</strong> ({a.bidCount}次)</span>
                      <span>{a.endedAt ? formatDateTime(a.endedAt) : '—'}</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                  {order ? (
                    <div className="flex items-center gap-1.5">
                      <span className="font-medium text-slate-700">{maskUserName(order.winnerName)}</span>
                      <OrderStatusBadge status={order.status} />
                    </div>
                  ) : (
                    <span className="text-slate-400">无成交订单</span>
                  )}
                  <button
                    type="button"
                    onClick={() => onInspectBids(a.id)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-[11px] font-medium text-[#1664FF]"
                  >
                    <FileText className="h-3 w-3" />
                    出价流水
                  </button>
                </div>
              </div>
            )
          })
        )}
      </div>

      <div className="hidden md:block overflow-x-auto rounded-2xl border border-slate-200 bg-white">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
            <tr>
              <th className="px-4 py-3 font-medium whitespace-nowrap">拍品信息</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">竞拍规则</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">状态</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">落槌价</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">中拍与支付</th>
              <th className="px-3 py-3 font-medium whitespace-nowrap">结拍时间</th>
              <th className="px-4 py-3 font-medium text-right whitespace-nowrap">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {current.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400">
                  暂无符合条件的竞拍历史记录
                </td>
              </tr>
            ) : (
              current.map((a) => {
                const product = products.find((p) => p.id === a.productId)
                const order = orders.find((o) => o.auctionId === a.id)
                return (
                  <tr key={a.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        {product && <ProductArtwork product={product} size="xs" showAuctionTag />}
                        <div className="min-w-0 max-w-[260px] 2xl:max-w-[320px]">
                          <div className="truncate font-semibold text-slate-900">
                            {product?.title ?? a.productId}
                          </div>
                          <div className="text-[11px] text-slate-400 whitespace-nowrap">
                            起拍 {formatYuan(a.rule.startPrice)}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                      <div>
                        {a.rule.incrementMode === 'RULE_BASED'
                          ? '8档阶梯'
                          : `固定 +¥${a.rule.fixedIncrement}`}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        {formatShortDuration(a.rule.durationSec)} · 延时 {a.rule.extendSec}s
                      </div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <AuctionStatusBadge status={a.status} />
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      <div className="tabular-nums font-bold text-slate-900">
                        {a.status === 'SOLD' ? formatYuan(a.currentPrice) : '—'}
                      </div>
                      <div className="text-[11px] text-slate-400">{a.bidCount} 次出价</div>
                    </td>
                    <td className="px-3 py-3 whitespace-nowrap">
                      {order ? (
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-700">
                            {maskUserName(order.winnerName)}
                          </span>
                          <OrderStatusBadge status={order.status} />
                        </div>
                      ) : (
                        <span className="text-slate-400">无成交订单</span>
                      )}
                    </td>
                    <td className="px-3 py-3 tabular-nums text-slate-500 whitespace-nowrap">
                      {a.endedAt ? formatDateTime(a.endedAt) : '—'}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => onInspectBids(a.id)}
                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-[#1664FF] hover:bg-blue-50"
                      >
                        <FileText className="h-3 w-3 shrink-0" />
                        出价流水
                      </button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-end gap-2 text-xs text-slate-500">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => p - 1)}
            className="rounded border border-slate-200 bg-white px-2.5 py-1 disabled:opacity-40"
          >
            上一页
          </button>
          <span className="tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="rounded border border-slate-200 bg-white px-2.5 py-1 disabled:opacity-40"
          >
            下一页
          </button>
        </div>
      )}
    </div>
  )
}

import { Clock, CheckCircle2, ShoppingBag, XCircle } from 'lucide-react'
import type { OrderItem } from '@/types/auction'
import { OrderStatusBadge } from '@/components/common/StatusBadge'
import { formatCountdown, formatDateTime, formatYuan } from '@/utils/format'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useSessionStore } from '@/stores/useSessionStore'

interface OrdersPanelProps {
  orders: OrderItem[]
  nowMs: number
}

export function OrdersPanel({ orders, nowMs }: OrdersPanelProps) {
  const payOrder = useAuctionStore((s) => s.payOrder)
  const currentUser = useSessionStore((s) => s.currentUser)
  const openAuthModal = useSessionStore((s) => s.openAuthModal)

  if (!currentUser) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] py-12 px-4 text-center space-y-3">
        <ShoppingBag className="mx-auto h-8 w-8 text-white/25" />
        <p className="text-xs text-white/55">登录后查看您的中拍与待支付订单</p>
        <button
          type="button"
          onClick={() => openAuthModal({ preferRole: 'BUYER' })}
          className="rounded-full bg-[#FE2C55] px-4 py-1.5 text-xs font-bold text-white hover:bg-[#e8244b]"
        >
          立即登录
        </button>
      </div>
    )
  }

  if (orders.length === 0) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] py-12 text-center">
        <ShoppingBag className="mx-auto h-8 w-8 text-white/25" />
        <p className="mt-2 text-xs text-white/45">当前账号暂无中拍订单</p>
      </div>
    )
  }

  return (
    <div className="space-y-3">
      {orders.map((order) => {
        const remainingMs = Math.max(0, order.payDeadlineAt - nowMs)
        return (
          <div
            key={order.id}
            className="rounded-2xl border border-white/10 bg-white/[0.04] p-4 space-y-2.5"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-xs font-semibold text-white line-clamp-2">
                {order.productTitle}
              </div>
              <OrderStatusBadge status={order.status} dark />
            </div>

            <div className="flex items-baseline justify-between text-xs">
              <span className="text-white/45">落槌成交价</span>
              <span className="tabular-nums text-base font-bold text-[#FE2C55]">
                {formatYuan(order.finalPrice)}
              </span>
            </div>

            <div className="text-[11px] text-white/45">
              地址：{order.address}
            </div>

            <div className="flex items-center justify-between border-t border-white/10 pt-2.5 text-[11px]">
              <span className="text-white/40">{formatDateTime(order.createdAt)}</span>
              {order.status === 'PENDING_PAY' ? (
                <button
                  type="button"
                  onClick={() => void payOrder(order.id)}
                  className="inline-flex items-center gap-1 rounded-full bg-[#FE2C55] px-3 py-1 text-xs font-semibold text-white hover:bg-[#e8244b]"
                >
                  <Clock className="h-3 w-3" />
                  <span className="tabular-nums">去支付 {formatCountdown(remainingMs)}</span>
                </button>
              ) : order.status === 'PAID' ? (
                <span className="inline-flex items-center gap-1 text-emerald-400">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  已完成支付
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 text-white/40">
                  <XCircle className="h-3.5 w-3.5" />
                  已超时关闭
                </span>
              )}
            </div>
          </div>
        )
      })}
    </div>
  )
}

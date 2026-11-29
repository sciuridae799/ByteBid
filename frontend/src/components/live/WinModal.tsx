import { useState } from 'react'
import { Gavel, Clock, MapPin, CheckCircle2, X } from 'lucide-react'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { formatCountdown, formatYuan } from '@/utils/format'
import { useNow } from '@/utils/useNow'

export function WinModal() {
  const order = useAuctionStore((s) => s.winOrderModal)
  const dismissWinModal = useAuctionStore((s) => s.dismissWinModal)
  const payOrder = useAuctionStore((s) => s.payOrder)
  const now = useNow(500)
  const [address, setAddress] = useState('')
  const [paying, setPaying] = useState(false)

  if (!order) return null

  const remainingMs = Math.max(0, order.payDeadlineAt - now)

  const handlePay = async () => {
    setPaying(true)
    try {
      await payOrder(order.id, address || order.address)
    } finally {
      setPaying(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-0 sm:p-4 backdrop-blur-sm">
      <div className="relative w-full max-w-md overflow-hidden rounded-t-3xl sm:rounded-3xl bg-white text-zinc-900 shadow-2xl animate-slide-up">
        {/* Golden Douyin Celebratory Banner */}
        <div className="relative bg-gradient-to-br from-amber-400 via-orange-400 to-[#FE2C55] px-6 py-6 text-center text-white">
          <button
            type="button"
            onClick={dismissWinModal}
            className="absolute right-4 top-4 rounded-full bg-black/20 p-1.5 text-white/90 hover:bg-black/30"
          >
            <X className="h-4 w-4" />
          </button>
          <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-t-2xl sm:rounded-2xl bg-white/20 backdrop-blur-md shadow-inner">
            <Gavel className="h-7 w-7 text-amber-100" />
          </div>
          <h2 className="text-xl font-extrabold tracking-tight">恭喜竞拍成功！</h2>
          <p className="mt-1 text-xs text-white/90">已为您锁定中拍商品，请及时确认收货地址并完成支付</p>
        </div>

        <div className="p-6 space-y-4">
          <div className="rounded-2xl bg-zinc-50 p-0 sm:p-4 border border-zinc-100">
            <div className="text-sm font-semibold text-zinc-900">{order.productTitle}</div>
            <div className="mt-2 flex items-baseline justify-between">
              <span className="text-xs text-zinc-500">落槌成交价（默认包邮）</span>
              <span className="tabular-nums text-2xl font-extrabold text-[#FE2C55]">
                {formatYuan(order.finalPrice)}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-1.5 text-xs text-orange-600">
              <Clock className="h-3.5 w-3.5" />
              <span className="tabular-nums">
                距购买失效还剩 {formatCountdown(remainingMs)}
              </span>
            </div>
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1 text-xs font-medium text-zinc-600">
              <MapPin className="h-3.5 w-3.5 text-zinc-400" />
              收货地址（可编辑）
            </label>
            <input
              value={address || order.address}
              onChange={(e) => setAddress(e.target.value)}
              className="w-full rounded-xl border border-zinc-200 px-3 py-2.5 text-xs text-zinc-800 focus:border-[#FE2C55] focus:outline-none"
            />
          </div>

          <div className="flex gap-2.5">
            <button
              type="button"
              onClick={dismissWinModal}
              className="flex-1 rounded-xl border border-zinc-200 py-3 text-xs font-semibold text-zinc-600 hover:bg-zinc-50"
            >
              稍后在订单支付
            </button>
            <button
              type="button"
              disabled={paying}
              onClick={() => void handlePay()}
              className="flex-[1.6] inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-[#FE2C55] to-orange-500 py-3 text-xs font-bold text-white shadow-lg shadow-rose-500/25 hover:brightness-110"
            >
              <CheckCircle2 className="h-4 w-4" />
              {paying ? '支付处理中...' : '确认地址并立即支付'}
            </button>
          </div>
        </div>
      </div>
    </div>
  )
}

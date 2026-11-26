import type { AuctionStatus, OrderStatus } from '@/types/auction'

export function AuctionStatusBadge({ status, dark = false }: { status: AuctionStatus; dark?: boolean }) {
  switch (status) {
    case 'LIVE':
      return (
        <span className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-rose-500/15 px-2.5 py-0.5 text-xs font-semibold text-rose-500 ring-1 ring-inset ring-rose-500/25">
          <span className="relative flex h-2 w-2 shrink-0">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500" />
          </span>
          竞拍中
        </span>
      )
    case 'PREVIEW':
      return (
        <span
          className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
            dark
              ? 'bg-amber-400/15 text-amber-300 ring-1 ring-inset ring-amber-400/25'
              : 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200'
          }`}
        >
          即将开拍
        </span>
      )
    case 'SOLD':
      return (
        <span
          className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
            dark
              ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-inset ring-emerald-500/25'
              : 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
          }`}
        >
          已成交
        </span>
      )
    case 'UNSOLD':
      return (
        <span
          className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${
            dark
              ? 'bg-orange-500/15 text-orange-300 ring-1 ring-inset ring-orange-500/25'
              : 'bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-200'
          }`}
        >
          已流拍
        </span>
      )
  }
}

export function OrderStatusBadge({ status, dark = false }: { status: OrderStatus; dark?: boolean }) {
  if (status === 'PAID') {
    return (
      <span
        className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${
          dark ? 'bg-emerald-500/15 text-emerald-300' : 'bg-emerald-50 text-emerald-700'
        }`}
      >
        已支付
      </span>
    )
  }
  if (status === 'PENDING_PAY') {
    return (
      <span
        className={`inline-flex shrink-0 items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${
          dark ? 'bg-rose-500/20 text-rose-300' : 'bg-rose-50 text-rose-600'
        }`}
      >
        待支付
      </span>
    )
  }
  return (
    <span className="inline-flex shrink-0 items-center whitespace-nowrap rounded-full bg-zinc-500/15 px-2 py-0.5 text-xs text-zinc-400">
      已取消
    </span>
  )
}

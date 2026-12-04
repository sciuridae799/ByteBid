import { useState } from 'react'
import { Trophy, Sparkles, Zap, Flame } from 'lucide-react'
import type { BidRecord } from '@/types/auction'
import { formatTime, formatYuan, maskUserName } from '@/utils/format'
import { useSessionStore } from '@/stores/useSessionStore'

export function LeaderboardPanel({ bids }: { bids: BidRecord[] }) {
  const currentUserId = useSessionStore((s) => s.currentUserId)
  const [view, setView] = useState<'rank' | 'stream'>('rank')

  const topByUser = new Map<string, BidRecord>()
  for (const b of bids) {
    const prev = topByUser.get(b.userId)
    if (!prev || b.amount > prev.amount) {
      topByUser.set(b.userId, b)
    }
  }
  const ranking = Array.from(topByUser.values())
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 6)

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-semibold text-white/90">
          <Trophy className="h-3.5 w-3.5 text-amber-400" />
          实时竞价动态
        </h3>
        <div className="flex items-center rounded-lg bg-white/5 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setView('rank')}
            className={`rounded-md px-2.5 py-0.5 font-medium transition-colors ${
              view === 'rank' ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            排行榜
          </button>
          <button
            type="button"
            onClick={() => setView('stream')}
            className={`rounded-md px-2.5 py-0.5 font-medium transition-colors ${
              view === 'stream' ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white/80'
            }`}
          >
            流水 ({bids.length})
          </button>
        </div>
      </div>

      {bids.length === 0 ? (
        <div className="py-6 text-center text-xs text-white/40">暂无出价记录，抢占头排领先</div>
      ) : view === 'rank' ? (
        <div className="space-y-1.5">
          {ranking.map((item, idx) => {
            const isMe = item.userId === currentUserId
            const rankBadge =
              idx === 0
                ? 'bg-amber-400 text-zinc-950'
                : idx === 1
                  ? 'bg-slate-300 text-zinc-900'
                  : idx === 2
                    ? 'bg-amber-700 text-white'
                    : 'bg-white/10 text-white/60'

            return (
              <div
                key={item.userId}
                className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs ${
                  idx === 0
                    ? 'bg-gradient-to-r from-amber-500/15 to-rose-500/10 border border-amber-400/20'
                    : 'bg-white/[0.03]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold ${rankBadge}`}
                  >
                    {idx + 1}
                  </span>
                  <span className="truncate font-medium text-white">
                    {isMe ? `${item.userName}（我）` : maskUserName(item.userName)}
                  </span>
                  {idx === 0 && (
                    <span className="shrink-0 whitespace-nowrap rounded bg-[#FE2C55] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                      领先
                    </span>
                  )}
                  {item.isAutoBid && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-medium text-amber-300">
                      <Flame className="h-2.5 w-2.5" />天灯
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="tabular-nums font-bold text-white">
                    {formatYuan(item.amount)}
                  </span>
                  <span className="text-[10px] text-white/40 tabular-nums">
                    {formatTime(item.createdAt)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      ) : (
        <div className="max-h-52 space-y-1.5 overflow-y-auto pr-1">
          {bids.slice(0, 20).map((b, idx) => (
            <div
              key={b.id}
              className="flex items-center justify-between rounded-lg bg-white/[0.03] px-3 py-2 text-xs text-white/80"
            >
              <span className="flex items-center gap-1.5 truncate">
                <span className="font-medium text-white">
                  {b.userId === currentUserId ? `${b.userName}（我）` : maskUserName(b.userName)}
                </span>
                {idx === 0 && (
                  <span className="rounded bg-[#FE2C55]/25 px-1.5 py-0.5 text-[10px] text-rose-300">
                    最高
                  </span>
                )}
                {b.isAutoBid && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                    <Flame className="h-2.5 w-2.5" />天灯
                  </span>
                )}
                {b.isBuyout && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-amber-400/20 px-1.5 py-0.5 text-[10px] text-amber-300">
                    <Zap className="h-2.5 w-2.5" />封顶
                  </span>
                )}
                {b.triggeredExtend && (
                  <span className="inline-flex items-center gap-0.5 rounded bg-orange-400/20 px-1.5 py-0.5 text-[10px] text-orange-300">
                    <Sparkles className="h-2.5 w-2.5" />延时
                  </span>
                )}
              </span>
              <span className="flex items-center gap-2 shrink-0 tabular-nums">
                <span className="font-bold text-white">{formatYuan(b.amount)}</span>
                <span className="text-[10px] text-white/40">{formatTime(b.createdAt)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

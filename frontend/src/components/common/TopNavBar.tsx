import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Gavel,
  Radio,
  LayoutDashboard,
  Wifi,
  WifiOff,
  ExternalLink,
  ChevronDown,
  UserPlus,
  RotateCcw,
  Users,
} from 'lucide-react'
import { useSessionStore } from '@/stores/useSessionStore'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { getNextMinBid } from '@/utils/pricing'

export function TopNavBar() {
  const { pathname } = useLocation()
  const isLive = pathname.startsWith('/live')
  const { users, currentUserId, switchUser, addDemoUser } = useSessionStore()
  const wsState = useAuctionStore((s) => s.wsState)
  const auctions = useAuctionStore((s) => s.auctions)
  const simulateReconnect = useAuctionStore((s) => s.simulateReconnect)
  const simulateOtherBid = useAuctionStore((s) => s.simulateOtherBid)
  const resetDemo = useAuctionStore((s) => s.resetDemo)

  const [menuOpen, setMenuOpen] = useState(false)
  const [newName, setNewName] = useState('')

  const currentUser = users.find((u) => u.id === currentUserId) ?? users[0]
  const liveAuction = auctions.find((a) => a.status === 'LIVE') ?? null

  const handleAddUser = (e: React.FormEvent) => {
    e.preventDefault()
    if (!newName.trim()) return
    addDemoUser(newName.trim())
    setNewName('')
    setMenuOpen(false)
  }

  const handleSimulateRival = async () => {
    if (!liveAuction) return
    const rival =
      users.find((u) => u.id !== currentUserId && u.id !== liveAuction.leaderUserId) ??
      users.find((u) => u.id !== liveAuction.leaderUserId)
    if (!rival) return
    await simulateOtherBid(liveAuction.id, rival, getNextMinBid(liveAuction))
    setMenuOpen(false)
  }

  return (
    <header
      className={`sticky top-0 z-40 h-14 border-b backdrop-blur-md transition-colors ${
        isLive
          ? 'border-white/10 bg-[#0d0f15]/95 text-white'
          : 'border-slate-200 bg-white/95 text-slate-900'
      }`}
    >
      <div className="mx-auto flex h-full max-w-[1600px] items-center justify-between gap-2 px-4 sm:px-6">
        {/* Left: Brand & Dual-End Route Switcher */}
        <div className="flex items-center gap-3 sm:gap-4 min-w-0">
          <Link to="/live" className="flex shrink-0 items-center gap-2.5 group">
            <div
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg font-bold shadow-sm transition-transform group-hover:scale-105 ${
                isLive
                  ? 'bg-gradient-to-br from-[#FE2C55] to-orange-500 text-white'
                  : 'bg-[#1664FF] text-white'
              }`}
            >
              <Gavel className="h-4 w-4" />
            </div>
            <div className="flex items-center gap-1.5 whitespace-nowrap text-sm font-bold tracking-tight">
              <span>ByteBid</span>
              <span
                className={`hidden md:inline rounded px-1.5 py-0.5 text-[10px] font-medium ${
                  isLive ? 'bg-white/10 text-white/75' : 'bg-blue-50 text-[#1664FF]'
                }`}
              >
                {isLive ? '直播竞拍' : '抖店中控台'}
              </span>
            </div>
          </Link>

          <nav
            className={`hidden sm:flex shrink-0 items-center rounded-lg p-1 text-xs font-medium ${
              isLive ? 'bg-white/5 border border-white/10' : 'bg-slate-100'
            }`}
          >
            <Link
              to="/live"
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 transition-all ${
                isLive
                  ? 'bg-[#FE2C55] text-white shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Radio className="h-3.5 w-3.5 shrink-0" />
              买家直播间
            </Link>
            <Link
              to="/console"
              className={`flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 transition-all ${
                !isLive
                  ? 'bg-[#1664FF] text-white shadow-sm'
                  : 'text-white/70 hover:text-white'
              }`}
            >
              <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
              商家中控台
            </Link>
          </nav>
        </div>

        {/* Right: Connection Status, Dual-Window Sync Shortcut, User Switcher */}
        <div className="flex shrink-0 items-center gap-2">
          <Link
            to={isLive ? '/console' : '/live'}
            className={`sm:hidden whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium ${
              isLive ? 'bg-white/10 text-white' : 'bg-slate-100 text-slate-700'
            }`}
          >
            {isLive ? '切中控台' : '切直播间'}
          </Link>

          <a
            href={isLive ? '/console' : '/live'}
            target="_blank"
            rel="noreferrer"
            title="新开标签页体验双端实时联动"
            className={`hidden lg:inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
              isLive
                ? 'border border-white/10 bg-white/5 text-white/80 hover:bg-white/10'
                : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
            新窗口开{isLive ? '中控台' : '直播间'}
          </a>

          <button
            type="button"
            onClick={simulateReconnect}
            title="点击可模拟断线重连与状态恢复"
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-medium transition-colors ${
              wsState === 'connected'
                ? isLive
                  ? 'bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                  : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                : 'bg-amber-500/20 text-amber-400 animate-pulse'
            }`}
          >
            {wsState === 'connected' ? (
              <Wifi className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden md:inline">
              {wsState === 'connected' ? '实时同步中' : '重连中...'}
            </span>
          </button>

          {isLive ? (
            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className="flex items-center gap-2 whitespace-nowrap rounded-full border border-white/15 bg-white/5 py-1 pl-1.5 pr-2.5 text-xs font-medium text-white hover:bg-white/10 transition-colors"
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${currentUser.avatarBg} text-[11px] font-bold text-white`}
                >
                  {currentUser.avatarText}
                </span>
                <span className="max-w-[72px] truncate">{currentUser.name}</span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 text-white/60" />
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 mt-2 w-64 z-50 rounded-xl border border-white/10 bg-[#181b24] p-2 shadow-2xl">
                    <div className="px-2 py-1.5 text-[11px] font-medium text-white/50">
                      切换演示买家（支持多窗口互抢）
                    </div>
                    <div className="space-y-1">
                      {users.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => {
                            switchUser(u.id)
                            setMenuOpen(false)
                          }}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
                            u.id === currentUserId
                              ? 'bg-[#FE2C55]/20 text-white'
                              : 'text-white/80 hover:bg-white/5'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <span
                              className={`flex h-6 w-6 items-center justify-center rounded-full bg-gradient-to-br ${u.avatarBg} text-[11px] font-bold text-white`}
                            >
                              {u.avatarText}
                            </span>
                            {u.name}
                          </span>
                          {u.id === currentUserId && (
                            <span className="text-[10px] font-semibold text-[#FE2C55]">当前</span>
                          )}
                        </button>
                      ))}
                    </div>

                    {liveAuction && (
                      <div className="mt-2 border-t border-white/10 pt-2">
                        <button
                          type="button"
                          onClick={() => void handleSimulateRival()}
                          className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-2 text-xs font-medium text-white/90 hover:bg-white/15"
                        >
                          <Users className="h-3.5 w-3.5 text-amber-400" />
                          模拟其他买家抢一手
                        </button>
                      </div>
                    )}

                    <form onSubmit={handleAddUser} className="mt-2 border-t border-white/10 pt-2">
                      <div className="flex gap-1.5">
                        <input
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="新建演示买家昵称"
                          maxLength={10}
                          className="min-w-0 flex-1 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-white placeholder:text-white/35 focus:border-[#FE2C55] focus:outline-none"
                        />
                        <button
                          type="submit"
                          className="inline-flex items-center gap-1 rounded-lg bg-[#FE2C55] px-2.5 py-1.5 text-xs font-medium text-white hover:bg-[#e8244b]"
                        >
                          <UserPlus className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </form>
                  </div>
                </>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void resetDemo()}
              title="重置演示拍品与场次数据"
              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">重置演示</span>
            </button>
          )}
        </div>
      </div>
    </header>
  )
}

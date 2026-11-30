import { Link, useLocation } from 'react-router-dom'
import { Radio, LayoutDashboard, Activity } from 'lucide-react'
import { useOpsThemeStore } from '@/stores/useOpsThemeStore'

export function MobileBottomNav() {
  const { pathname } = useLocation()
  const isBOE = import.meta.env.VITE_APP_ENV === 'boe'
  const isLive = pathname.startsWith('/live')
  const isOps = isBOE && pathname.startsWith('/ops')
  const opsTheme = useOpsThemeStore((s) => s.theme)
  const isOpsDark = isOps && opsTheme === 'dark'
  const isConsole = !isLive && !isOps

  return (
    <nav
      aria-label="移动端平台导航"
      className={`sm:hidden fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-lg safe-pb ${
        isOpsDark
          ? 'border-slate-800 bg-[#080c14]/95 text-slate-400'
          : isLive
            ? 'border-white/10 bg-[#0d0f15]/95 text-white/55'
            : 'border-slate-200 bg-white/95 text-slate-500'
      }`}
    >
      <div className={`grid h-14 ${isBOE ? 'grid-cols-3' : 'grid-cols-2'}`}>
        <Link
          to="/live"
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            isLive ? 'text-[#FE2C55] font-bold' : ''
          }`}
        >
          <Radio className="h-5 w-5" />
          <span>买家直播间</span>
        </Link>
        <Link
          to="/console"
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            isConsole ? 'text-[#1664FF] font-bold' : ''
          }`}
        >
          <LayoutDashboard className="h-5 w-5" />
          <span>商家中控台</span>
        </Link>
        {isBOE && (
          <Link
            to="/ops"
            className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
              isOps ? (isOpsDark ? 'text-blue-400 font-bold' : 'text-[#1664FF] font-bold') : ''
            }`}
          >
            <Activity className="h-5 w-5" />
            <span>运维观测台</span>
          </Link>
        )}
      </div>
    </nav>
  )
}

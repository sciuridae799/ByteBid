import { Link, useLocation } from 'react-router-dom'
import { Radio, LayoutDashboard, FlaskConical } from 'lucide-react'

export function MobileBottomNav() {
  const { pathname } = useLocation()
  const isLive = pathname.startsWith('/live')
  const isLab = pathname.startsWith('/lab')
  const isConsole = !isLive && !isLab

  return (
    <nav
      aria-label="移动端平台导航"
      className={`sm:hidden fixed inset-x-0 bottom-0 z-40 border-t backdrop-blur-lg safe-pb ${
        isLab
          ? 'border-slate-800 bg-[#080c14]/95 text-slate-400'
          : isLive
            ? 'border-white/10 bg-[#0d0f15]/95 text-white/55'
            : 'border-slate-200 bg-white/95 text-slate-500'
      }`}
    >
      <div className="grid h-14 grid-cols-3">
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
        <Link
          to="/lab"
          className={`flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors ${
            isLab ? 'text-emerald-400 font-bold' : ''
          }`}
        >
          <FlaskConical className="h-5 w-5" />
          <span>压测测试台</span>
        </Link>
      </div>
    </nav>
  )
}

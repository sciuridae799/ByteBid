import { resolveAvatarBg } from '@/utils/format'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import {
  Radio,
  LayoutDashboard,
  Activity,
  Wifi,
  WifiOff,
  ExternalLink,
  ChevronDown,
  LogIn,
  LogOut,
  ShieldCheck,
  Check,
  Sun,
  Moon,
} from 'lucide-react'
import { BrandLogo } from '@/components/common/BrandLogo'
import { useSessionStore } from '@/stores/useSessionStore'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useOpsThemeStore } from '@/stores/useOpsThemeStore'

export function TopNavBar() {
  const { pathname } = useLocation()
  const isLive = pathname.startsWith('/live')
  const isOps = pathname.startsWith('/ops')
  const isBOE = import.meta.env.VITE_APP_ENV === 'boe'
  const { theme: opsTheme, toggleTheme: toggleOpsTheme } = useOpsThemeStore()
  const isOpsDark = isOps && opsTheme === 'dark'
  const isDark = isLive || isOpsDark

  const { currentUser, demoAccounts, openAuthModal, quickLogin, logout } = useSessionStore()
  const wsState = useAuctionStore((s) => s.wsState)
  const showToast = useAuctionStore((s) => s.showToast)

  const [menuOpen, setMenuOpen] = useState(false)
  const [envMenuOpen, setEnvMenuOpen] = useState(false)

  const switchEnv = (target: 'cn' | 'boe') => {
    setEnvMenuOpen(false)
    if ((target === 'boe' && isBOE) || (target === 'cn' && !isBOE)) return
    const proto = window.location.protocol
    const host = window.location.hostname
    const path = `${window.location.pathname}${window.location.search}${window.location.hash}`
    const targetUrl = target === 'boe' ? `${proto}//${host}:8000${path}` : `${proto}//${host}${path}`
    window.location.href = targetUrl
  }

  const handleQuickSwitch = async (userId: string) => {
    try {
      const u = await quickLogin(userId)
      showToast('success', `已切换账号：${u.name}（${u.role === 'MERCHANT' ? '商家中控' : '买家'}）`)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '切换失败')
    } finally {
      setMenuOpen(false)
    }
  }

  return (
    <header
      className={`sticky top-0 z-40 h-14 border-b backdrop-blur-md transition-colors ${
        isOpsDark
          ? 'border-slate-800 bg-[#080c14]/95 text-white'
          : isLive
            ? 'border-white/10 bg-[#0d0f15]/95 text-white'
            : 'border-slate-200 bg-white/95 text-slate-900'
      }`}
    >
      <div className="mx-auto flex sm:grid sm:grid-cols-[1fr_auto_1fr] h-full max-w-[1600px] items-center justify-between gap-2 md:gap-3 px-3 md:px-6">
        {/* LEFT: Brand Logo + ByteBid + CN/BOE Switcher */}
        <div className="flex shrink-0 items-center gap-2 sm:gap-2.5 justify-self-start">
          <Link to="/live" className="flex shrink-0 items-center gap-2.5 group">
            <BrandLogo className="h-7 w-7 sm:h-8 sm:w-8 transition-transform duration-200 group-hover:scale-105" />
            <div className="flex flex-col leading-none">
              <span className="whitespace-nowrap text-[15px] font-extrabold tracking-tight">
                ByteBid
              </span>
              <span
                className={`hidden lg:block mt-0.5 whitespace-nowrap text-[10px] font-medium ${
                  isDark ? 'text-white/45' : 'text-slate-400'
                }`}
              >
                抖音商城竞拍
              </span>
            </div>
          </Link>

          <span
            className={`hidden sm:inline-block h-4 w-px ${isDark ? 'bg-white/15' : 'bg-slate-200'}`}
          />

          {/* Clickable CN (Prod) <-> BOE Environment Switcher */}
          <div className="relative flex items-center">
            <button
              type="button"
              onClick={() => setEnvMenuOpen((o) => !o)}
              title="点击切换 CN（线上）与 BOE（线下测试）环境"
              className={`inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[11px] font-extrabold leading-none tracking-wide transition-all cursor-pointer ${
                isBOE
                  ? isDark
                    ? 'border-amber-400/50 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30'
                    : 'border-amber-300 bg-amber-50 text-amber-700 hover:bg-amber-100'
                  : isDark
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                    : 'border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
              }`}
            >
              <span>{isBOE ? 'BOE' : 'CN'}</span>
              <ChevronDown className="h-3 w-3 opacity-75" />
            </button>

            {envMenuOpen && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setEnvMenuOpen(false)} />
                <div className="absolute left-0 top-full mt-2 w-52 z-50 rounded-xl border border-slate-200 bg-white p-1.5 text-slate-800 shadow-2xl">
                  <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    运行环境切换
                  </div>
                  <button
                    type="button"
                    onClick={() => switchEnv('cn')}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      !isBOE ? 'bg-emerald-50 text-emerald-700 font-bold' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-extrabold text-emerald-700">
                          CN
                        </span>
                        <span>线上环境</span>
                      </div>
                      <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                        生产库 · Port 80
                      </div>
                    </div>
                    {!isBOE && <Check className="h-3.5 w-3.5 text-emerald-600" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => switchEnv('boe')}
                    className={`mt-1 flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                      isBOE ? 'bg-amber-50 text-amber-700 font-bold' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-700">
                          BOE
                        </span>
                        <span>线下测试环境</span>
                      </div>
                      <div className="mt-0.5 text-[10px] font-normal text-slate-400">
                        独立测试库 · Port 8000
                      </div>
                    </div>
                    {isBOE && <Check className="h-3.5 w-3.5 text-amber-600" />}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>

        {/* CENTER: Dead-center 3-Platform Segmented Switcher */}
        <nav
          className={`hidden sm:flex shrink-0 items-center justify-self-center h-9 rounded-xl p-1 text-xs font-medium ${
            isDark ? 'bg-white/[0.06] border border-white/10' : 'bg-slate-100 border border-slate-200/60'
          }`}
        >
          <Link
            to="/live"
            className={`inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 md:px-3.5 transition-all ${
              isLive
                ? 'bg-[#FE2C55] text-white shadow-sm font-semibold'
                : isDark
                  ? 'text-white/70 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Radio className="h-3.5 w-3.5 shrink-0" />
            买家直播间
          </Link>
          <Link
            to="/console"
            className={`inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 md:px-3.5 transition-all ${
              !isLive && !isOps
                ? 'bg-[#1664FF] text-white shadow-sm font-semibold'
                : isDark
                  ? 'text-white/70 hover:text-white'
                  : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <LayoutDashboard className="h-3.5 w-3.5 shrink-0" />
            商家中控台
          </Link>
          {isBOE && (
            <Link
              to="/ops"
              className={`inline-flex h-full items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 md:px-3.5 transition-all ${
                isOps
                  ? 'bg-[#1664FF] text-white shadow-sm font-semibold'
                  : isDark
                    ? 'text-white/70 hover:text-white'
                    : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Activity className="h-3.5 w-3.5 shrink-0" />
              运维观测台
            </Link>
          )}
        </nav>

        {/* RIGHT: Clean Ops Shortcuts on /ops; WS Status + Auth Pill on Business Pages */}
        <div className="flex shrink-0 items-center justify-self-end gap-1.5 md:gap-2.5">
          {isOps ? (
            <>
              <button
                type="button"
                onClick={toggleOpsTheme}
                title={isOpsDark ? '切换为浅色主题' : '切换为暗黑主题'}
                className={`inline-flex h-8 shrink-0 whitespace-nowrap items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  isOpsDark
                    ? 'border-slate-700 bg-slate-900 text-amber-300 hover:border-slate-600 hover:bg-slate-800'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white hover:text-[#1664FF]'
                }`}
              >
                {isOpsDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
                <span className="hidden lg:inline">{isOpsDark ? '浅色' : '暗色'}</span>
              </button>
              <a
                href="http://43.139.223.137:3000"
                target="_blank"
                rel="noreferrer"
                className={`inline-flex md:hidden lg:inline-flex h-8 shrink-0 whitespace-nowrap items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  isOpsDark
                    ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600 hover:bg-slate-800'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white hover:text-[#1664FF]'
                }`}
              >
                Grafana
                <ExternalLink className="h-3 w-3 opacity-60" />
              </a>
              <a
                href="http://118.145.147.65:8070"
                target="_blank"
                rel="noreferrer"
                className={`inline-flex md:hidden lg:inline-flex h-8 shrink-0 whitespace-nowrap items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors ${
                  isOpsDark
                    ? 'border-slate-700 bg-slate-900 text-slate-200 hover:border-slate-600 hover:bg-slate-800'
                    : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 hover:bg-white hover:text-[#1664FF]'
                }`}
              >
                Apollo
                <ExternalLink className="h-3 w-3 opacity-60" />
              </a>
            </>
          ) : (
            <>

          <span
            className={`hidden md:inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-medium ${
              wsState === 'connected'
                ? isDark
                  ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/20'
                  : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                : 'bg-amber-500/20 text-amber-400 animate-pulse'
            }`}
          >
            {wsState === 'connected' ? (
              <Wifi className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
            )}
            <span className="hidden xl:inline leading-none">
              {wsState === 'connected' ? '实时同步中' : '重连中...'}
            </span>
          </span>

          {currentUser ? (
            <div className="relative flex items-center">
              <button
                type="button"
                onClick={() => setMenuOpen((o) => !o)}
                className={`inline-flex h-8 items-center gap-2 whitespace-nowrap rounded-full border pl-1 pr-2.5 text-xs font-medium transition-colors cursor-pointer ${
                  isDark
                    ? 'border-white/15 bg-white/5 text-white hover:bg-white/10'
                    : 'border-slate-200 bg-slate-50 text-slate-800 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${resolveAvatarBg(currentUser.avatarBg)} text-[11px] font-bold text-white`}
                >
                  {currentUser.avatarText}
                </span>
                <span className="max-w-[84px] sm:max-w-[110px] truncate leading-none">{currentUser.name}</span>
                <span
                  className={`hidden sm:inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                    currentUser.role === 'MERCHANT'
                      ? isDark
                        ? 'bg-blue-500/25 text-blue-300'
                        : 'bg-blue-50 text-[#1664FF]'
                      : isDark
                        ? 'bg-[#FE2C55]/25 text-rose-300'
                        : 'bg-rose-50 text-rose-600'
                  }`}
                >
                  {currentUser.role === 'MERCHANT' ? '商家' : '买家'}
                </span>
                <ChevronDown className="h-3.5 w-3.5 shrink-0 opacity-60" />
              </button>

              {menuOpen && (
                <>
                  <div className="fixed inset-0 z-40" onClick={() => setMenuOpen(false)} />
                  <div className="absolute right-0 top-full mt-2 w-72 z-50 rounded-xl border border-slate-200 bg-white p-2 text-slate-800 shadow-2xl">
                    <div className="rounded-lg bg-slate-50 px-3 py-2 mb-2">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-slate-900">{currentUser.name}</span>
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          <ShieldCheck className="h-3 w-3" />
                          已登录
                        </span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500">
                        @{currentUser.username} · {currentUser.role === 'MERCHANT' ? '商家主播' : '买家'}
                      </div>
                    </div>

                    <div className="px-2 py-1 text-[11px] font-semibold text-slate-400">
                      切换其他账号
                    </div>
                    <div className="max-h-52 overflow-y-auto space-y-1">
                      {demoAccounts.map((u) => (
                        <button
                          key={u.id}
                          type="button"
                          onClick={() => void handleQuickSwitch(u.id)}
                          className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs transition-colors ${
                            u.id === currentUser.id
                              ? 'bg-blue-50 text-[#1664FF] font-semibold'
                              : 'text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span
                              className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${resolveAvatarBg(u.avatarBg)} text-[10px] font-bold text-white`}
                            >
                              {u.avatarText}
                            </span>
                            <span className="truncate">{u.name}</span>
                          </span>
                          <span className="shrink-0 text-[10px] text-slate-400">
                            {u.role === 'MERCHANT' ? '商家' : '买家'}
                          </span>
                        </button>
                      ))}
                    </div>

                    <div className="mt-2 border-t border-slate-100 pt-2 space-y-1">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuOpen(false)
                          openAuthModal()
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                      >
                        <ExternalLink className="h-3.5 w-3.5 text-slate-400" />
                        账密登录 / 注册新账号
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          logout()
                          setMenuOpen(false)
                          showToast('info', '已退出登录')
                        }}
                        className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        退出当前登录
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal({ preferRole: isLive ? 'BUYER' : 'MERCHANT' })}
              className={`inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-full px-3 md:px-3.5 text-xs font-bold transition-all cursor-pointer ${
                isLive
                  ? 'bg-[#FE2C55] text-white hover:bg-[#e8244b]'
                  : 'bg-[#1664FF] text-white hover:bg-blue-700'
              }`}
            >
              <LogIn className="h-3.5 w-3.5 shrink-0" />
              登录 / 注册
            </button>
          )}
            </>
          )}
        </div>
      </div>
    </header>
  )
}

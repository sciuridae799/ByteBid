import { Suspense, lazy, useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { TopNavBar } from '@/components/common/TopNavBar'
import { MobileBottomNav } from '@/components/common/MobileBottomNav'
import { ToastBar } from '@/components/common/ToastBar'
import { AuthModal } from '@/components/common/AuthModal'
import { WinModal } from '@/components/live/WinModal'
import { LiveRoomPage } from '@/pages/LiveRoomPage'
import { ConsolePage } from '@/pages/ConsolePage'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useSessionStore } from '@/stores/useSessionStore'
import { useOpsThemeStore } from '@/stores/useOpsThemeStore'

const OpsPage = lazy(() => import('@/pages/OpsPage').then((m) => ({ default: m.OpsPage })))

export default function App() {
  const init = useAuctionStore((s) => s.init)
  const tickSettle = useAuctionStore((s) => s.tickSettle)
  const initSession = useSessionStore((s) => s.initSession)

  useEffect(() => {
    if (import.meta.env.VITE_APP_ENV === 'boe') {
      document.title = '[BOE] ByteBid · 抖音商城实时竞拍'
    }
    void initSession()
    let cleanup: (() => void) | undefined
    void init().then((fn) => {
      cleanup = fn
    })
    const timer = window.setInterval(() => {
      void tickSettle()
    }, 500)

    return () => {
      window.clearInterval(timer)
      cleanup?.()
    }
  }, [init, tickSettle, initSession])

  return (
    <BrowserRouter>
      <AppShell />
    </BrowserRouter>
  )
}

function AppShell() {
  const { pathname } = useLocation()
  const isBOE = import.meta.env.VITE_APP_ENV === 'boe'
  const opsTheme = useOpsThemeStore((s) => s.theme)
  const isOps = isBOE && pathname.startsWith('/ops')
  const isLive = pathname.startsWith('/live') || pathname === '/' || (!isBOE && pathname.startsWith('/ops'))
  const shellBg = isLive ? 'bg-[#0b0d13]' : isOps && opsTheme === 'dark' ? 'bg-[#060911]' : 'bg-[#F5F6F8]'

  return (
    <div className={`min-h-screen flex flex-col ${shellBg}`}>
      <TopNavBar />
      <ToastBar />
      <AuthModal />
      <WinModal />
      <div className="flex-1 pb-16 sm:pb-0">
        <Routes>
          <Route path="/" element={<Navigate to="/live" replace />} />
          <Route path="/live" element={<LiveRoomPage />} />
          <Route path="/console" element={<ConsolePage />} />
          {isBOE && (
            <Route
              path="/ops"
              element={
                <Suspense
                  fallback={
                    <div className="min-h-[calc(100vh-3.5rem)] bg-[#F5F6F8] flex items-center justify-center text-xs text-slate-400">
                      加载运维观测台...
                    </div>
                  }
                >
                  <OpsPage />
                </Suspense>
              }
            />
          )}
          <Route path="*" element={<Navigate to="/live" replace />} />
        </Routes>
      </div>
      <MobileBottomNav />
    </div>
  )
}

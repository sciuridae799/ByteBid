import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { TopNavBar } from '@/components/common/TopNavBar'
import { MobileBottomNav } from '@/components/common/MobileBottomNav'
import { ToastBar } from '@/components/common/ToastBar'
import { AuthModal } from '@/components/common/AuthModal'
import { WinModal } from '@/components/live/WinModal'
import { LiveRoomPage } from '@/pages/LiveRoomPage'
import { ConsolePage } from '@/pages/ConsolePage'
import { LabPage } from '@/pages/LabPage'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useSessionStore } from '@/stores/useSessionStore'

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
      <div className="min-h-screen flex flex-col">
        <TopNavBar />
        <ToastBar />
        <AuthModal />
        <WinModal />
        <div className="flex-1 pb-16 sm:pb-0">
          <Routes>
            <Route path="/" element={<Navigate to="/live" replace />} />
            <Route path="/live" element={<LiveRoomPage />} />
            <Route path="/console" element={<ConsolePage />} />
            <Route path="/lab" element={<LabPage />} />
            <Route path="*" element={<Navigate to="/live" replace />} />
          </Routes>
        </div>
        <MobileBottomNav />
      </div>
    </BrowserRouter>
  )
}

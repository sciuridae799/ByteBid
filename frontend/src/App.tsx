import { useEffect } from 'react'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { TopNavBar } from '@/components/common/TopNavBar'
import { ToastBar } from '@/components/common/ToastBar'
import { WinModal } from '@/components/live/WinModal'
import { LiveRoomPage } from '@/pages/LiveRoomPage'
import { ConsolePage } from '@/pages/ConsolePage'
import { useAuctionStore } from '@/stores/useAuctionStore'

export default function App() {
  const init = useAuctionStore((s) => s.init)
  const tickSettle = useAuctionStore((s) => s.tickSettle)

  useEffect(() => {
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
  }, [init, tickSettle])

  return (
    <BrowserRouter>
      <div className="min-h-screen flex flex-col">
        <TopNavBar />
        <ToastBar />
        <WinModal />
        <div className="flex-1">
          <Routes>
            <Route path="/" element={<Navigate to="/live" replace />} />
            <Route path="/live" element={<LiveRoomPage />} />
            <Route path="/console" element={<ConsolePage />} />
            <Route path="*" element={<Navigate to="/live" replace />} />
          </Routes>
        </div>
      </div>
    </BrowserRouter>
  )
}

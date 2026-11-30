import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'

const isOpsStandalone = import.meta.env.VITE_APP_MODE === 'ops'
const App = lazy(() => import('./App'))
const OpsPage = lazy(() => import('./pages/OpsPage').then((m) => ({ default: m.OpsPage })))

if (isOpsStandalone) {
  document.title = 'ByteBid · 运维观测台'
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F5F6F8] flex items-center justify-center text-xs text-slate-400">
          正在加载...
        </div>
      }
    >
      {isOpsStandalone ? <OpsPage /> : <App />}
    </Suspense>
  </StrictMode>,
)

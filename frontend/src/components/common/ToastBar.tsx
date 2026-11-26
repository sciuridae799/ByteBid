import { AlertCircle, CheckCircle2, Info, AlertTriangle } from 'lucide-react'
import { useAuctionStore } from '@/stores/useAuctionStore'

export function ToastBar() {
  const toast = useAuctionStore((s) => s.toast)
  if (!toast) return null

  const styles = {
    success: 'bg-emerald-600 text-white shadow-emerald-950/30',
    warning: 'bg-amber-500 text-zinc-950 shadow-amber-950/30',
    error: 'bg-rose-600 text-white shadow-rose-950/30',
    info: 'bg-zinc-900 text-white border border-white/10 shadow-black/40',
  }[toast.kind]

  const Icon = {
    success: CheckCircle2,
    warning: AlertTriangle,
    error: AlertCircle,
    info: Info,
  }[toast.kind]

  return (
    <div className="pointer-events-none fixed left-1/2 top-16 z-50 -translate-x-1/2 animate-slide-up">
      <div className={`flex items-center gap-2 rounded-full px-4 py-2 text-sm font-medium shadow-xl ${styles}`}>
        <Icon className="h-4 w-4 shrink-0" />
        <span>{toast.text}</span>
      </div>
    </div>
  )
}

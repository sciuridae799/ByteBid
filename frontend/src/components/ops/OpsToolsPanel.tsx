import { useState } from 'react'
import { AlertTriangle, CheckCircle2, Database, Lock, RotateCcw } from 'lucide-react'
import { opsApi } from '@/api/ops'
import { useAuctionStore } from '@/stores/useAuctionStore'

interface Props {
  env: 'prod' | 'boe'
}

export function OpsToolsPanel({ env }: Props) {
  const isBOE = env === 'boe'
  const resetDemo = useAuctionStore((s) => s.resetDemo)

  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [lastResetInfo, setLastResetInfo] = useState<{
    ok: boolean
    time: string
    elapsedMs: number
    message: string
  } | null>(null)

  const handleConfirmResetBoe = async () => {
    if (!isBOE || resetting) return
    setResetting(true)
    const t0 = performance.now()
    try {
      await resetDemo()
      await opsApi.clearLoadtestHistory()
      setLastResetInfo({
        ok: true,
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        elapsedMs: Math.round(performance.now() - t0),
        message: '已复原 BOE 初始数据并清空压测历史',
      })
      setResetConfirmOpen(false)
    } catch (err) {
      setLastResetInfo({
        ok: false,
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        elapsedMs: Math.round(performance.now() - t0),
        message: err instanceof Error ? err.message : '复原失败，请稍后重试',
      })
    } finally {
      setResetting(false)
    }
  }

  return (
    <div className="space-y-4">
      {!isBOE && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            当前观测环境为 <strong>CN (Prod)</strong>，所有 BOE 运维工具已自动锁定；切回顶部{' '}
            <strong>BOE (Test)</strong> 后可执行。
          </span>
        </div>
      )}

      {/* Clean extensible BOE ops tools grid */}
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                  <Database className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">复原 BOE 初始数据</h3>
                  <p className="text-[11px] text-slate-400">MySQL 种子数据 · Redis 热态</p>
                </div>
              </div>
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                BOE ONLY
              </span>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              清空 BOE 测试库并重建初始拍品、竞拍模板、在拍场次与默认测试账号，同步清空 BOE Redis 缓存与压测历史记录，并通过 WebSocket 广播全端刷新。
            </p>

            {lastResetInfo && (
              <div
                className={`mt-3 flex items-center gap-1.5 rounded-md border px-2.5 py-1.5 text-[11px] ${
                  lastResetInfo.ok
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                    : 'border-rose-200 bg-rose-50 text-rose-700'
                }`}
              >
                {lastResetInfo.ok ? (
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate">
                  {lastResetInfo.time} · {lastResetInfo.message} ({lastResetInfo.elapsedMs}ms)
                </span>
              </div>
            )}
          </div>

          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3">
            <span className="font-mono text-[11px] text-slate-400">POST /api/v1/demo/reset</span>
            <button
              type="button"
              disabled={!isBOE || resetting}
              onClick={() => setResetConfirmOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#1664FF] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
            >
              <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
              {resetting ? '正在复原...' : '复原初始数据'}
            </button>
          </div>
        </div>
      </div>

      {resetConfirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-2xl">
            <div className="flex items-start gap-3">
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                <AlertTriangle className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h4 className="text-sm font-bold text-slate-900">确认复原 BOE 初始数据？</h4>
                <p className="mt-1 text-xs leading-relaxed text-slate-500">
                  此操作会清空当前 <strong>BOE 测试库</strong> 中的测试拍品、出价、订单与 <strong>BOE 压测历史记录</strong>，并重置为初始演示数据（不影响 CN 生产环境）。
                </p>
              </div>
            </div>

            <div className="mt-5 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetConfirmOpen(false)}
                className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
              >
                取消
              </button>
              <button
                type="button"
                disabled={resetting}
                onClick={() => void handleConfirmResetBoe()}
                className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
                {resetting ? '复原中...' : '确认复原'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

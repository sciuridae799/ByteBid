import { useCallback, useEffect, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Flame,
  Lock,
  Play,
  RotateCcw,
  Square,
  Terminal,
} from 'lucide-react'
import { opsApi, type LoadtestRunRecord, type LoadtestStatusResp } from '@/api/ops'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { formatDateTime } from '@/utils/format'

interface ScenarioOption {
  key: string
  label: string
  hint: string
}

const LOADTEST_SCENARIOS: ScenarioOption[] = [
  { key: 'read_snapshot', label: '高并发读快照', hint: 'GET /api/v1/auctions · 验证 Nginx + Hertz + Redis 读极限' },
  { key: 'hot_bid', label: '单品热点抢拍', hint: 'POST /bids · 验证 Redis Lua 原子竞价与异步落库延迟' },
  { key: 'mixed_live', label: '直播间混合流量', hint: 'WS 长连 + 刷榜 + 实时竞价 · 验证 Hub 扇出与 GC 水位' },
  { key: 'ramp_bid', label: '阶梯摸底爬坡', hint: 'ramping-vus 自动爬坡 · 探测 4C8G 节点拐点 QPS' },
]

const LOADTEST_PRESETS = [
  { label: '轻压', vus: 20, durationSec: 15 },
  { label: '中压', vus: 50, durationSec: 30 },
  { label: '摸底', vus: 100, durationSec: 45 },
]

interface Props {
  env: 'prod' | 'boe'
  onJumpOverview: () => void
}

export function OpsToolsPanel({ env, onJumpOverview }: Props) {
  const isBOE = env === 'boe'
  const resetDemo = useAuctionStore((s) => s.resetDemo)

  // Reset BOE DB state
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [lastResetInfo, setLastResetInfo] = useState<{
    ok: boolean
    time: string
    elapsedMs: number
    message: string
  } | null>(null)

  // k6 Loadtest state
  const [scenario, setScenario] = useState<string>(LOADTEST_SCENARIOS[1].key)
  const [vus, setVus] = useState<number>(30)
  const [durationSec, setDurationSec] = useState<number>(15)
  const [tag, setTag] = useState<string>('')
  const [ltStatus, setLtStatus] = useState<LoadtestStatusResp | null>(null)
  const [ltBusy, setLtBusy] = useState(false)
  const [ltError, setLtError] = useState<string | null>(null)
  const [logsExpanded, setLogsExpanded] = useState(false)

  const refreshLoadtest = useCallback(async () => {
    try {
      const data = await opsApi.getLoadtestStatus()
      setLtStatus(data)
    } catch {
      // keep silent during background polling
    }
  }, [])

  useEffect(() => {
    void refreshLoadtest()
  }, [refreshLoadtest])

  const isRunning = ltStatus?.current?.status === 'running'

  useEffect(() => {
    if (!isRunning) return
    const timer = window.setInterval(() => {
      void refreshLoadtest()
    }, 1500)
    return () => window.clearInterval(timer)
  }, [isRunning, refreshLoadtest])

  const handleConfirmResetBoe = async () => {
    if (!isBOE || resetting) return
    setResetting(true)
    const t0 = performance.now()
    try {
      await resetDemo()
      setLastResetInfo({
        ok: true,
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        elapsedMs: Math.round(performance.now() - t0),
        message: '已重建 BOE 初始数据并刷新 Redis 热状态',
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

  const handleStartLoadtest = async () => {
    if (!isBOE || ltBusy || isRunning) return
    setLtBusy(true)
    setLtError(null)
    try {
      await opsApi.runLoadtest({
        env: 'boe',
        scenario,
        vus: Math.max(1, Math.min(200, Math.round(vus || 20))),
        durationSec: Math.max(5, Math.min(60, Math.round(durationSec || 15))),
        tag: tag.trim() || undefined,
      })
      setLogsExpanded(true)
      await refreshLoadtest()
    } catch (err) {
      setLtError(err instanceof Error ? err.message : '启动压测失败')
    } finally {
      setLtBusy(false)
    }
  }

  const handleStopLoadtest = async () => {
    setLtBusy(true)
    setLtError(null)
    try {
      await opsApi.stopLoadtest()
      await refreshLoadtest()
    } catch (err) {
      setLtError(err instanceof Error ? err.message : '停止压测失败')
    } finally {
      setLtBusy(false)
    }
  }

  const activeScenarioMeta = LOADTEST_SCENARIOS.find((s) => s.key === scenario) ?? LOADTEST_SCENARIOS[0]
  const boeHistory: LoadtestRunRecord[] = (ltStatus?.history ?? []).filter((r) => r.env === 'boe').slice(0, 6)
  const latestDone = boeHistory[0] ?? null

  return (
    <div className="space-y-4">
      {!isBOE && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            当前观测环境为 <strong>CN (Prod)</strong>，所有 BOE 写操作与压测工具已自动锁定；切回顶部{' '}
            <strong>BOE (Test)</strong> 环境后可执行。
          </span>
        </div>
      )}

      {/* Extensible BOE Tools Grid */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
        {/* Card 1: Reset BOE initial seed data */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4">
          <div>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-50 text-amber-600">
                  <Database className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">复原 BOE 初始数据</h3>
                  <p className="text-[11px] text-slate-400">MySQL 初始种子 · Redis 热态</p>
                </div>
              </div>
              <span className="rounded bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                BOE ONLY
              </span>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              清空 BOE 测试库并恢复初始演示拍品、竞拍模板、在拍场次与默认测试账号，同步清空 BOE Redis 竞拍缓存并通过 WebSocket 通知全端刷新（无需重启服务）。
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

        {/* Card 2: BOE Scenario Load Testing (k6 on Node 2 -> BOE :8000) */}
        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-4 lg:col-span-2">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-[#1664FF]">
                  <Flame className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">BOE 场景压测（2 号机 k6 独立发压）</h3>
                  <p className="text-[11px] text-slate-400">
                    发压源：2 号观测压测机 → 靶机：BOE (:8000) · 指标实时入 Prometheus
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {isRunning && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700">
                    <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-500" />
                    压测运行中
                  </span>
                )}
                <button
                  type="button"
                  onClick={onJumpOverview}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                >
                  <Activity className="h-3 w-3 text-[#1664FF]" />
                  去概览看曲线
                </button>
              </div>
            </div>

            {/* Scenario selector */}
            <div className="mt-3.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {LOADTEST_SCENARIOS.map((s) => {
                const active = scenario === s.key
                return (
                  <button
                    key={s.key}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setScenario(s.key)}
                    className={`rounded-lg border px-2.5 py-2 text-left text-xs transition-colors cursor-pointer disabled:opacity-60 ${
                      active
                        ? 'border-[#1664FF] bg-blue-50/70 font-semibold text-[#1664FF]'
                        : 'border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300'
                    }`}
                  >
                    <div className="truncate">{s.label}</div>
                    <div className="mt-0.5 truncate font-mono text-[10px] opacity-65">{s.key}</div>
                  </button>
                )
              })}
            </div>
            <p className="mt-2 text-[11px] text-slate-400">{activeScenarioMeta.hint}</p>

            {/* Flexible parameters: presets + free numeric inputs */}
            <div className="mt-3 flex flex-wrap items-center gap-2.5">
              <div className="flex items-center gap-1">
                {LOADTEST_PRESETS.map((pr) => (
                  <button
                    key={pr.label}
                    type="button"
                    disabled={isRunning}
                    onClick={() => {
                      setVus(pr.vus)
                      setDurationSec(pr.durationSec)
                    }}
                    className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                      vus === pr.vus && durationSec === pr.durationSec
                        ? 'border-[#1664FF] bg-blue-50 text-[#1664FF]'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    {pr.label} {pr.vus}VU/{pr.durationSec}s
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5 text-xs">
                <span className="text-slate-400">VUs</span>
                <input
                  type="number"
                  min={1}
                  max={200}
                  disabled={isRunning}
                  value={vus}
                  onChange={(e) => setVus(Number(e.target.value))}
                  className="h-7 w-16 rounded-md border border-slate-200 bg-white px-2 text-xs tabular-nums text-slate-800 focus:border-[#1664FF] focus:outline-none"
                />
                <span className="text-slate-400">时长(s)</span>
                <input
                  type="number"
                  min={5}
                  max={60}
                  disabled={isRunning}
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value))}
                  className="h-7 w-16 rounded-md border border-slate-200 bg-white px-2 text-xs tabular-nums text-slate-800 focus:border-[#1664FF] focus:outline-none"
                />
                <input
                  type="text"
                  maxLength={32}
                  disabled={isRunning}
                  value={tag}
                  onChange={(e) => setTag(e.target.value)}
                  placeholder="可选备注标签..."
                  className="h-7 w-32 rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 placeholder:text-slate-400 focus:border-[#1664FF] focus:outline-none"
                />
              </div>
            </div>

            {ltError && (
              <div className="mt-2.5 flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-700">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{ltError}</span>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
            <button
              type="button"
              onClick={() => setLogsExpanded((v) => !v)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <Terminal className="h-3.5 w-3.5" />
              k6 实时输出 ({ltStatus?.logs?.length ?? 0} 行)
              {logsExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            </button>

            <div className="flex items-center gap-2">
              {isRunning ? (
                <button
                  type="button"
                  disabled={ltBusy}
                  onClick={() => void handleStopLoadtest()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
                >
                  <Square className="h-3.5 w-3.5 fill-current" />
                  紧急停止
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!isBOE || ltBusy}
                  onClick={() => void handleStartLoadtest()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1664FF] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                >
                  <Play className="h-3.5 w-3.5 fill-current" />
                  {ltBusy ? '启动中...' : '开始 BOE 压测'}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Collapsible k6 live log terminal */}
      {logsExpanded && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2 text-xs font-semibold text-slate-700">
            <span>k6 实时日志（2 号机 `bytebid-loadgen`）</span>
            <span className="font-mono text-[11px] font-normal text-slate-400">
              {ltStatus?.current ? `${ltStatus.current.scenario} · ${ltStatus.current.status}` : 'idle'}
            </span>
          </div>
          <pre className="max-h-56 overflow-y-auto bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-slate-200">
            {(ltStatus?.logs ?? []).length > 0 ? ltStatus!.logs.join('\n') : '暂无压测日志，点击上方「开始 BOE 压测」启动。'}
          </pre>
        </div>
      )}

      {/* Latest Run KPI Summary + Recent BOE History */}
      {(latestDone?.summary || boeHistory.length > 0) && (
        <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
              <span>近期 BOE 压测报告（{boeHistory.length}）</span>
              {latestDone?.summary && (
                <span className="rounded bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-medium text-[#1664FF]">
                  最新 {latestDone.scenario} · {latestDone.summary.rps.toFixed(1)} req/s · P99{' '}
                  {latestDone.summary.p99Ms.toFixed(1)}ms
                </span>
              )}
            </div>
            <span className="text-[11px] text-slate-400">压测后可直接点左侧「复原 BOE 初始数据」一键清场</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/70 text-[11px] text-slate-500">
                  <th className="px-4 py-2 font-medium">时间</th>
                  <th className="px-3 py-2 font-medium">场景</th>
                  <th className="px-3 py-2 font-medium">规格</th>
                  <th className="px-3 py-2 font-medium">状态</th>
                  <th className="px-3 py-2 text-right font-medium">RPS</th>
                  <th className="px-3 py-2 text-right font-medium">P95</th>
                  <th className="px-3 py-2 text-right font-medium">P99</th>
                  <th className="px-3 py-2 text-right font-medium">总请求</th>
                  <th className="px-4 py-2 text-right font-medium">Checks 通过</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {boeHistory.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/60">
                    <td className="px-4 py-2 text-slate-500 whitespace-nowrap">{formatDateTime(r.startedAt)}</td>
                    <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                      {r.label || r.scenario}
                      {r.tag && <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{r.tag}</span>}
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                      {r.vus}VU · {r.durationSec}s
                    </td>
                    <td className="px-3 py-2 whitespace-nowrap">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                          r.status === 'completed'
                            ? 'bg-emerald-50 text-emerald-700'
                            : r.status === 'stopped'
                              ? 'bg-amber-50 text-amber-700'
                              : 'bg-rose-50 text-rose-700'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-[#1664FF]">
                      {r.summary ? r.summary.rps.toFixed(1) : '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700">
                      {r.summary ? `${r.summary.p95Ms.toFixed(1)}ms` : '—'}
                    </td>
                    <td className="px-3 py-2 text-right font-semibold text-slate-900">
                      {r.summary ? `${r.summary.p99Ms.toFixed(1)}ms` : '—'}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-600">
                      {r.summary ? r.summary.totalReqs.toLocaleString() : '—'}
                    </td>
                    <td className="px-4 py-2 text-right text-emerald-600">
                      {r.summary ? `${(r.summary.checksPassRate <= 1 ? r.summary.checksPassRate * 100 : r.summary.checksPassRate).toFixed(1)}%` : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Confirm Reset BOE Modal */}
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
                  此操作会清空当前 <strong>BOE 测试库</strong> 中的所有测试拍品、出价与订单记录，并重置为初始演示数据（不影响 CN 生产环境）。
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

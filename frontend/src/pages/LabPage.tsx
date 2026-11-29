import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Bot,
  CheckCircle2,
  Cpu,
  Database,
  ExternalLink,
  Flame,
  Gauge,
  GitCompare,
  Layers,
  Play,
  Radio,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  Square,
  Terminal,
  Wifi,
  Zap,
} from 'lucide-react'
import {
  labApi,
  type LabMetricsResp,
  type LabRunRecord,
  type LabScenario,
  type AccountStats,
  type LabStatusResp,
} from '@/api/lab'
import type { BotStatus } from '@/types/auction'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { formatDateTime, formatYuan } from '@/utils/format'

const GRAFANA_BASE = 'http://43.139.223.137:3000'

const SCENARIOS: {
  key: LabScenario
  title: string
  subtitle: string
  badge: string
  accent: string
}[] = [
  {
    key: 'read_snapshot',
    title: '万人围观 · 高并发读',
    subtitle: '高频请求 /api/v1/auctions，检验网关吞吐、响应压缩与读链路稳定性',
    badge: 'GET Read',
    accent: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  },
  {
    key: 'hot_bid',
    title: '热点单品 · 并发抢拍',
    subtitle: '压测前自动在 MySQL 批量创建与 VU 等量的独立真实买家并签发 JWT，测完自动清理',
    badge: 'Redis Lua',
    accent: 'border-rose-500/40 bg-rose-500/10 text-rose-300',
  },
  {
    key: 'mixed_live',
    title: '混合全链路压测',
    subtitle: '60% 围观读 + 20% 独立真实账号抢拍 + 20% WebSocket 长连接，测完自动清理临时账号',
    badge: 'HTTP + WS',
    accent: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  },
]

const VU_PRESETS = [10, 30, 50, 100, 200]
const DURATION_PRESETS = [15, 30, 60]

export function LabPage() {
  const isBOE = import.meta.env.VITE_APP_ENV === 'boe'
  const { auctions, products, refresh, simulateReconnect, showToast } = useAuctionStore()

  const [scenario, setScenario] = useState<LabScenario>('read_snapshot')
  const [vus, setVus] = useState(30)
  const [durationSec, setDurationSec] = useState(15)
  const [tag, setTag] = useState('')

  const [status, setStatus] = useState<LabStatusResp | null>(null)
  const [metricsResp, setMetricsResp] = useState<LabMetricsResp | null>(null)
  const [accountStats, setAccountStats] = useState<AccountStats | null>(null)
  const [accountBusy, setAccountBusy] = useState(false)
  const [botStatus, setBotStatus] = useState<BotStatus>({
    running: false,
    intervalMs: 1200,
    maxBids: 25,
    placedCount: 0,
  })
  const [botIntervalMs, setBotIntervalMs] = useState(1200)
  const [submitting, setSubmitting] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [compareIds, setCompareIds] = useState<string[]>([])
  const termRef = useRef<HTMLDivElement | null>(null)

  const liveAuction = useMemo(
    () => auctions.find((a) => a.status === 'LIVE') ?? null,
    [auctions],
  )
  const liveProduct = useMemo(
    () => products.find((p) => p.id === liveAuction?.productId) ?? null,
    [products, liveAuction],
  )

  const pullAll = async () => {
    try {
      const [st, m, bot, accStats] = await Promise.all([
        labApi.getStatus(),
        labApi.getMetrics(),
        labApi.getBotStatus(),
        labApi.getAccountStats(),
      ])
      setStatus(st)
      setMetricsResp(m)
      setBotStatus(bot)
      setAccountStats(accStats)
    } catch {
      // Keep previous telemetry if transient network hiccup
    }
  }

  useEffect(() => {
    void pullAll()
    const timer = window.setInterval(() => {
      void pullAll()
    }, 2000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (termRef.current) {
      termRef.current.scrollTop = termRef.current.scrollHeight
    }
  }, [status?.logs?.length])

  const handleStartLoad = async () => {
    setSubmitting(true)
    try {
      await labApi.startRun({ scenario, vus, durationSec, tag: tag.trim() })
      showToast('success', `已触发独立压测机 (43.139.223.137) 执行 ${vus} VU / ${durationSec}s 压测`)
      await pullAll()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '启动压测失败')
    } finally {
      setSubmitting(false)
    }
  }

  const handleStopLoad = async () => {
    try {
      await labApi.stopRun()
      showToast('info', '已发送压测中止信号')
      await pullAll()
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '停止压测失败')
    }
  }

  const handleStartBot = async (interval = botIntervalMs, maxBids = 25) => {
    try {
      const st = await labApi.startBot(interval, maxBids)
      setBotStatus(st)
      showToast('success', maxBids === 1 ? '已触发单次模拟买家出价' : '已启动多买家并发陪拍 Bot')
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '启动 Bot 失败（请确认存在进行中场次）')
    }
  }

  const handleStopBot = async () => {
    try {
      const st = await labApi.stopBot()
      setBotStatus(st)
      showToast('info', '已停止陪拍 Bot')
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '停止 Bot 失败')
    }
  }

  const handleSeedAccounts = async (count: number) => {
    setAccountBusy(true)
    try {
      const res = await labApi.seedLoadAccounts(count)
      await pullAll()
      showToast('success', `已在 MySQL 批量生成 ${res.count} 个独立压测买家账号`)
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '生成压测账号失败')
    } finally {
      setAccountBusy(false)
    }
  }

  const handleCleanupAccounts = async () => {
    setAccountBusy(true)
    try {
      const res = await labApi.cleanupLoadAccounts()
      await refresh()
      await pullAll()
      showToast(
        'info',
        `已清理压测账号 ${res.deletedUsers} 个、出价 ${res.deletedBids} 条、订单 ${res.deletedOrders} 笔`,
      )
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '清理压测账号失败')
    } finally {
      setAccountBusy(false)
    }
  }

  const handleResetDemo = async () => {
    setResetting(true)
    try {
      await labApi.resetDemo()
      await refresh()
      await pullAll()
      showToast('success', '已恢复初始拍品、场次与订单数据')
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : '重置失败')
    } finally {
      setResetting(false)
    }
  }

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 2) return [prev[1], id]
      return [...prev, id]
    })
  }

  const history = status?.history ?? []
  const comparedRuns: [LabRunRecord, LabRunRecord] | null = useMemo(() => {
    if (compareIds.length !== 2) return null
    const a = history.find((h) => h.id === compareIds[0])
    const b = history.find((h) => h.id === compareIds[1])
    if (!a?.summary || !b?.summary) return null
    return a.startedAt <= b.startedAt ? [a, b] : [b, a]
  }, [compareIds, history])

  const m = metricsResp?.metrics
  const isRunning = Boolean(status?.running)
  const runProgress =
    isRunning && status?.current
      ? Math.min(100, Math.round(((status.elapsedSec || 0) / Math.max(1, status.current.durationSec)) * 100))
      : 0

  const renderDelta = (before: number, after: number, lowerIsBetter: boolean) => {
    if (before === 0) return <span className="text-slate-400">—</span>
    const pct = ((after - before) / before) * 100
    const improved = lowerIsBetter ? pct < 0 : pct > 0
    const sign = pct > 0 ? '+' : ''
    return (
      <span
        className={`rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums ${
          Math.abs(pct) < 1
            ? 'bg-slate-800 text-slate-300'
            : improved
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-rose-500/20 text-rose-300'
        }`}
      >
        {sign}
        {pct.toFixed(1)}%
      </span>
    )
  }

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-[#080c14] text-slate-100">
      <div className="mx-auto max-w-[1600px] px-4 sm:px-6 py-5 space-y-5">
        {/* Top Dual-Node Architecture Banner */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800 bg-gradient-to-r from-[#0e1525] via-[#10182b] to-[#0e1525] p-4 sm:p-5">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                双机隔离压测环境在线
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-900/80 px-2.5 py-0.5 text-[11px] text-slate-300 tabular-nums">
                采集健康：{m ? `${Math.round(m.targetsUp)} / ${Math.round(m.targetsTotal)} UP` : '加载中...'}
              </span>
            </div>
            <h1 className="text-lg sm:text-xl font-bold tracking-tight text-white">
              ByteBid 高并发压测与可观测测试台
            </h1>
            <p className="text-xs text-slate-400 flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>
                当前目标环境：{isBOE ? 'BOE 线下测试 (118.145.147.65:8000 · douyin_auction_boe)' : 'PROD 正式环境 (118.145.147.65:80 · douyin_auction)'}
              </span>
              <span className="text-emerald-400">⇄ WireGuard 加密内网 ⇄</span>
              <span>独立发压与观测面：43.139.223.137 (k6 + Prometheus + Loki + Grafana)</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`${GRAFANA_BASE}/d/bytebid-overview`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-500 transition-colors"
            >
              <Gauge className="h-3.5 w-3.5" />
              Grafana 业务压测大盘
              <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
            <a
              href={`${GRAFANA_BASE}/d/bytebid-infra`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-slate-500 transition-colors"
            >
              <Server className="h-3.5 w-3.5 text-sky-400" />
              双机中间件大盘
              <ExternalLink className="h-3 w-3 opacity-70" />
            </a>
          </div>
        </div>

        {/* Section 1: Real-time Prometheus System Telemetry (8 Cards) */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>业务节点 CPU / 内存</span>
              <Cpu className="h-3.5 w-3.5 text-sky-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-white">{m ? `${m.appCpuPct.toFixed(1)}%` : '—'}</span>
              <span className="text-xs text-slate-400">
                {m ? `${m.appMemUsedGB.toFixed(2)} / ${m.appMemTotalGB.toFixed(1)} GB` : ''}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>业务 API 实时 QPS</span>
              <Activity className="h-3.5 w-3.5 text-emerald-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-emerald-400">
                {m ? m.httpQps.toFixed(1) : '—'}
              </span>
              <span className="text-xs text-slate-400">
                5xx {m ? `${m.http5xxRate.toFixed(2)}%` : '0%'}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>服务端延迟 P95 / P99</span>
              <Gauge className="h-3.5 w-3.5 text-amber-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-white">
                {m ? `${m.httpP95Ms.toFixed(1)}ms` : '—'}
              </span>
              <span className="text-xs text-amber-300">
                P99 {m ? `${m.httpP99Ms.toFixed(1)}ms` : '—'}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Redis Lua 原子竞价 P99</span>
              <Zap className="h-3.5 w-3.5 text-rose-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-rose-300">
                {m ? `${m.luaP99Ms.toFixed(2)}ms` : '—'}
              </span>
              <span className="text-xs text-slate-400">
                {m ? `${m.bidRatePerSec.toFixed(1)} 次/s` : ''}
              </span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>WebSocket 在线连接</span>
              <Radio className="h-3.5 w-3.5 text-violet-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-white">{m ? Math.round(m.wsConnections) : '—'}</span>
              <span className="text-xs text-slate-400">活跃长连接</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Stream 落库积压</span>
              <Layers className="h-3.5 w-3.5 text-cyan-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-white">{m ? Math.round(m.streamPending) : '—'}</span>
              <span className="text-xs text-slate-400">Pending 消息</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>MySQL 8.4 QPS / 连接</span>
              <Database className="h-3.5 w-3.5 text-blue-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-white">{m ? m.mysqlQps.toFixed(1) : '—'}</span>
              <span className="text-xs text-slate-400">{m ? `${Math.round(m.mysqlConns)} 线程` : ''}</span>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-[#0d1320] p-3.5">
            <div className="flex items-center justify-between text-[11px] text-slate-400">
              <span>Redis 8 OPS / 内存</span>
              <Flame className="h-3.5 w-3.5 text-orange-400" />
            </div>
            <div className="mt-1.5 flex items-baseline gap-2 tabular-nums">
              <span className="text-xl font-extrabold text-white">{m ? m.redisOpsPerSec.toFixed(1) : '—'}</span>
              <span className="text-xs text-slate-400">{m ? `${m.redisMemMB.toFixed(1)} MB` : ''}</span>
            </div>
          </div>
        </div>

        {/* Section 2: Split LoadGen Control (Left 7) + Sandbox Toolkit (Right 5) */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left: k6 Isolated LoadGen Panel */}
          <div className="xl:col-span-7 rounded-2xl border border-slate-800 bg-[#0d1320] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Flame className="h-4 w-4 text-emerald-400" />
                  独立跨机 k6 压测控制台
                </h2>
                <p className="mt-0.5 text-xs text-slate-400">
                  从观测节点 (43.139.223.137) 向业务节点发起真隔离压测，指标直写 Prometheus
                </p>
              </div>
              {isRunning && status?.current && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/15 px-3 py-1 text-xs font-semibold text-amber-300 animate-pulse">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  压测中 {status.elapsedSec}s / {status.current.durationSec}s
                </span>
              )}
            </div>

            {/* Scenario Cards */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {SCENARIOS.map((sc) => {
                const active = scenario === sc.key
                return (
                  <button
                    key={sc.key}
                    type="button"
                    disabled={isRunning}
                    onClick={() => setScenario(sc.key)}
                    className={`rounded-xl border p-3 text-left transition-all disabled:opacity-60 ${
                      active
                        ? 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/50'
                        : 'border-slate-800 bg-slate-900/60 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-white">{sc.title}</span>
                      <span className={`rounded border px-1.5 py-0.5 text-[10px] font-semibold ${sc.accent}`}>
                        {sc.badge}
                      </span>
                    </div>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">{sc.subtitle}</p>
                  </button>
                )
              })}
            </div>

            {/* Parameters & Action Row */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3.5">
              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-400">并发虚拟用户 (VU)</div>
                <div className="flex flex-wrap gap-1.5">
                  {VU_PRESETS.map((v) => (
                    <button
                      key={v}
                      type="button"
                      disabled={isRunning}
                      onClick={() => setVus(v)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                        vus === v
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {v}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-400">持续时长</div>
                <div className="flex flex-wrap gap-1.5">
                  {DURATION_PRESETS.map((d) => (
                    <button
                      key={d}
                      type="button"
                      disabled={isRunning}
                      onClick={() => setDurationSec(d)}
                      className={`rounded-lg px-2.5 py-1 text-xs font-semibold tabular-nums transition-colors disabled:opacity-50 ${
                        durationSec === d
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                      }`}
                    >
                      {d}s
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="mb-1.5 text-[11px] font-semibold text-slate-400">本次压测标签（可选）</div>
                <input
                  value={tag}
                  disabled={isRunning}
                  onChange={(e) => setTag(e.target.value)}
                  placeholder="如：调优前基线 / 开Gzip后"
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white placeholder:text-slate-500 focus:border-emerald-500 focus:outline-none disabled:opacity-50"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-3">
              <div className="flex-1">
                {isRunning && (
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                      style={{ width: `${Math.max(8, runProgress)}%` }}
                    />
                  </div>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isRunning ? (
                  <button
                    type="button"
                    onClick={() => void handleStopLoad()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500"
                  >
                    <Square className="h-3.5 w-3.5" />
                    紧急停止压测
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleStartLoad()}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-2.5 text-xs font-bold text-white shadow-lg shadow-emerald-950/50 hover:brightness-110 disabled:opacity-50"
                  >
                    <Play className="h-3.5 w-3.5" />
                    {submitting ? '正在下发压测...' : `启动跨机 k6 压测 (${vus} VU / ${durationSec}s)`}
                  </button>
                )}
              </div>
            </div>

            {/* Live k6 Console Terminal */}
            <div className="overflow-hidden rounded-xl border border-slate-800 bg-black/80">
              <div className="flex items-center justify-between border-b border-slate-800/80 bg-slate-950 px-3 py-1.5 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5 font-mono">
                  <Terminal className="h-3.5 w-3.5 text-emerald-400" />
                  k6-runner@43.139.223.137 (realtime stdout)
                </span>
                <span className="tabular-nums">{status?.logs?.length ?? 0} lines</span>
              </div>
              <div
                ref={termRef}
                className="h-52 overflow-y-auto p-3 font-mono text-[11px] leading-relaxed text-emerald-300/90 space-y-0.5"
              >
                {!status?.logs || status.logs.length === 0 ? (
                  <div className="text-slate-500">
                    # 准备就绪。选择上方场景与并发参数，点击「启动跨机 k6 压测」即可查看实时发压输出。
                  </div>
                ) : (
                  status.logs.map((line, i) => (
                    <div key={i} className="whitespace-pre-wrap break-all">
                      {line}
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Right: Sandbox & Chaos/Drill Toolkit */}
          <div className="xl:col-span-5 space-y-4">
            {/* Live Auction State Overview */}
            <div className="rounded-2xl border border-slate-800 bg-[#0d1320] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <Radio className="h-4 w-4 text-rose-400" />
                  当前直播间热态
                </h2>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                    liveAuction
                      ? 'bg-rose-500/15 text-rose-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {liveAuction ? 'LIVE 竞拍中' : '空闲待开拍'}
                </span>
              </div>
              {liveAuction && liveProduct ? (
                <div className="rounded-xl border border-slate-800 bg-slate-950/70 p-3 text-xs space-y-1.5">
                  <div className="font-semibold text-white truncate">{liveProduct.title}</div>
                  <div className="flex items-center justify-between text-slate-400">
                    <span>
                      当前价：<strong className="text-rose-400 tabular-nums">{formatYuan(liveAuction.currentPrice)}</strong>
                    </span>
                    <span className="tabular-nums">
                      出价 {liveAuction.bidCount} 次 · 延时 {liveAuction.extendedCount} 次
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  当前无正在进行的场次。可前往商家中控台开拍，或直接启动「热点单品并发抢拍」由 k6 自动开拍。
                </p>
              )}
            </div>

            {/* Concurrent Bot Simulator (Migrated from Console) */}
            <div className="rounded-2xl border border-slate-800 bg-[#0d1320] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className={`h-4 w-4 text-indigo-400 ${botStatus.running ? 'animate-bounce' : ''}`} />
                  <h2 className="text-sm font-bold text-white">多买家并发陪拍器 (Bot)</h2>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    botStatus.running
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {botStatus.running ? `运行中 ${botStatus.placedCount}/${botStatus.maxBids}` : '未启动'}
                </span>
              </div>
              <p className="text-xs text-slate-400 leading-relaxed">
                调度 5 名测试买家走真实 Redis Lua 原子引擎交替加价，用于直观演示 WebSocket 广播、排行榜跳动与防狙击延时。
              </p>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg bg-slate-900 p-0.5 text-[11px] font-medium border border-slate-800">
                  {[
                    { label: '慢 2.2s', ms: 2200 },
                    { label: '中 1.2s', ms: 1200 },
                    { label: '快 0.6s', ms: 600 },
                  ].map((opt) => (
                    <button
                      key={opt.ms}
                      type="button"
                      disabled={botStatus.running}
                      onClick={() => setBotIntervalMs(opt.ms)}
                      className={`rounded-md px-2.5 py-1 transition-colors disabled:opacity-50 ${
                        botIntervalMs === opt.ms
                          ? 'bg-indigo-600 text-white'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!liveAuction || botStatus.running}
                    onClick={() => void handleStartBot(800, 1)}
                    className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500 disabled:opacity-40"
                  >
                    单次出价
                  </button>
                  {botStatus.running ? (
                    <button
                      type="button"
                      onClick={() => void handleStopBot()}
                      className="inline-flex items-center gap-1 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
                    >
                      <Square className="h-3 w-3" />
                      停止
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={!liveAuction}
                      onClick={() => void handleStartBot(botIntervalMs, 25)}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-40"
                    >
                      <Play className="h-3 w-3" />
                      启动陪拍
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Sandbox Utilities & Multi-window Launcher */}
            <div className="rounded-2xl border border-slate-800 bg-[#0d1320] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-white flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 text-sky-400" />
                  压测账号池与演练工具箱
                </h2>
                <span className="text-[11px] tabular-nums text-slate-400">
                  真实账号 <strong className="text-white">{accountStats?.realCount ?? '—'}</strong> · 压测临时{' '}
                  <strong className={accountStats && accountStats.loadtestCount > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                    {accountStats?.loadtestCount ?? 0}
                  </strong>
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <button
                  type="button"
                  disabled={accountBusy}
                  onClick={() => void handleSeedAccounts(vus)}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 py-2 font-semibold text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                >
                  批量生成 {vus} 个压测账号
                </button>
                <button
                  type="button"
                  disabled={accountBusy}
                  onClick={() => void handleCleanupAccounts()}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/10 py-2 font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  一键清理压测账号与数据
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <button
                  type="button"
                  disabled={resetting}
                  onClick={() => void handleResetDemo()}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 py-2.5 font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  {resetting ? '重置中...' : '一键重置初始数据'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    simulateReconnect()
                    showToast('info', '已触发 WebSocket 断线重连与状态恢复演练')
                  }}
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 py-2.5 font-semibold text-slate-200 hover:border-slate-500"
                >
                  <Wifi className="h-3.5 w-3.5 text-emerald-400" />
                  WS 断线重连演练
                </button>
                <a
                  href="/live"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 py-2.5 font-semibold text-slate-200 hover:border-rose-500/60 hover:text-rose-300"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  新开买家直播间
                </a>
                <a
                  href="/console"
                  target="_blank"
                  rel="noreferrer"
                  className="flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 py-2.5 font-semibold text-slate-200 hover:border-blue-500/60 hover:text-blue-300"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  新开商家中控台
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Section 3: Historical LoadTest Runs & A/B Comparison */}
        <div className="rounded-2xl border border-slate-800 bg-[#0d1320] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <GitCompare className="h-4 w-4 text-emerald-400" />
                压测历史记录与优化前后对比
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                勾选任意 2 次压测记录，即可自动计算 QPS、P95、P99 与错误率变化幅度
              </p>
            </div>
            {compareIds.length > 0 && (
              <button
                type="button"
                onClick={() => setCompareIds([])}
                className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-800"
              >
                清除对比选中 ({compareIds.length}/2)
              </button>
            )}
          </div>

          {comparedRuns && (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold text-emerald-300">
                  对比分析：基线「{comparedRuns[0].tag || comparedRuns[0].label}」 vs 优化后「
                  {comparedRuns[1].tag || comparedRuns[1].label}」
                </span>
                <span className="text-slate-400">
                  {comparedRuns[0].vus} VU → {comparedRuns[1].vus} VU
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-lg bg-slate-950/70 p-3 space-y-1">
                  <div className="text-slate-400">吞吐 QPS (越高越好)</div>
                  <div className="flex items-center justify-between">
                    <span className="tabular-nums font-bold text-white">
                      {comparedRuns[0].summary!.rps} → {comparedRuns[1].summary!.rps}
                    </span>
                    {renderDelta(comparedRuns[0].summary!.rps, comparedRuns[1].summary!.rps, false)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/70 p-3 space-y-1">
                  <div className="text-slate-400">P95 延迟 (越低越好)</div>
                  <div className="flex items-center justify-between">
                    <span className="tabular-nums font-bold text-white">
                      {comparedRuns[0].summary!.p95Ms}ms → {comparedRuns[1].summary!.p95Ms}ms
                    </span>
                    {renderDelta(comparedRuns[0].summary!.p95Ms, comparedRuns[1].summary!.p95Ms, true)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/70 p-3 space-y-1">
                  <div className="text-slate-400">P99 延迟 (越低越好)</div>
                  <div className="flex items-center justify-between">
                    <span className="tabular-nums font-bold text-white">
                      {comparedRuns[0].summary!.p99Ms}ms → {comparedRuns[1].summary!.p99Ms}ms
                    </span>
                    {renderDelta(comparedRuns[0].summary!.p99Ms, comparedRuns[1].summary!.p99Ms, true)}
                  </div>
                </div>
                <div className="rounded-lg bg-slate-950/70 p-3 space-y-1">
                  <div className="text-slate-400">下行流量 KB (越省越好)</div>
                  <div className="flex items-center justify-between">
                    <span className="tabular-nums font-bold text-white">
                      {comparedRuns[0].summary!.dataReceivedKB} → {comparedRuns[1].summary!.dataReceivedKB}
                    </span>
                    {renderDelta(
                      comparedRuns[0].summary!.dataReceivedKB,
                      comparedRuns[1].summary!.dataReceivedKB,
                      true,
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 bg-slate-950/80 text-slate-400">
                <tr>
                  <th className="px-3 py-2.5 font-medium">对比</th>
                  <th className="px-3 py-2.5 font-medium">场景 / 标签</th>
                  <th className="px-3 py-2.5 font-medium">规模</th>
                  <th className="px-3 py-2.5 font-medium">总请求 / QPS</th>
                  <th className="px-3 py-2.5 font-medium">P50 / P95 / P99</th>
                  <th className="px-3 py-2.5 font-medium">失败率</th>
                  <th className="px-3 py-2.5 font-medium">状态</th>
                  <th className="px-3 py-2.5 font-medium text-right">执行时间</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {history.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-slate-500">
                      暂无压测记录，点击上方「启动跨机 k6 压测」生成第一份压测报告
                    </td>
                  </tr>
                ) : (
                  history.map((run) => {
                    const checked = compareIds.includes(run.id)
                    return (
                      <tr
                        key={run.id}
                        className={checked ? 'bg-emerald-950/30' : 'hover:bg-slate-900/50'}
                      >
                        <td className="px-3 py-2.5">
                          <input
                            type="checkbox"
                            disabled={!run.summary}
                            checked={checked}
                            onChange={() => toggleCompare(run.id)}
                            className="h-3.5 w-3.5 accent-emerald-500 cursor-pointer"
                          />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold text-white">{run.label}</div>
                          {run.tag && (
                            <span className="mt-0.5 inline-block rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-emerald-300">
                              {run.tag}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-slate-300 whitespace-nowrap">
                          {run.vus} VU · {run.durationSec}s
                        </td>
                        <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                          {run.summary ? (
                            <>
                              <span className="font-bold text-emerald-400">{run.summary.rps} req/s</span>
                              <span className="ml-1.5 text-slate-400">({run.summary.totalReqs})</span>
                            </>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums text-slate-200 whitespace-nowrap">
                          {run.summary
                            ? `${run.summary.p50Ms} / ${run.summary.p95Ms} / ${run.summary.p99Ms} ms`
                            : '—'}
                        </td>
                        <td className="px-3 py-2.5 tabular-nums whitespace-nowrap">
                          {run.summary ? (
                            <span
                              className={
                                run.summary.failedRate > 1 ? 'text-rose-400 font-bold' : 'text-emerald-400'
                              }
                            >
                              {run.summary.failedRate}%
                            </span>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          {run.status === 'completed' ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" />
                              完成
                            </span>
                          ) : (
                            <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-semibold text-amber-300">
                              {run.status}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-400 whitespace-nowrap">
                          {formatDateTime(run.startedAt)}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}

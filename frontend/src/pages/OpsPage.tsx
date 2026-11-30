import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  Database,
  Lock,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  ExternalLink,
  FileText,
  Filter,
  Gauge,
  HelpCircle,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  Search,
  Server,
  SlidersHorizontal,
} from 'lucide-react'
import {
  opsApi,
  type OpsConfigResp,
  type OpsEndpointsResp,
  type OpsLogsResp,
  type OpsNodesResp,
  type OpsOverviewResp,
  type OpsRuntimeResp,
  type OpsStorageResp,
} from '@/api/ops'
import { ArgosChartCard } from '@/components/ops/ArgosChartCard'
import { AiInspectBar } from '@/components/ops/AiInspectBar'
import { formatDateTime } from '@/utils/format'
import { useOpsThemeStore } from '@/stores/useOpsThemeStore'
import { useAuctionStore } from '@/stores/useAuctionStore'

type OpsTab = 'overview' | 'endpoints' | 'storage' | 'runtime' | 'nodes' | 'config' | 'logs' | 'tools'

const SUB_TABS: { key: OpsTab; label: string }[] = [
  { key: 'overview', label: '概览' },
  { key: 'endpoints', label: '接口' },
  { key: 'storage', label: '存储' },
  { key: 'runtime', label: 'Runtime' },
  { key: 'nodes', label: '节点' },
  { key: 'config', label: '配置' },
  { key: 'logs', label: '日志' },
  { key: 'tools', label: '工具' },
]

const RANGE_OPTIONS = [
  { value: '15m', label: 'Last 15 min' },
  { value: '1h', label: 'Last 1 hour' },
  { value: '6h', label: 'Last 6 hours' },
  { value: '24h', label: 'Last 24 hours' },
]

const STEP_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: '15s', label: '15s' },
  { value: '60s', label: '1m' },
  { value: '300s', label: '5m' },
]

const COMPARE_OPTIONS = [
  { value: 'none', label: 'None' },
  { value: '1h', label: '环比 1h 前' },
  { value: '1d', label: '同比昨日' },
]

function formatUptime(sec: number): string {
  if (sec <= 0) return '—'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}d ${h}h ${m}m`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

export function OpsPage() {
  const isDark = useOpsThemeStore((s) => s.theme === 'dark')
  const defaultEnv: 'prod' | 'boe' = 'boe'

  const [tab, setTab] = useState<OpsTab>('overview')
  const [env, setEnv] = useState<'prod' | 'boe'>(defaultEnv)
  const [range, setRange] = useState('1h')
  const [step, setStep] = useState('auto')
  const [methodFilter, setMethodFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [compare, setCompare] = useState<'none' | '1h' | '1d'>('none')
  const [latencyMode, setLatencyMode] = useState<'p50' | 'p95' | 'p99'>('p99')
  const [cpuMode, setCpuMode] = useState<'avg' | 'max' | 'process'>('avg')

  const [goldenOpen, setGoldenOpen] = useState(true)
  const [sliModalOpen, setSliModalOpen] = useState(false)
  const [eventsModalOpen, setEventsModalOpen] = useState(false)

  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const [overview, setOverview] = useState<OpsOverviewResp | null>(null)
  const [endpoints, setEndpoints] = useState<OpsEndpointsResp | null>(null)
  const [storage, setStorage] = useState<OpsStorageResp | null>(null)
  const [runtime, setRuntime] = useState<OpsRuntimeResp | null>(null)
  const [nodesData, setNodesData] = useState<OpsNodesResp | null>(null)
  const [configData, setConfigData] = useState<OpsConfigResp | null>(null)
  const [logsData, setLogsData] = useState<OpsLogsResp | null>(null)

  const [endpointSearch, setEndpointSearch] = useState('')
  const [logJob, setLogJob] = useState('all')
  const [logLevel, setLogLevel] = useState('all')
  const [logQuery, setLogQuery] = useState('')
  const resetDemo = useAuctionStore((s) => s.resetDemo)
  const [resetConfirmOpen, setResetConfirmOpen] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [lastResetInfo, setLastResetInfo] = useState<{
    ok: boolean
    time: string
    elapsedMs: number
    message: string
  } | null>(null)

  const fetchActiveTab = useCallback(async () => {
    if (tab === 'tools') return
    setLoading(true)
    setError(null)
    try {
      if (tab === 'overview') {
        const res = await opsApi.getOverview({
          env,
          range,
          step,
          method: methodFilter || undefined,
          status: statusFilter || undefined,
          latency: latencyMode,
          cpuMode,
          compare,
        })
        setOverview(res)
      } else if (tab === 'endpoints') {
        setEndpoints(await opsApi.getEndpoints(env, range))
      } else if (tab === 'storage') {
        setStorage(await opsApi.getStorage(env, range, step))
      } else if (tab === 'runtime') {
        setRuntime(await opsApi.getRuntime(env, range, step))
      } else if (tab === 'nodes') {
        setNodesData(await opsApi.getNodes(range, step))
      } else if (tab === 'config') {
        setConfigData(await opsApi.getConfig(env))
      } else if (tab === 'logs') {
        setLogsData(await opsApi.getLogs({ env, range, job: logJob, level: logLevel, q: logQuery }))
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : '加载观测数据失败')
    } finally {
      setLoading(false)
    }
  }, [tab, env, range, step, methodFilter, statusFilter, latencyMode, cpuMode, compare, logJob, logLevel, logQuery])

  useEffect(() => {
    void fetchActiveTab()
  }, [fetchActiveTab])

  useEffect(() => {
    const timer = window.setInterval(() => {
      void fetchActiveTab()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [fetchActiveTab])

  const activeFilterCount = (methodFilter ? 1 : 0) + (statusFilter ? 1 : 0) + (compare !== 'none' ? 1 : 0)

  const handleResetFilters = () => {
    setMethodFilter('')
    setStatusFilter('')
    setStep('auto')
    setCompare('none')
  }

  const handleConfirmResetBoe = async () => {
    if (env !== 'boe' || resetting) return
    setResetting(true)
    const t0 = performance.now()
    try {
      await resetDemo()
      const elapsedMs = Math.round(performance.now() - t0)
      setLastResetInfo({
        ok: true,
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        elapsedMs,
        message: '已重建 BOE 初始数据并刷新 Redis 热状态',
      })
      setResetConfirmOpen(false)
    } catch (err) {
      const elapsedMs = Math.round(performance.now() - t0)
      setLastResetInfo({
        ok: false,
        time: new Date().toLocaleTimeString('zh-CN', { hour12: false }),
        elapsedMs,
        message: err instanceof Error ? err.message : '复原失败，请稍后重试',
      })
    } finally {
      setResetting(false)
    }
  }

  const cycleRange = (dir: -1 | 1) => {
    const idx = RANGE_OPTIONS.findIndex((r) => r.value === range)
    const next = Math.min(RANGE_OPTIONS.length - 1, Math.max(0, idx + dir))
    setRange(RANGE_OPTIONS[next].value)
  }

  const filteredEndpoints = useMemo(() => {
    const list = endpoints?.items ?? []
    const q = endpointSearch.trim().toLowerCase()
    if (!q) return list
    return list.filter(
      (r) => r.path.toLowerCase().includes(q) || r.method.toLowerCase().includes(q),
    )
  }, [endpoints, endpointSearch])

  return (
    <div className={`min-h-[calc(100vh-3.5rem)] transition-colors ${isDark ? 'ops-dark bg-[#060911] text-slate-100' : 'bg-[#F5F6F8] text-slate-900'}`}>
      {/* Argos-style Top Context & Sub-Tab Strip */}
      <div className="sticky top-14 z-30 border-b border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.02)]">
        <div className="mx-auto flex max-w-[1600px] flex-wrap items-center justify-between gap-2 px-3 sm:px-6">
          {/* Left: Service Identity + Clean Sub-Tabs */}
          <div className="flex items-center gap-4 overflow-x-auto no-scrollbar">
            <div className="hidden lg:flex items-center gap-2 py-2.5 pr-4 border-r border-slate-200/80 shrink-0">
              <span className="text-[13.5px] font-bold text-slate-900 tracking-tight">观测诊断</span>
              <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-600">
                bytebid.api
              </span>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-bold leading-none ${
                  env === 'prod'
                    ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
                    : 'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-200'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${env === 'prod' ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                {env === 'prod' ? 'Online' : 'BOE'}
              </span>
            </div>

            <nav className="flex items-center gap-1.5">
              {SUB_TABS.map((item) => {
                const active = tab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`relative whitespace-nowrap px-2.5 sm:px-3 py-3 text-[12.5px] sm:text-[13px] transition-colors cursor-pointer ${
                      active
                        ? 'font-semibold text-[#1664FF]'
                        : 'font-medium text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {item.label}
                    {active && (
                      <span className="absolute inset-x-2.5 bottom-0 h-[2px] rounded-full bg-[#1664FF]" />
                    )}
                  </button>
                )
              })}
            </nav>
          </div>

          {/* Right: Unified 32px Arco-style Env Switcher + Time Window + Refresh */}
          <div className="flex items-center gap-2 py-1.5 shrink-0">
            <div className="relative inline-flex items-center">
              <span
                className={`pointer-events-none absolute left-2.5 h-2 w-2 rounded-full ${
                  env === 'prod' ? 'bg-emerald-500' : 'bg-amber-500'
                }`}
              />
              <select
                value={env}
                onChange={(e) => setEnv(e.target.value as 'prod' | 'boe')}
                className="h-8 leading-8 py-0 appearance-none rounded-md border border-slate-200/90 bg-slate-50/70 pl-6 pr-7 text-xs font-semibold text-slate-700 hover:border-slate-300 hover:bg-white focus:border-[#1664FF] focus:bg-white focus:ring-2 focus:ring-[#1664FF]/15 focus:outline-none cursor-pointer transition-all"
              >
                <option value="boe">BOE (Test)</option>
                <option value="prod">CN (Prod)</option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
            </div>

            <div className="inline-flex h-8 items-center rounded-md border border-slate-200/90 bg-white text-xs text-slate-700 shadow-[0_1px_1px_rgba(15,23,42,0.02)] overflow-hidden">
              <button
                type="button"
                onClick={() => cycleRange(1)}
                title="扩大时间窗"
                className="flex h-full w-7 items-center justify-center text-slate-400 hover:bg-slate-50 hover:text-slate-700 border-r border-slate-200/80 transition-colors cursor-pointer"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <div className="relative inline-flex h-full items-center">
                <Clock className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-slate-400" />
                <select
                  value={range}
                  onChange={(e) => setRange(e.target.value)}
                  className="h-full leading-8 py-0 appearance-none bg-transparent pl-7 pr-7 text-xs font-medium text-slate-700 hover:bg-slate-50/70 focus:outline-none cursor-pointer"
                >
                  {RANGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
              </div>
              <button
                type="button"
                onClick={() => cycleRange(-1)}
                title="缩小时间窗"
                className="flex h-full w-7 items-center justify-center text-slate-400 hover:bg-slate-50 hover:text-slate-700 border-l border-slate-200/80 transition-colors cursor-pointer"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void fetchActiveTab()}
              title="立即刷新"
              className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-slate-200/90 bg-white text-slate-500 hover:border-slate-300 hover:bg-slate-50 hover:text-[#1664FF] transition-colors cursor-pointer"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#1664FF]' : ''}`} />
            </button>
          </div>
        </div>
      </div>

      {/* Main Content Container */}
      <div className="mx-auto max-w-[1600px] px-3 sm:px-6 pt-4 pb-16 space-y-3.5">
        {error && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
            观测接口拉取异常：{error}
          </div>
        )}

        {/* ==================== TAB 1: OVERVIEW (1:1 Argos Layout) ==================== */}
        {tab === 'overview' && (
          <>
            {/* Refined Arco-style Filter Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative inline-flex items-center">
                  <select
                    value={methodFilter}
                    onChange={(e) => setMethodFilter(e.target.value)}
                    className={`h-8 leading-8 py-0 min-w-[176px] appearance-none rounded-md border border-slate-200/90 bg-white pl-3 pr-8 text-xs hover:border-slate-300 focus:border-[#1664FF] focus:ring-2 focus:ring-[#1664FF]/15 focus:outline-none cursor-pointer transition-all ${
                      methodFilter ? 'font-medium text-slate-800' : 'text-slate-400'
                    }`}
                  >
                    <option value="">接口 method 请选择</option>
                    {(overview?.meta.methods ?? []).map((m) => (
                      <option key={m} value={m} className="text-slate-800">
                        {m}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-400" />
                </div>

                <div className="relative inline-flex items-center">
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className={`h-8 leading-8 py-0 min-w-[136px] appearance-none rounded-md border border-slate-200/90 bg-white pl-3 pr-8 text-xs hover:border-slate-300 focus:border-[#1664FF] focus:ring-2 focus:ring-[#1664FF]/15 focus:outline-none cursor-pointer transition-all ${
                      statusFilter ? 'font-medium text-slate-800' : 'text-slate-400'
                    }`}
                  >
                    <option value="">状态码 请选择</option>
                    <option value="2xx" className="text-slate-800">2xx 成功</option>
                    <option value="4xx" className="text-slate-800">4xx 客户端错误</option>
                    <option value="5xx" className="text-slate-800">5xx 服务端错误</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 h-3.5 w-3.5 text-slate-400" />
                </div>

                <span
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs ${
                    activeFilterCount > 0
                      ? 'border-blue-200 bg-blue-50/70 text-[#1664FF] font-semibold'
                      : 'border-slate-200/90 bg-white text-slate-500'
                  }`}
                >
                  <Filter className="h-3.5 w-3.5 opacity-75" />
                  <span className="tabular-nums">{activeFilterCount}</span>
                </span>

                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200/90 bg-white px-3 text-xs font-medium text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 transition-colors cursor-pointer"
                >
                  <RotateCcw className="h-3 w-3 text-slate-400" />
                  重置
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <div className="inline-flex h-8 items-center rounded-md border border-slate-200/90 bg-white overflow-hidden">
                  <span className="inline-flex h-full items-center gap-1 border-r border-slate-200/80 bg-slate-50/80 px-2.5 text-[11px] font-medium text-slate-500">
                    降采样
                    <span title="按时间间隔对时序采样点进行降采样聚合" className="text-slate-400 cursor-help">
                      <HelpCircle className="h-3 w-3" />
                    </span>
                  </span>
                  <div className="relative inline-flex h-full items-center">
                    <select
                      value={step}
                      onChange={(e) => setStep(e.target.value)}
                      className="h-full leading-8 py-0 appearance-none bg-transparent pl-2.5 pr-7 text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
                    >
                      {STEP_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
                  </div>
                </div>

                <div className="inline-flex h-8 items-center rounded-md border border-slate-200/90 bg-white overflow-hidden">
                  <span className="inline-flex h-full items-center border-r border-slate-200/80 bg-slate-50/80 px-2.5 text-[11px] font-medium text-slate-500">
                    环比
                  </span>
                  <div className="relative inline-flex h-full items-center">
                    <select
                      value={compare}
                      onChange={(e) => setCompare(e.target.value as 'none' | '1h' | '1d')}
                      className="h-full leading-8 py-0 appearance-none bg-transparent pl-2.5 pr-7 text-xs font-medium text-slate-700 focus:outline-none cursor-pointer"
                    >
                      {COMPARE_OPTIONS.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
                  </div>
                </div>
              </div>
            </div>

            {/* AI Inspection Collapsible Bar + Bottom-Right Assistant Shell */}
            <AiInspectBar anomalies={overview?.anomalies ?? []} />

            {/* 3 Summary Cards: Alerts / SLIs / Events (Exact Argos Layout) */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {/* Card 1: Alerts */}
              <div className="rounded-lg border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                    <Bell className="h-4 w-4 text-slate-600" />
                    <span>报警</span>
                  </div>
                  <MoreVertical className="h-3.5 w-3.5 text-slate-400" />
                </div>
                <div className="mt-3">
                  {overview && overview.alerts.firingCount > 0 ? (
                    <div className="space-y-1.5">
                      <div className="flex items-baseline gap-2">
                        <span className="tabular-nums text-xl font-bold text-[#F53F3F]">
                          {overview.alerts.firingCount}
                        </span>
                        <span className="text-xs text-rose-600 font-medium">条告警触发中</span>
                      </div>
                      <div className="truncate text-[11px] text-slate-500">
                        {overview.alerts.items[0]?.name} · {overview.alerts.items[0]?.summary}
                      </div>
                    </div>
                  ) : (
                    <div className="text-xs text-slate-500 py-1">服务暂无报警</div>
                  )}
                </div>
              </div>

              {/* Card 2: SLIs */}
              <div
                onClick={() => setSliModalOpen((v) => !v)}
                className="rounded-lg border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-pointer hover:border-slate-300 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                    <Gauge className="h-4 w-4 text-slate-600" />
                    <span>SLIs</span>
                  </div>
                  <span className="text-[11px] text-[#1664FF] font-medium">
                    {sliModalOpen ? '收起明细' : '查看明细'}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-xs">
                  <span className="inline-flex items-baseline gap-1.5">
                    <strong className="tabular-nums text-xl font-bold text-[#F53F3F]">
                      {overview?.slis.budgetBreached ?? 0}
                    </strong>
                    <span className="text-slate-600">超出错误预算</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <strong className="tabular-nums text-xl font-bold text-amber-500">
                      {overview?.slis.alerting ?? 0}
                    </strong>
                    <span className="text-slate-600">触发报警</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <strong className="tabular-nums text-xl font-bold text-slate-800">
                      {overview?.slis.healthy ?? 0}
                    </strong>
                    <span className="text-slate-600">达标正常</span>
                  </span>
                </div>
              </div>

              {/* Card 3: Events (Apollo TCC + Restart + Alerts) */}
              <div
                onClick={() => setEventsModalOpen((v) => !v)}
                className="rounded-lg border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] cursor-pointer hover:border-slate-300 transition-colors"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5 text-[13px] font-semibold text-slate-800">
                    <FileText className="h-4 w-4 text-slate-600" />
                    <span>事件</span>
                  </div>
                  <span className="text-[11px] text-[#1664FF] font-medium">
                    {eventsModalOpen ? '收起时间线' : '变更记录'}
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1.5 text-xs">
                  <span className="inline-flex items-baseline gap-1.5">
                    <strong className="tabular-nums text-xl font-bold text-slate-900">
                      {overview?.events.apolloCount ?? 0}
                    </strong>
                    <span className="text-slate-600">Apollo(TCC)</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <strong className="tabular-nums text-xl font-bold text-slate-900">
                      {overview?.events.restartCount ?? 0}
                    </strong>
                    <span className="text-slate-600">进程重启</span>
                  </span>
                  <span className="inline-flex items-baseline gap-1.5">
                    <strong className="tabular-nums text-xl font-bold text-slate-900">
                      {overview?.events.alertCount ?? 0}
                    </strong>
                    <span className="text-slate-600">告警</span>
                  </span>
                </div>
              </div>
            </div>

            {/* Expandable SLI Details Panel */}
            {sliModalOpen && overview && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 rounded-lg border border-blue-100 bg-white p-3.5 text-xs">
                {overview.slis.items.map((item) => (
                  <div
                    key={item.name}
                    className="rounded-md border border-slate-100 bg-slate-50/70 p-3 space-y-1"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-800">{item.name}</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          item.status === 'ok'
                            ? 'bg-emerald-50 text-emerald-700'
                            : item.status === 'breach'
                              ? 'bg-rose-50 text-rose-600'
                              : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {item.status === 'ok' ? '达标' : item.status === 'breach' ? '超预算' : '告警'}
                      </span>
                    </div>
                    <div className="flex items-baseline justify-between">
                      <span className="tabular-nums text-base font-bold text-slate-900">{item.current}</span>
                      <span className="text-[11px] text-slate-400">SLO {item.target}</span>
                    </div>
                    <div className="text-[11px] text-slate-500">{item.detail}</div>
                  </div>
                ))}
              </div>
            )}

            {/* Expandable Events Timeline */}
            {eventsModalOpen && overview && (
              <div className="rounded-lg border border-blue-100 bg-white p-3.5 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-800">近期运维与配置变更事件</span>
                  <button
                    type="button"
                    onClick={() => setTab('config')}
                    className="text-[11px] font-medium text-[#1664FF] hover:underline"
                  >
                    前往配置变更详情 →
                  </button>
                </div>
                {overview.events.items.length === 0 ? (
                  <div className="py-3 text-center text-slate-400">暂无近期事件</div>
                ) : (
                  <div className="divide-y divide-slate-100">
                    {overview.events.items.slice(0, 8).map((ev) => (
                      <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="shrink-0 rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1664FF]">
                            {ev.tag}
                          </span>
                          <span className="font-semibold text-slate-800 truncate">{ev.title}</span>
                          <span className="text-slate-500 truncate">{ev.desc}</span>
                        </div>
                        <span className="shrink-0 tabular-nums text-[11px] text-slate-400">
                          {ev.operator} · {formatDateTime(ev.ts)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Golden Signals Section Header */}
            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setGoldenOpen((v) => !v)}
                className="inline-flex items-center gap-2 text-[13px] font-bold text-slate-800 hover:text-[#1664FF] cursor-pointer"
              >
                <span className="h-3.5 w-1 rounded-full bg-[#1664FF]" />
                <span>黄金指标</span>
                {goldenOpen ? (
                  <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
                )}
              </button>
              <span className="text-[11px] text-slate-400 tabular-nums">
                采集目标：{overview ? `${overview.meta.targetsUp} / ${overview.meta.targetsTotal} UP` : '—'} · 步长 {overview?.meta.stepSec ?? 30}s
              </span>
            </div>

            {goldenOpen && (
              <>
                {/* 2x2 Golden Signal Charts */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                  <ArgosChartCard
                    title="服务级别-可用性"
                    description="非 5xx 响应占比（红色虚线为 99.90% SLO 基准线）"
                    data={overview?.golden.availability}
                    loading={loading}
                    height={210}
                    onRefresh={() => void fetchActiveTab()}
                  />

                  <ArgosChartCard
                    title="服务 QPS"
                    description="Go Hertz 业务入口总请求吞吐量（已剔除观测与心跳自采样）"
                    data={overview?.golden.qps}
                    loading={loading}
                    height={210}
                    badgeDot={(overview?.anomalies.some((a) => a.category === '流量异常')) ?? false}
                    onRefresh={() => void fetchActiveTab()}
                  />

                  <ArgosChartCard
                    title="服务延迟"
                    description="基于 Prometheus Histogram 实时计算的接口尾延迟分位数"
                    data={overview?.golden.latency}
                    loading={loading}
                    height={210}
                    selectValue={latencyMode}
                    selectOptions={[
                      { value: 'p99', label: 'weighted_p99' },
                      { value: 'p95', label: 'weighted_p95' },
                      { value: 'p50', label: 'weighted_p50' },
                    ]}
                    onSelectChange={(v) => setLatencyMode(v as 'p50' | 'p95' | 'p99')}
                    onRefresh={() => void fetchActiveTab()}
                  />

                  <ArgosChartCard
                    title={
                      overview?.meta.breakdownMode === 'top_routes'
                        ? '核心接口 QPS 分布（当前无失败请求）'
                        : '调用异常失败 QPS'
                    }
                    description={
                      overview?.meta.breakdownMode === 'top_routes'
                        ? '当前时间窗无 4xx/5xx 失败请求，自动展示 Top 5 业务接口实时吞吐明细'
                        : '按接口与状态码拆分的 4xx / 5xx 失败请求速率'
                    }
                    data={overview?.golden.downstreamErrors}
                    loading={loading}
                    height={165}
                    showStatsTable
                    onRefresh={() => void fetchActiveTab()}
                  />
                </div>

                {/* Bottom Row: 4 Compact System & Runtime Charts (Exact match to screenshot 2 bottom row!) */}
                <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3.5">
                  <ArgosChartCard
                    title="错误日志数"
                    description="来自 Loki 实时聚合的后端与网关 Error / 5xx 日志计数"
                    data={overview?.system.errorLogs}
                    loading={loading}
                    height={145}
                    compact
                    onRefresh={() => void fetchActiveTab()}
                  />

                  <ArgosChartCard
                    title="CPU 使用率"
                    description="1 号业务机 (蓝线) 与 2 号观测机 (绿线) 双机实时 CPU 占用，可切单看 Go 进程"
                    data={overview?.system.cpu}
                    loading={loading}
                    height={145}
                    compact
                    selectValue={cpuMode}
                    selectOptions={[
                      { value: 'avg', label: 'avg' },
                      { value: 'max', label: 'max' },
                      { value: 'process', label: 'go_proc' },
                    ]}
                    onSelectChange={(v) => setCpuMode(v as 'avg' | 'max' | 'process')}
                    onRefresh={() => void fetchActiveTab()}
                  />

                  <ArgosChartCard
                    title="内存使用率"
                    description="1 号业务机 (蓝线) 与 2 号观测机 (绿线) 双机物理内存占用对比"
                    data={overview?.system.memory}
                    loading={loading}
                    height={145}
                    compact
                    onRefresh={() => void fetchActiveTab()}
                  />

                  <ArgosChartCard
                    title="Panic & 进程退出"
                    description="检测进程启动时间变化（重启/异常退出）与 5xx 突发"
                    data={overview?.system.panicRestart}
                    loading={loading}
                    height={145}
                    compact
                    onRefresh={() => void fetchActiveTab()}
                  />
                </div>
              </>
            )}
          </>
        )}

        {/* ==================== TAB 2: ENDPOINTS ==================== */}
        {tab === 'endpoints' && (
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">接口维度观测明细（{filteredEndpoints.length}）</h2>
                <p className="text-xs text-slate-500">点击任意接口行可自动带入筛选条件返回「概览」查看专属曲线</p>
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                <input
                  value={endpointSearch}
                  onChange={(e) => setEndpointSearch(e.target.value)}
                  placeholder="搜索接口路径或 Method..."
                  className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs focus:border-[#1664FF] focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                  <tr>
                    <th className="px-4 py-2.5 font-medium">Method</th>
                    <th className="px-3 py-2.5 font-medium">接口路径</th>
                    <th className="px-3 py-2.5 font-medium text-right">QPS</th>
                    <th className="px-3 py-2.5 font-medium text-right">可用性</th>
                    <th className="px-3 py-2.5 font-medium text-right">P50</th>
                    <th className="px-3 py-2.5 font-medium text-right">P95</th>
                    <th className="px-3 py-2.5 font-medium text-right">P99</th>
                    <th className="px-4 py-2.5 font-medium text-right">4xx / 5xx QPS</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredEndpoints.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 text-center text-slate-400">
                        {loading ? '正在拉取接口指标...' : '当前时间窗内暂无接口请求记录'}
                      </td>
                    </tr>
                  ) : (
                    filteredEndpoints.map((row) => (
                      <tr
                        key={`${row.method}-${row.path}`}
                        onClick={() => {
                          setMethodFilter(row.path)
                          setTab('overview')
                        }}
                        className="cursor-pointer hover:bg-blue-50/40 transition-colors"
                      >
                        <td className="px-4 py-2.5">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                              row.method === 'GET'
                                ? 'bg-blue-50 text-[#1664FF]'
                                : row.method === 'POST'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : row.method === 'PUT'
                                    ? 'bg-amber-50 text-amber-700'
                                    : 'bg-rose-50 text-rose-600'
                            }`}
                          >
                            {row.method}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 font-mono font-medium text-slate-800">{row.path}</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-900">
                          {row.qps.toFixed(3)}
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums">
                          <span className={row.availability < 99.9 ? 'font-bold text-rose-600' : 'text-emerald-600 font-medium'}>
                            {row.availability.toFixed(2)}%
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{row.p50Ms.toFixed(1)} ms</td>
                        <td className="px-3 py-2.5 text-right tabular-nums text-slate-600">{row.p95Ms.toFixed(1)} ms</td>
                        <td className="px-3 py-2.5 text-right tabular-nums font-semibold text-slate-800">{row.p99Ms.toFixed(1)} ms</td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-slate-500">
                          {row.err4xxQps.toFixed(3)} /{' '}
                          <span className={row.err5xxQps > 0 ? 'font-bold text-rose-600' : ''}>
                            {row.err5xxQps.toFixed(3)}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ==================== TAB 3: STORAGE (MySQL + Redis) ==================== */}
        {tab === 'storage' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'MySQL 实时 QPS', val: `${(storage?.summary.mysqlQps ?? 0).toFixed(1)} qps`, sub: `连接数 ${Math.round(storage?.summary.mysqlConns ?? 0)} · 慢查询 ${Math.round(storage?.summary.slowQueries ?? 0)}` },
                { label: 'Redis 命令吞吐', val: `${(storage?.summary.redisOps ?? 0).toFixed(1)} ops/s`, sub: `客户端连接 ${Math.round(storage?.summary.redisClients ?? 0)}` },
                { label: 'Redis 内存占用', val: `${(storage?.summary.redisMemMb ?? 0).toFixed(1)} MB`, sub: 'noeviction + AOF 持久化' },
                { label: 'Lua 竞价 P99 / Stream 积压', val: `${(storage?.summary.luaP99Ms ?? 0).toFixed(2)} ms`, sub: `待落库积压 ${Math.round(storage?.summary.streamPending ?? 0)} 条` },
              ].map((card) => (
                <div key={card.label} className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-xs text-slate-500">{card.label}</div>
                  <div className="mt-1 tabular-nums text-lg font-bold text-slate-900">{card.val}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{card.sub}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <ArgosChartCard title="MySQL 查询 QPS" data={storage?.charts.mysqlQps} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="MySQL 活跃连接数" data={storage?.charts.mysqlConns} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="Redis 命令吞吐 (ops/s)" data={storage?.charts.redisOps} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="Redis 内存使用 (MB)" data={storage?.charts.redisMem} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="竞价 Lua 原子脚本 P99 耗时" data={storage?.charts.luaP99} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="Redis Stream 竞价落库积压" data={storage?.charts.streamLag} loading={loading} onRefresh={() => void fetchActiveTab()} />
            </div>
          </div>
        )}

        {/* ==================== TAB 4: RUNTIME (Go + WS) ==================== */}
        {tab === 'runtime' && (
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {[
                { label: 'Go Goroutines', val: `${Math.round(runtime?.summary.goroutines ?? 0)}`, sub: `运行中进程 ${runtime?.job ?? '—'}` },
                { label: 'Heap / RSS 内存', val: `${(runtime?.summary.heapMb ?? 0).toFixed(1)} MB`, sub: `常驻 RSS ${(runtime?.summary.rssMb ?? 0).toFixed(1)} MB` },
                { label: 'WebSocket 活跃连接', val: `${Math.round(runtime?.summary.wsConns ?? 0)}`, sub: `打开 FD ${Math.round(runtime?.summary.openFds ?? 0)}` },
                { label: '进程连续运行时长', val: formatUptime(runtime?.summary.uptimeSec ?? 0), sub: `GC P75 停顿 ${(runtime?.summary.gcMs ?? 0).toFixed(2)} ms` },
              ].map((card) => (
                <div key={card.label} className="rounded-lg border border-slate-200 bg-white p-3.5">
                  <div className="text-xs text-slate-500">{card.label}</div>
                  <div className="mt-1 tabular-nums text-lg font-bold text-slate-900">{card.val}</div>
                  <div className="mt-0.5 text-[11px] text-slate-400">{card.sub}</div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <ArgosChartCard title="Goroutine 协程数" data={runtime?.charts.goroutines} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="Go Heap 堆内存 (MB)" data={runtime?.charts.heapMb} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="Go GC 停顿耗时 (P75)" data={runtime?.charts.gcMs} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="WebSocket 实时长连接数" data={runtime?.charts.wsConns} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="进程 RSS 内存 (MB)" data={runtime?.charts.rssMb} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="进程打开文件描述符 (FD)" data={runtime?.charts.openFds} loading={loading} onRefresh={() => void fetchActiveTab()} />
            </div>
          </div>
        )}

        {/* ==================== TAB 5: NODES (Dual-Server Host Telemetry) ==================== */}
        {tab === 'nodes' && (
          <div className="space-y-3.5">
            {/* Dual Server Overview Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {(nodesData?.nodes ?? []).map((n, idx) => (
                <div
                  key={n.instance}
                  className="rounded-lg border border-slate-200/90 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-9 w-9 items-center justify-center rounded-lg ${
                          idx === 0 ? 'bg-blue-50 text-[#1664FF]' : 'bg-emerald-50 text-emerald-600'
                        }`}
                      >
                        <Server className="h-4.5 w-4.5" />
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-slate-900">{n.name}</h3>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                              n.up
                                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
                                : 'bg-rose-50 text-rose-600 ring-1 ring-inset ring-rose-200'
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${n.up ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                            {n.up ? 'UP' : 'DOWN'}
                          </span>
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-500 font-mono">
                          {n.ip} · {n.spec} · 运行 {formatUptime(n.uptimeSec)}
                        </div>
                      </div>
                    </div>
                    <span className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                      Load {n.load1.toFixed(2)}
                    </span>
                  </div>

                  {/* CPU / Memory / Disk Bars */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3 pt-1 text-xs">
                    {[
                      { label: 'CPU 使用率', val: `${n.cpuPct.toFixed(1)}%`, pct: n.cpuPct, bar: idx === 0 ? 'bg-[#1664FF]' : 'bg-emerald-500' },
                      { label: '物理内存', val: `${n.memUsedGb.toFixed(1)} / ${n.memTotalGb.toFixed(1)}G`, pct: n.memPct, bar: n.memPct > 80 ? 'bg-rose-500' : 'bg-[#1664FF]' },
                      { label: '根磁盘 (/)', val: `${n.diskUsedPct.toFixed(1)}%`, pct: n.diskUsedPct, bar: n.diskUsedPct > 80 ? 'bg-amber-500' : 'bg-slate-600' },
                    ].map((m) => (
                      <div key={m.label} className="rounded-md bg-slate-50/80 border border-slate-100 p-2.5 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500">{m.label}</span>
                          <span className="tabular-nums font-bold text-slate-800">{m.val}</span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className={`h-full rounded-full transition-all ${m.bar}`}
                            style={{ width: `${Math.min(100, Math.max(2, m.pct))}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Running Components */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {n.components.map((comp) => (
                      <span
                        key={comp}
                        className="rounded border border-slate-200/80 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-600"
                      >
                        {comp}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>

            {/* 2x2 Dual-Node Comparison Time-Series Charts */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              <ArgosChartCard title="双机 CPU 使用率对比 (%)" data={nodesData?.charts.cpu} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="双机物理内存使用率对比 (%)" data={nodesData?.charts.memory} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="双机系统负载 (Load 1m)" data={nodesData?.charts.load1} loading={loading} onRefresh={() => void fetchActiveTab()} />
              <ArgosChartCard title="双机网卡流量 (入 / 出 KB/s)" data={nodesData?.charts.network} loading={loading} showStatsTable height={170} onRefresh={() => void fetchActiveTab()} />
            </div>

            {/* Prometheus Targets Health Table */}
            <div className="rounded-lg border border-slate-200/90 bg-white overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                <span className="font-semibold text-slate-800">
                  双机采集目标健康状态（{nodesData?.targets.filter((t) => t.health === 'up').length ?? 0} / {nodesData?.targets.length ?? 0} UP）
                </span>
                <span className="text-[11px] text-slate-400">数据源：Prometheus activeTargets</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50/60 text-slate-500">
                    <tr>
                      <th className="px-4 py-2 font-medium">Job</th>
                      <th className="px-3 py-2 font-medium">Instance</th>
                      <th className="px-3 py-2 font-medium">环境</th>
                      <th className="px-3 py-2 font-medium">状态</th>
                      <th className="px-4 py-2 font-medium text-right">抓取耗时</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(nodesData?.targets ?? []).map((t) => (
                      <tr key={`${t.job}-${t.instance}`} className="hover:bg-slate-50/70">
                        <td className="px-4 py-2 font-mono font-semibold text-slate-800">{t.job}</td>
                        <td className="px-3 py-2 font-mono text-slate-600">{t.instance}</td>
                        <td className="px-3 py-2 text-slate-500">{t.env || 'infra'}</td>
                        <td className="px-3 py-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase ${
                              t.health === 'up'
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-rose-50 text-rose-600'
                            }`}
                          >
                            <span className={`h-1.5 w-1.5 rounded-full ${t.health === 'up' ? 'bg-emerald-500' : 'bg-rose-500'}`} />
                            {t.health}
                          </span>
                        </td>
                        <td className="px-4 py-2 text-right tabular-nums text-slate-500">
                          {t.scrapeDurationMs.toFixed(1)} ms
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 5: CONFIG (Apollo / TCC) ==================== */}
        {tab === 'config' && (
          <div className="space-y-3.5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="h-4 w-4 text-[#1664FF]" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900">
                    Apollo 配置中心 · AppID: {configData?.appId ?? 'bytebid'}（集群：{env}）
                  </h2>
                  <p className="text-xs text-slate-500">所有敏感密钥字段均在后端自动脱敏后展示，修改请前往 Apollo Portal</p>
                </div>
              </div>
              {configData?.portalUrl && (
                <a
                  href={configData.portalUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#1664FF] px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700"
                >
                  打开 Apollo Portal
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {(configData?.namespaces ?? []).map((ns) => (
                <div key={ns.namespace} className="rounded-lg border border-slate-200 bg-white overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs">
                    <span className="font-mono font-bold text-slate-800">{ns.namespace}</span>
                    <span className="text-slate-500">{ns.itemCount} 个配置项</span>
                  </div>
                  {ns.items.length === 0 ? (
                    <div className="py-8 text-center text-xs text-slate-400">该命名空间暂未发布配置项</div>
                  ) : (
                    <div className="divide-y divide-slate-100 text-xs">
                      {ns.items.map((it) => (
                        <div key={it.key} className="flex items-center justify-between gap-3 px-4 py-2">
                          <span className="font-mono font-medium text-slate-700">{it.key}</span>
                          <span className="font-mono text-slate-500 truncate max-w-[60%]" title={it.value}>
                            {it.value || <em className="text-slate-300">(空)</em>}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
              <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-semibold text-slate-800">
                Apollo 发布变更历史（{configData?.releases.length ?? 0}）
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {(configData?.releases ?? []).length === 0 ? (
                  <div className="py-8 text-center text-slate-400">暂无配置发布历史</div>
                ) : (
                  (configData?.releases ?? []).map((rel) => (
                    <div key={rel.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5">
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex items-center gap-2">
                          <span className="rounded bg-blue-50 px-1.5 py-0.5 font-mono text-[10px] font-bold text-[#1664FF]">
                            {rel.namespace}
                          </span>
                          <span className="font-semibold text-slate-800">{rel.name}</span>
                        </div>
                        {rel.comment && <div className="text-[11px] text-slate-500">{rel.comment}</div>}
                      </div>
                      <div className="text-right text-[11px] text-slate-400 tabular-nums">
                        <div>{rel.operator} · {rel.cluster}</div>
                        <div>{formatDateTime(rel.ts)}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 6: LOGS (Loki) ==================== */}
        {tab === 'logs' && (
          <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3 text-xs">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative inline-flex items-center">
                  <select
                    value={logJob}
                    onChange={(e) => setLogJob(e.target.value)}
                    className="h-8 leading-8 py-0 appearance-none rounded-md border border-slate-200/90 bg-white pl-2.5 pr-7 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-[#1664FF] focus:outline-none cursor-pointer"
                  >
                    <option value="all">全部来源</option>
                    <option value="auction-backend">auction-backend</option>
                    <option value="nginx">nginx</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
                </div>
                <div className="relative inline-flex items-center">
                  <select
                    value={logLevel}
                    onChange={(e) => setLogLevel(e.target.value)}
                    className="h-8 leading-8 py-0 appearance-none rounded-md border border-slate-200/90 bg-white pl-2.5 pr-7 text-xs font-medium text-slate-700 hover:border-slate-300 focus:border-[#1664FF] focus:outline-none cursor-pointer"
                  >
                    <option value="all">全部级别</option>
                    <option value="error">仅 Error / 5xx</option>
                    <option value="warn">Warn 及以上</option>
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
                </div>
                <div className="relative w-60">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    value={logQuery}
                    onChange={(e) => setLogQuery(e.target.value)}
                    placeholder="过滤关键词..."
                    className="h-8 w-full rounded-md border border-slate-200 bg-slate-50 pl-8 pr-3 text-xs focus:border-[#1664FF] focus:bg-white focus:outline-none"
                  />
                </div>
              </div>
              <span className="font-mono text-[11px] text-slate-400 truncate max-w-md">
                {logsData?.query}
              </span>
            </div>

            <div className="max-h-[560px] overflow-y-auto divide-y divide-slate-100 font-mono text-[11px]">
              {(logsData?.items ?? []).length === 0 ? (
                <div className="py-12 text-center font-sans text-xs text-slate-400">
                  {loading ? '正在检索 Loki 日志...' : '当前条件下暂无匹配日志'}
                </div>
              ) : (
                (logsData?.items ?? []).map((entry, idx) => (
                  <div key={`${entry.ts}-${idx}`} className="flex items-start gap-2.5 px-4 py-2 hover:bg-slate-50">
                    <span className="shrink-0 tabular-nums text-slate-400">
                      {formatDateTime(entry.ts)}
                    </span>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                        entry.level === 'error'
                          ? 'bg-rose-50 text-rose-600'
                          : entry.level === 'warn'
                            ? 'bg-amber-50 text-amber-700'
                            : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {entry.level}
                    </span>
                    <span className="shrink-0 rounded bg-blue-50/70 px-1.5 py-0.5 text-[10px] text-[#1664FF]">
                      {entry.job}
                    </span>
                    <span className="min-w-0 break-all text-slate-700">{entry.line}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* ==================== 8. 工具（仅 BOE 写操作） ==================== */}
        {tab === 'tools' && (
          <div className="space-y-4">
            {env !== 'boe' && (
              <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
                <Lock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  当前观测环境为 <strong>CN (Prod)</strong>，所有 BOE 写操作工具已自动锁定；切回顶部{' '}
                  <strong>BOE (Test)</strong> 环境后可执行。
                </span>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2 lg:grid-cols-3">
              {/* Tool Card 1: Reset BOE initial seed data */}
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
                    disabled={env !== 'boe' || resetting}
                    onClick={() => setResetConfirmOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-md bg-[#1664FF] px-3 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
                  >
                    <RotateCcw className={`h-3.5 w-3.5 ${resetting ? 'animate-spin' : ''}`} />
                    {resetting ? '正在复原...' : '复原初始数据'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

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

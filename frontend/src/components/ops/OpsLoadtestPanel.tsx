import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  GitCompareArrows,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  ShieldX,
  SlidersHorizontal,
  Square,
  Terminal,
  X,
} from 'lucide-react'
import {
  opsApi,
  type LoadtestMetricsResp,
  type LoadtestRunRecord,
  type LoadtestStatusResp,
  type ReconcileReport,
} from '@/api/ops'
import { ArgosChartCard } from '@/components/ops/ArgosChartCard'
import { formatDateTime } from '@/utils/format'

const SCENARIOS = [
  { key: 'read_snapshot', label: '刷商品列表（纯读）', plain: '模拟大量观众不停刷新拍品列表' },
  { key: 'hot_bid', label: '多人抢同一件拍品（出价）', plain: '模拟多人同时争抢同一件在拍商品出价' },
  { key: 'mixed_live', label: '模拟真实直播间（综合）', plain: '模拟真实直播间（围观刷列表 + 实时推送 + 竞价出价）' },
]

const PROFILES = [
  { key: 'light', label: '50 QPS · 15秒', targetRps: 50, durationSec: 15 },
  { key: 'medium', label: '150 QPS · 30秒', targetRps: 150, durationSec: 30 },
  { key: 'breakpoint', label: '400 QPS · 45秒', targetRps: 400, durationSec: 45 },
]

function normalizePct(v: number): number {
  return v <= 1 ? v * 100 : v
}

function evalSLA(r: LoadtestRunRecord | null): { pass: boolean; reasons: string[] } | null {
  if (!r?.summary) return null
  if (typeof r.summary.slaPass === 'boolean') {
    return { pass: r.summary.slaPass, reasons: r.summary.slaReasons ?? [] }
  }
  const reasons: string[] = []
  if (r.summary.p99Ms > 150) reasons.push(`P99 ${r.summary.p99Ms.toFixed(1)}ms > 150ms`)
  const err5 = r.summary.server5xxRate ?? r.summary.failedRate
  if (err5 >= 1) reasons.push(`5xx ${err5.toFixed(2)}% ≥ 1%`)
  const chk = normalizePct(r.summary.checksPassRate)
  if (chk > 0 && chk < 99) reasons.push(`Checks ${chk.toFixed(1)}% < 99%`)
  if (r.reconcile && !r.reconcile.passed) reasons.push('数据一致性对账未通过')
  return { pass: reasons.length === 0 && r.summary.totalReqs > 0, reasons }
}

function pctDelta(base: number, curr: number): string {
  if (base <= 0) return '—'
  const d = ((curr - base) / base) * 100
  return `${d > 0 ? '+' : ''}${d.toFixed(1)}%`
}

interface Props {
  env: 'prod' | 'boe'
}

export function OpsLoadtestPanel({ env }: Props) {
  const isBOE = env === 'boe'

  // Open-loop arrival-rate task bar state
  const [scenario, setScenario] = useState<string>('hot_bid')
  const [mode, setMode] = useState<'constant' | 'ramp'>('ramp')
  const [profileKey, setProfileKey] = useState<string>('light')
  const [targetRps, setTargetRps] = useState<number>(50)
  const [durationSec, setDurationSec] = useState<number>(15)
  const [tag, setTag] = useState<string>('')
  const [customOpen, setCustomOpen] = useState(false)

  // Live execution, metrics & reconciliation state
  const [ltStatus, setLtStatus] = useState<LoadtestStatusResp | null>(null)
  const [metrics, setMetrics] = useState<LoadtestMetricsResp | null>(null)
  const [manualReconcile, setManualReconcile] = useState<ReconcileReport | null>(null)
  const [reconciling, setReconciling] = useState(false)
  const [reconcileErr, setReconcileErr] = useState<string | null>(null)
  const [chartRange, setChartRange] = useState<'5m' | '10m' | '15m' | '30m'>('10m')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [logsOpen, setLogsOpen] = useState(false)
  const [compareIds, setCompareIds] = useState<string[]>([])

  const refreshStatus = useCallback(async () => {
    try {
      setLtStatus(await opsApi.getLoadtestStatus())
    } catch {
      // silent during polling
    }
  }, [])

  const refreshMetrics = useCallback(async () => {
    try {
      setMetrics(await opsApi.getLoadtestMetrics(chartRange))
    } catch {
      // silent during polling
    }
  }, [chartRange])

  useEffect(() => {
    void refreshStatus()
    void refreshMetrics()
  }, [refreshStatus, refreshMetrics])

  const isRunning = ltStatus?.current?.status === 'running'

  useEffect(() => {
    if (!isRunning) return
    const tStatus = window.setInterval(() => void refreshStatus(), 1500)
    const tMetrics = window.setInterval(() => void refreshMetrics(), 3000)
    return () => {
      window.clearInterval(tStatus)
      window.clearInterval(tMetrics)
    }
  }, [isRunning, refreshStatus, refreshMetrics])

  useEffect(() => {
    if (!isRunning && ltStatus?.history?.length) {
      void refreshMetrics()
    }
  }, [isRunning, ltStatus?.history?.length, refreshMetrics])

  const handleSelectProfile = (key: string) => {
    setProfileKey(key)
    const p = PROFILES.find((item) => item.key === key)
    if (p) {
      setTargetRps(p.targetRps)
      setDurationSec(p.durationSec)
    }
  }

  const handleStart = async () => {
    if (!isBOE || busy || isRunning) return
    setBusy(true)
    setError(null)
    try {
      await opsApi.runLoadtest({
        env: 'boe',
        scenario,
        mode,
        targetRps: Math.max(5, Math.min(1500, Math.round(targetRps || 50))),
        durationSec: Math.max(5, Math.min(60, Math.round(durationSec || 15))),
        tag: tag.trim() || undefined,
      })
      setCustomOpen(false)
      await refreshStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : '启动压测失败')
    } finally {
      setBusy(false)
    }
  }

  const handleStop = async () => {
    setBusy(true)
    setError(null)
    try {
      await opsApi.stopLoadtest()
      await refreshStatus()
    } catch (err) {
      setError(err instanceof Error ? err.message : '停止压测失败')
    } finally {
      setBusy(false)
    }
  }

  const handleManualReconcile = async () => {
    if (!isBOE || reconciling) return
    setReconciling(true)
    setReconcileErr(null)
    try {
      setManualReconcile(await opsApi.reconcileBOE())
    } catch (err) {
      setReconcileErr(err instanceof Error ? err.message : '对账接口尚未部署到当前 BOE 后端')
    } finally {
      setReconciling(false)
    }
  }

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      if (prev.length >= 2) return [prev[1], id]
      return [...prev, id]
    })
  }

  const boeHistory = useMemo(
    () => (ltStatus?.history ?? []).filter((r) => r.env === 'boe').slice(0, 12),
    [ltStatus],
  )
  const latestRun = boeHistory[0] ?? null
  const latestSLA = evalSLA(latestRun)
  const activeReconcile =
    manualReconcile && (!latestRun?.reconcile || manualReconcile.checkedAt >= latestRun.reconcile.checkedAt)
      ? manualReconcile
      : latestRun?.reconcile ?? null

  const comparePair = useMemo(() => {
    if (compareIds.length !== 2) return null
    const a = boeHistory.find((r) => r.id === compareIds[0])
    const b = boeHistory.find((r) => r.id === compareIds[1])
    if (!a?.summary || !b?.summary) return null
    return a.startedAt <= b.startedAt ? { base: a, curr: b } : { base: b, curr: a }
  }, [compareIds, boeHistory])

  const liveQpsNow = metrics?.qpsSeries?.[0]?.current ?? 0
  const liveP99Now = metrics?.latencySeries?.[0]?.current ?? 0

  return (
    <div className="space-y-4">
      {!isBOE && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-800">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          <span>
            当前环境为 <strong>CN (Prod)</strong>，压测与对账已硬锁禁用；切回顶部{' '}
            <strong>BOE (Test)</strong> 环境后可执行。
          </span>
        </div>
      )}

      {/* ==================== 1. Single-Row Open-Loop Task Bar ==================== */}
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative inline-flex items-center">
              <select
                disabled={isRunning}
                value={scenario}
                onChange={(e) => setScenario(e.target.value)}
                className="h-8 leading-8 py-0 appearance-none rounded-md border border-slate-200 bg-white pl-2.5 pr-7 text-xs font-semibold text-slate-800 focus:border-[#1664FF] focus:outline-none cursor-pointer disabled:opacity-55"
              >
                {SCENARIOS.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
            </div>

            {/* Open-Loop Load Model */}
            <div className="inline-flex h-8 items-center rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs">
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setMode('constant')}
                className={`h-full rounded px-2.5 font-medium transition-colors cursor-pointer disabled:opacity-55 ${
                  mode === 'constant'
                    ? 'bg-white text-[#1664FF] shadow-xs font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                固定流量
              </button>
              <button
                type="button"
                disabled={isRunning}
                onClick={() => setMode('ramp')}
                className={`h-full rounded px-2.5 font-medium transition-colors cursor-pointer disabled:opacity-55 ${
                  mode === 'ramp'
                    ? 'bg-white text-[#1664FF] shadow-xs font-semibold'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                逐步加压
              </button>
            </div>

            {/* Target QPS Profile */}
            <div className="relative inline-flex items-center">
              <select
                disabled={isRunning}
                value={profileKey}
                onChange={(e) => handleSelectProfile(e.target.value)}
                className="h-8 leading-8 py-0 appearance-none rounded-md border border-slate-200 bg-white pl-2.5 pr-7 text-xs font-medium text-slate-700 focus:border-[#1664FF] focus:outline-none cursor-pointer disabled:opacity-55"
              >
                {PROFILES.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.label}
                  </option>
                ))}
                <option value="custom">
                  自定义 · {targetRps} QPS · {durationSec}秒
                </option>
              </select>
              <ChevronDown className="pointer-events-none absolute right-2 h-3.5 w-3.5 text-slate-400" />
            </div>

            <button
              type="button"
              disabled={isRunning}
              onClick={() => setCustomOpen((o) => !o)}
              className={`inline-flex h-8 items-center gap-1 rounded-md border px-2.5 text-xs font-medium transition-colors cursor-pointer disabled:opacity-55 ${
                customOpen
                  ? 'border-[#1664FF] bg-blue-50 text-[#1664FF]'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" />
              调参
            </button>
          </div>

          <div className="flex items-center gap-2.5">
            {isRunning && (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-semibold text-emerald-700">
                <span className="h-1.5 w-1.5 animate-ping rounded-full bg-emerald-500" />
                施压中 · 目标 {ltStatus?.current?.targetRps || ltStatus?.current?.vus} QPS ·{' '}
                {ltStatus?.current?.mode === 'ramp' ? '逐步加压' : '固定'}
              </span>
            )}

            {isRunning ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStop()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-rose-600 px-3.5 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50 cursor-pointer"
              >
                <Square className="h-3 w-3 fill-current" />
                停止压测
              </button>
            ) : (
              <button
                type="button"
                disabled={!isBOE || busy}
                onClick={() => void handleStart()}
                className="inline-flex h-8 items-center gap-1.5 rounded-md bg-[#1664FF] px-3.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-45 cursor-pointer"
              >
                <Play className="h-3 w-3 fill-current" />
                {busy ? '启动中...' : '开始压测'}
              </button>
            )}
          </div>
        </div>

        <p className="mt-2 text-xs text-slate-400">
          本次计划：{SCENARIOS.find((s) => s.key === scenario)?.plain}，
          {mode === 'ramp'
            ? `${durationSec} 秒内从 ${Math.max(5, Math.floor(targetRps * 0.15))} → ${targetRps} 请求/秒逐步加压`
            : `以每秒 ${targetRps} 个请求的固定速度持续 ${durationSec} 秒`}
          ；报错过多自动停止，结束后自动核对数据无丢单、无超卖。
        </p>

        {customOpen && !isRunning && (
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-3 text-xs">
            <label className="inline-flex items-center gap-1.5 text-slate-500">
              <span>目标 QPS (5~1500)</span>
              <input
                type="number"
                min={5}
                max={1500}
                value={targetRps}
                onChange={(e) => {
                  setTargetRps(Number(e.target.value))
                  setProfileKey('custom')
                }}
                className="h-7 w-20 rounded border border-slate-200 bg-white px-2 tabular-nums text-slate-800 focus:border-[#1664FF] focus:outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-500">
              <span>时长 秒 (5~60)</span>
              <input
                type="number"
                min={5}
                max={60}
                value={durationSec}
                onChange={(e) => {
                  setDurationSec(Number(e.target.value))
                  setProfileKey('custom')
                }}
                className="h-7 w-16 rounded border border-slate-200 bg-white px-2 tabular-nums text-slate-800 focus:border-[#1664FF] focus:outline-none"
              />
            </label>
            <label className="inline-flex items-center gap-1.5 text-slate-500">
              <span>基线标签</span>
              <input
                type="text"
                maxLength={32}
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder="如：优化前 / 池参数调优后"
                className="h-7 w-48 rounded border border-slate-200 bg-white px-2 text-slate-800 placeholder:text-slate-400 focus:border-[#1664FF] focus:outline-none"
              />
            </label>
          </div>
        )}

        {error && (
          <div className="mt-2.5 flex items-center gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>{error}</span>
          </div>
        )}
      </div>

      {/* ==================== 2. Live KPIs + Dual Charts ==================== */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] text-slate-400">{isRunning ? 'BOE 实时吞吐' : '最近实测 RPS'}</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-xl font-bold text-[#1664FF]">
              {isRunning ? liveQpsNow.toFixed(1) : latestRun?.summary ? latestRun.summary.rps.toFixed(1) : '—'}
            </span>
            <span className="text-[11px] text-slate-400">
              {latestRun?.targetRps && !isRunning ? `/ 目标 ${latestRun.targetRps} QPS` : 'req/s'}
            </span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] text-slate-400">{isRunning ? 'BOE 实时 P99' : '最近实测 P99 延迟'}</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="tabular-nums text-xl font-bold text-slate-900">
              {isRunning ? liveP99Now.toFixed(1) : latestRun?.summary ? latestRun.summary.p99Ms.toFixed(1) : '—'}
            </span>
            <span className="text-[11px] text-slate-400">ms</span>
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] text-slate-400">服务端错误率（5xx）</div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span
              className={`tabular-nums text-xl font-bold ${
                (latestRun?.summary?.server5xxRate ?? 0) >= 1 ? 'text-[#F53F3F]' : 'text-emerald-600'
              }`}
            >
              {latestRun?.summary ? `${(latestRun.summary.server5xxRate ?? 0).toFixed(2)}%` : '—'}
            </span>
            {latestRun?.summary && (
              <span
                className={`text-[11px] ${
                  (latestRun.summary.droppedIterations ?? 0) > 0 ? 'text-amber-500' : 'text-slate-400'
                }`}
              >
                {(latestRun.summary.droppedIterations ?? 0) > 0
                  ? `饱和丢弃 ${latestRun.summary.droppedIterations}`
                  : '无请求丢弃'}
              </span>
            )}
          </div>
        </div>

        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
          <div className="text-[11px] text-slate-400">压测达标结论</div>
          <div className="mt-1 flex items-center gap-1.5">
            {isRunning ? (
              <span className="text-sm font-semibold text-[#1664FF]">压测评估中...</span>
            ) : latestSLA ? (
              latestSLA.pass ? (
                <span className="inline-flex items-center gap-1 text-base font-bold text-emerald-600">
                  <ShieldCheck className="h-4 w-4" />
                  PASS · 达标
                </span>
              ) : (
                <span
                  className="inline-flex items-center gap-1 text-base font-bold text-[#F53F3F]"
                  title={latestSLA.reasons.join('；')}
                >
                  <ShieldX className="h-4 w-4 shrink-0" />
                  <span className="truncate">FAIL · {latestSLA.reasons[0] || '未达标'}</span>
                </span>
              )
            ) : (
              <span className="text-sm text-slate-400">暂无报告</span>
            )}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
        <ArgosChartCard
          title="BOE 实时吞吐趋势（QPS / 5xx）"
          description="Prometheus 30s 滚动窗口，施压中每 3 秒自动刷新"
          data={metrics ? { unit: 'req/s', series: metrics.qpsSeries } : null}
          height={205}
          compact
          selectValue={chartRange}
          selectOptions={[
            { value: '5m', label: '近 5m' },
            { value: '10m', label: '近 10m' },
            { value: '15m', label: '近 15m' },
            { value: '30m', label: '近 30m' },
          ]}
          onSelectChange={(v) => setChartRange(v as '5m' | '10m' | '15m' | '30m')}
          onRefresh={() => void refreshMetrics()}
        />
        <ArgosChartCard
          title="BOE 响应延迟分位（P50 / P95 / P99）"
          description="开环逐步加压加压下观察延迟拐点与尾延迟走势"
          data={metrics ? { unit: 'ms', series: metrics.latencySeries } : null}
          height={205}
          compact
          onRefresh={() => void refreshMetrics()}
        />
      </div>

      {/* ==================== 3. Post-Loadtest Consistency Reconciliation Board ==================== */}
      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <span>压测后数据一致性核对</span>
            {activeReconcile && (
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                  activeReconcile.passed
                    ? 'bg-emerald-50 text-emerald-700'
                    : 'bg-rose-50 text-rose-700'
                }`}
              >
                {activeReconcile.passed ? '4/4 全通过' : '存在不一致'}
              </span>
            )}
            {activeReconcile && (
              <span className="font-normal text-[11px] text-slate-400">
                核验于 {formatDateTime(activeReconcile.checkedAt)} · 耗时 {activeReconcile.durationMs}ms
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={!isBOE || reconciling || isRunning}
            onClick={() => void handleManualReconcile()}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 disabled:opacity-45 cursor-pointer"
          >
            <RefreshCw className={`h-3 w-3 ${reconciling ? 'animate-spin' : ''}`} />
            {reconciling ? '核对中...' : '立即核对'}
          </button>
        </div>

        {reconcileErr && (
          <div className="border-b border-slate-100 bg-amber-50 px-4 py-2 text-[11px] text-amber-800">
            {reconcileErr}
          </div>
        )}

        {activeReconcile ? (
          <div className="grid grid-cols-1 gap-3 p-3.5 sm:grid-cols-2 lg:grid-cols-4">
            {activeReconcile.checks.map((ck) => (
              <div
                key={ck.key}
                className={`rounded-md border p-2.5 text-xs ${
                  ck.passed
                    ? 'border-emerald-200/70 bg-emerald-50/40'
                    : 'border-rose-200 bg-rose-50/60'
                }`}
              >
                <div className="flex items-center justify-between gap-1.5 font-semibold">
                  <span className="text-slate-800">{ck.name}</span>
                  {ck.passed ? (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                  )}
                </div>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{ck.detail}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="px-4 py-4 text-xs text-slate-400">
            每次压测结束自动执行 4 项对账（Stream 积压归零 / Redis↔MySQL 终态一致 / 价格严格单调与幂等 / 订单唯一零超卖），也可随时点右上角「立即核对」。
          </div>
        )}
      </div>

      {/* ==================== 4. Baseline Diff + History Table ==================== */}
      {comparePair && (
        <div className="rounded-lg border border-blue-200 bg-blue-50/60 px-4 py-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 font-semibold text-slate-800">
              <GitCompareArrows className="h-4 w-4 text-[#1664FF]" />
              <span>
                基线对比：{formatDateTime(comparePair.base.startedAt)}
                {comparePair.base.tag ? ` (${comparePair.base.tag})` : ''} →{' '}
                {formatDateTime(comparePair.curr.startedAt)}
                {comparePair.curr.tag ? ` (${comparePair.curr.tag})` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setCompareIds([])}
              className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
              清除对比
            </button>
          </div>
          <div className="mt-2.5 grid grid-cols-2 gap-3 sm:grid-cols-4 tabular-nums">
            <div>
              <div className="text-[11px] text-slate-500">实测 RPS</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {comparePair.base.summary!.rps.toFixed(1)} → {comparePair.curr.summary!.rps.toFixed(1)}{' '}
                <span
                  className={
                    comparePair.curr.summary!.rps >= comparePair.base.summary!.rps
                      ? 'text-emerald-600'
                      : 'text-rose-600'
                  }
                >
                  ({pctDelta(comparePair.base.summary!.rps, comparePair.curr.summary!.rps)})
                </span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">P95 延迟</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {comparePair.base.summary!.p95Ms.toFixed(1)}ms → {comparePair.curr.summary!.p95Ms.toFixed(1)}ms{' '}
                <span
                  className={
                    comparePair.curr.summary!.p95Ms <= comparePair.base.summary!.p95Ms
                      ? 'text-emerald-600'
                      : 'text-rose-600'
                  }
                >
                  ({pctDelta(comparePair.base.summary!.p95Ms, comparePair.curr.summary!.p95Ms)})
                </span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">P99 延迟</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {comparePair.base.summary!.p99Ms.toFixed(1)}ms → {comparePair.curr.summary!.p99Ms.toFixed(1)}ms{' '}
                <span
                  className={
                    comparePair.curr.summary!.p99Ms <= comparePair.base.summary!.p99Ms
                      ? 'text-emerald-600'
                      : 'text-rose-600'
                  }
                >
                  ({pctDelta(comparePair.base.summary!.p99Ms, comparePair.curr.summary!.p99Ms)})
                </span>
              </div>
            </div>
            <div>
              <div className="text-[11px] text-slate-500">总请求数</div>
              <div className="mt-0.5 font-semibold text-slate-900">
                {comparePair.base.summary!.totalReqs.toLocaleString()} →{' '}
                {comparePair.curr.summary!.totalReqs.toLocaleString()}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="rounded-lg border border-slate-200 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <span>历史压测报告（{boeHistory.length}）</span>
            <span className="font-normal text-[11px] text-slate-400">勾选任意 2 条可做基线对比</span>
          </div>
          <button
            type="button"
            onClick={() => setLogsOpen((o) => !o)}
            className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
          >
            <Terminal className="h-3 w-3" />
            k6 原始日志 ({ltStatus?.logs?.length ?? 0})
            {logsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
          </button>
        </div>

        {logsOpen && (
          <pre className="max-h-52 overflow-y-auto border-b border-slate-100 bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-slate-200">
            {(ltStatus?.logs ?? []).length > 0 ? ltStatus!.logs.join('\n') : '暂无本次压测控制台输出。'}
          </pre>
        )}

        {boeHistory.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-400">
            暂无 BOE 压测记录，在上方选择场景与目标 QPS 后点击「开始压测」。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50 text-[11px] text-slate-500">
                  <th className="w-9 px-3 py-2 text-center font-medium">对比</th>
                  <th className="px-3 py-2 font-medium">时间</th>
                  <th className="px-3 py-2 font-medium">场景 / 标签</th>
                  <th className="px-3 py-2 font-medium">压测规格</th>
                  <th className="px-3 py-2 font-medium">结论 / 核对</th>
                  <th className="px-3 py-2 text-right font-medium">实测 RPS</th>
                  <th className="px-3 py-2 text-right font-medium">P95</th>
                  <th className="px-3 py-2 text-right font-medium">P99</th>
                  <th className="px-3 py-2 text-right font-medium">5xx</th>
                  <th className="px-4 py-2 text-right font-medium">Checks</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {boeHistory.map((r) => {
                  const sla = evalSLA(r)
                  const checked = compareIds.includes(r.id)
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="px-3 py-2 text-center">
                        <input
                          type="checkbox"
                          disabled={!r.summary}
                          checked={checked}
                          onChange={() => toggleCompare(r.id)}
                          className="h-3.5 w-3.5 accent-[#1664FF] cursor-pointer"
                        />
                      </td>
                      <td className="px-3 py-2 text-slate-500 whitespace-nowrap">
                        {formatDateTime(r.startedAt)}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800 whitespace-nowrap">
                        {SCENARIOS.find((s) => s.key === r.scenario)?.label || r.label || r.scenario}
                        {r.tag && (
                          <span className="ml-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-normal text-slate-500">
                            {r.tag}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2 font-mono text-[11px] text-slate-500 whitespace-nowrap">
                        <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 font-sans text-[10px] text-slate-600">
                          {r.mode === 'ramp' ? '逐步加压' : '固定'}
                        </span>
                        {r.targetRps ? `${r.targetRps} QPS` : `${r.vus} VU`} · {r.durationSec}s
                      </td>
                      <td className="px-3 py-2 whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          {sla ? (
                            sla.pass ? (
                              <span className="inline-flex items-center gap-0.5 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                                <CheckCircle2 className="h-3 w-3" />
                                PASS
                              </span>
                            ) : (
                              <span
                                title={sla.reasons.join('；')}
                                className="inline-flex items-center gap-0.5 rounded bg-rose-50 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700"
                              >
                                <AlertTriangle className="h-3 w-3" />
                                FAIL
                              </span>
                            )
                          ) : (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">
                              {r.status}
                            </span>
                          )}
                          {r.reconcile && (
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${
                                r.reconcile.passed
                                  ? 'bg-blue-50 text-[#1664FF]'
                                  : 'bg-rose-50 text-rose-700'
                              }`}
                            >
                              {r.reconcile.passed ? '对账4/4' : '对账异常'}
                            </span>
                          )}
                        </div>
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
                        {r.summary ? `${(r.summary.server5xxRate ?? 0).toFixed(2)}%` : '—'}
                      </td>
                      <td className="px-4 py-2 text-right text-emerald-600">
                        {r.summary ? `${normalizePct(r.summary.checksPassRate).toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  )
}

import { useEffect, useRef, useState } from 'react'
import * as echarts from 'echarts'
import {
  HelpCircle,
  RefreshCw,
  Info,
  Maximize2,
  ChevronDown,
  X,
} from 'lucide-react'
import type { OpsChartData } from '@/api/ops'
import { useOpsThemeStore } from '@/stores/useOpsThemeStore'

interface SelectOption {
  value: string
  label: string
}

interface ArgosChartCardProps {
  title: string
  description?: string
  data?: OpsChartData | null
  loading?: boolean
  height?: number
  compact?: boolean
  showStatsTable?: boolean
  selectValue?: string
  selectOptions?: SelectOption[]
  onSelectChange?: (value: string) => void
  onRefresh?: () => void
  badgeDot?: boolean
}

function formatAxisValue(val: number, unit: string): string {
  if (!Number.isFinite(val)) return '0'
  if (unit === '%') {
    if (val >= 99 && val <= 100) return `${val.toFixed(2)}%`
    return `${val.toFixed(1)}%`
  }
  if (unit === 'req/s' || unit === 'ops/s' || unit === 'qps') {
    if (val >= 1000) return `${(val / 1000).toFixed(2)}K ${unit}`
    if (val === 0) return `0 ${unit}`
    return `${val < 10 ? val.toFixed(2) : val.toFixed(1)} ${unit}`
  }
  if (unit === 'ms') {
    if (val >= 1000) return `${(val / 1000).toFixed(2)} s`
    return `${val < 10 ? val.toFixed(1) : Math.round(val)} ms`
  }
  if (unit === 'MB') return `${val.toFixed(1)} MB`
  if (unit === 'c/m') return `${val >= 1000 ? `${(val / 1000).toFixed(1)}K` : Math.round(val)} c/m`
  return `${val < 10 && val !== 0 ? val.toFixed(2) : Math.round(val)}${unit ? ` ${unit}` : ''}`
}

function formatStatVal(val: number, unit: string): string {
  if (!Number.isFinite(val)) return '0'
  if (unit === '%') return `${val.toFixed(2)}%`
  if (unit === 'ms') return `${val.toFixed(2)} ms`
  if (unit === 'req/s' || unit === 'ops/s' || unit === 'qps') return `${val.toFixed(2)} ${unit}`
  return `${val.toFixed(2)}${unit ? ` ${unit}` : ''}`
}

function formatClock(ts: number): string {
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  return `${hh}:${mm}`
}

function buildOption(data: OpsChartData, compact: boolean, dark: boolean): echarts.EChartsOption {
  const unit = data.unit || ''
  const isAvail = unit === '%' && data.sloLine && data.sloLine >= 95

  const series: echarts.SeriesOption[] = data.series.map((s, idx) => {
    const rawColor = s.color || ['#1664FF', '#F97316', '#10B981', '#8B5CF6', '#EF4444'][idx % 5]
    const color = dark && rawColor === '#1664FF' ? '#3B82F6' : rawColor
    const markLineData: NonNullable<echarts.LineSeriesOption['markLine']>['data'] = []
    if (idx === 0 && typeof data.sloLine === 'number') {
      markLineData.push({
        yAxis: data.sloLine,
        lineStyle: { color: '#F53F3F', type: 'dashed', width: 1 },
        label: { show: false },
      })
    }

    const markAreaData: NonNullable<echarts.LineSeriesOption['markArea']>['data'] = []
    if (idx === 0 && data.highlights && data.highlights.length > 0) {
      for (const h of data.highlights) {
        markAreaData.push([
          { xAxis: h.startMs, itemStyle: { color: 'rgba(245, 158, 11, 0.16)' } },
          { xAxis: h.endMs },
        ])
      }
    }

    return {
      name: s.name,
      type: 'line',
      showSymbol: false,
      symbol: 'circle',
      symbolSize: 5,
      smooth: false,
      connectNulls: false,
      lineStyle: {
        width: s.dashed ? 1.2 : 1.5,
        type: s.dashed ? 'dashed' : 'solid',
        color,
      },
      itemStyle: { color },
      data: s.points.map((pt) => [pt.ts, pt.val]),
      markLine: markLineData.length > 0 ? { silent: true, symbol: 'none', data: markLineData } : undefined,
      markArea: markAreaData.length > 0 ? { silent: true, data: markAreaData } : undefined,
    }
  })

  // Compute tight Y bounds for availability like Argos (e.g., 99.0% - 100%)
  let yMin: number | ((v: { min: number }) => number) | undefined = 0
  let yMax: number | undefined
  if (isAvail) {
    const vals = data.series.flatMap((s) => s.points.map((p) => p.val).filter((v): v is number => v !== null))
    const lowest = vals.length > 0 ? Math.min(...vals) : 99.5
    yMin = lowest >= 99 ? 99 : Math.max(0, Math.floor(lowest - 1))
    yMax = 100
  } else if (unit === '%') {
    yMin = (v) => (v.min > 10 ? Math.max(0, Math.floor(v.min - 3)) : 0)
  }

  return {
    animation: true,
    animationDuration: 280,
    grid: {
      top: compact ? 12 : 16,
      right: compact ? 12 : 18,
      bottom: compact ? 24 : 26,
      left: compact ? 54 : 68,
      containLabel: false,
    },
    tooltip: {
      trigger: 'axis',
      backgroundColor: 'rgba(15, 23, 42, 0.94)',
      borderColor: 'rgba(148, 163, 184, 0.25)',
      borderWidth: 1,
      textStyle: { color: '#F8FAFC', fontSize: 11 },
      axisPointer: {
        type: 'line',
        lineStyle: { color: '#94A3B8', type: 'dashed', width: 1 },
      },
      formatter: (params: unknown) => {
        const list = Array.isArray(params) ? params : []
        if (list.length === 0) return ''
        const ts = list[0]?.value?.[0]
        const timeStr = typeof ts === 'number'
          ? new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })
          : ''
        const rows = list.map((p: { marker?: string; seriesName?: string; value?: [number, number | null] }) => {
          const v = p.value?.[1]
          const formatted = typeof v === 'number' ? formatAxisValue(v, unit) : '—'
          return `<div style="display:flex;align-items:center;justify-content:space-between;gap:14px;margin-top:3px;">
            <span style="color:#CBD5E1">${p.marker ?? ''}${p.seriesName ?? ''}</span>
            <strong style="font-variant-numeric:tabular-nums">${formatted}</strong>
          </div>`
        })
        return `<div style="font-size:11px;color:#94A3B8;margin-bottom:4px;">${timeStr}</div>${rows.join('')}`
      },
    },
    xAxis: {
      type: 'time',
      splitNumber: compact ? 3 : 6,
      axisLine: { lineStyle: { color: dark ? '#1E293B' : '#E2E8F0' } },
      axisTick: { show: false },
      axisLabel: {
        color: dark ? '#94A3B8' : '#64748B',
        fontSize: 10,
        hideOverlap: true,
        formatter: (val: number) => formatClock(val),
      },
      splitLine: {
        show: true,
        lineStyle: { color: dark ? '#131C2E' : '#F1F5F9', type: 'dashed' },
      },
    },
    yAxis: {
      type: 'value',
      min: yMin,
      max: yMax,
      minInterval: ['c/m', '次', '个', '条', 'FD', '连接'].includes(unit) ? 1 : undefined,
      splitNumber: compact ? 3 : 4,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: {
        color: dark ? '#94A3B8' : '#64748B',
        fontSize: 10,
        formatter: (v: number) => formatAxisValue(v, unit),
      },
      splitLine: {
        show: true,
        lineStyle: { color: dark ? '#1E293B' : '#E2E8F0', type: 'dashed' },
      },
    },
    series,
  }
}

function ChartCanvas({ data, height, compact, dark }: { data: OpsChartData; height: number; compact: boolean; dark: boolean }) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const chartRef = useRef<echarts.ECharts | null>(null)

  useEffect(() => {
    if (!containerRef.current) return
    const instance = echarts.init(containerRef.current)
    chartRef.current = instance
    const ro = new ResizeObserver(() => {
      instance.resize()
    })
    ro.observe(containerRef.current)
    return () => {
      ro.disconnect()
      instance.dispose()
      chartRef.current = null
    }
  }, [])

  useEffect(() => {
    if (!chartRef.current) return
    chartRef.current.setOption(buildOption(data, compact, dark), true)
  }, [data, compact, dark])

  return <div ref={containerRef} style={{ height }} className="w-full" />
}

export function ArgosChartCard({
  title,
  description,
  data,
  loading = false,
  height = 200,
  compact = false,
  showStatsTable = false,
  selectValue,
  selectOptions,
  onSelectChange,
  onRefresh,
  badgeDot = false,
}: ArgosChartCardProps) {
  const dark = useOpsThemeStore((s) => s.theme === 'dark')
  const [expanded, setExpanded] = useState(false)
  const [showInfo, setShowInfo] = useState(false)

  return (
    <>
      <div className="flex flex-col rounded-lg border border-slate-200/90 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.03)] transition-colors hover:border-slate-300">
        {/* Card Header */}
        <div className="flex items-center justify-between gap-2 px-3.5 pt-3 pb-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <h3 className="truncate text-[13px] font-semibold text-slate-800">{title}</h3>
            {badgeDot && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[#F53F3F]" />}
            {description && (
              <span title={description} className="shrink-0 text-slate-400 hover:text-slate-600 cursor-help">
                <HelpCircle className="h-3.5 w-3.5" />
              </span>
            )}
            {selectOptions && selectValue && onSelectChange && (
              <div className="relative ml-1 inline-flex shrink-0 items-center">
                <select
                  value={selectValue}
                  onChange={(e) => onSelectChange(e.target.value)}
                  className="appearance-none whitespace-nowrap shrink-0 rounded-md border border-transparent bg-slate-100/75 py-0.5 pl-2 pr-5 text-[11px] font-medium text-slate-600 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900 focus:border-[#1664FF]/60 focus:bg-white focus:outline-none cursor-pointer transition-colors"
                >
                  {selectOptions.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-slate-400" />
              </div>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0 text-slate-400">
            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                title="刷新图表"
                className="rounded p-1 hover:bg-slate-100 hover:text-slate-700 transition-colors"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin text-[#1664FF]' : ''}`} />
              </button>
            )}
            {description && (
              <button
                type="button"
                onClick={() => setShowInfo((v) => !v)}
                title="指标说明"
                className={`rounded p-1 hover:bg-slate-100 hover:text-slate-700 transition-colors ${
                  showInfo ? 'bg-blue-50 text-[#1664FF]' : ''
                }`}
              >
                <Info className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={() => setExpanded(true)}
              title="放大查看"
              className="rounded p-1 hover:bg-slate-100 hover:text-slate-700 transition-colors"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {showInfo && description && (
          <div className="mx-3.5 mb-1 rounded bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500 border border-slate-100">
            {description}
          </div>
        )}

        {/* Chart Area */}
        <div className="px-2 pb-2">
          {data && data.series.length > 0 ? (
            <ChartCanvas data={data} height={height} compact={compact} dark={dark} />
          ) : (
            <div
              style={{ height }}
              className="flex items-center justify-center text-xs text-slate-400"
            >
              {loading ? '加载监控时序数据...' : '当前时间窗暂无采样数据'}
            </div>
          )}
        </div>

        {/* Legend or Multi-Series Stats Table (Argos Bottom Style) */}
        {data && data.series.length > 0 && (
          showStatsTable ? (
            <div className="border-t border-slate-100 px-3.5 py-2 text-[11px]">
              <div className="grid grid-cols-[1fr_auto_auto_auto] gap-x-3 pb-1 text-slate-400 font-medium">
                <span>指标序列</span>
                <span className="text-right">Current</span>
                <span className="text-right">Avg</span>
                <span className="text-right">Max</span>
              </div>
              <div className="max-h-24 overflow-y-auto space-y-1">
                {data.series.map((s, i) => {
                  const color = s.color || ['#1664FF', '#F97316', '#10B981', '#8B5CF6', '#EF4444'][i % 5]
                  return (
                    <div
                      key={s.name}
                      className="grid grid-cols-[1fr_auto_auto_auto] items-center gap-x-3 text-slate-600"
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="h-0.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: color }}
                        />
                        <span className="truncate font-mono text-[10.5px] text-slate-700" title={s.name}>
                          {s.name}
                        </span>
                      </span>
                      <span className="text-right tabular-nums text-slate-700">
                        {formatStatVal(s.current, data.unit)}
                      </span>
                      <span className="text-right tabular-nums text-slate-500">
                        {formatStatVal(s.avg, data.unit)}
                      </span>
                      <span className="text-right tabular-nums font-medium text-slate-800">
                        {formatStatVal(s.max, data.unit)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 px-3.5 pb-2.5 text-[11px] text-slate-500">
              {data.series.map((s, i) => {
                const color = s.color || ['#1664FF', '#94A3B8'][i % 2]
                return (
                  <span key={s.name} className="inline-flex items-center gap-1.5">
                    <span
                      className="inline-block h-0.5 w-2.5 rounded-full"
                      style={{
                        background: s.dashed ? 'transparent' : color,
                        borderTop: s.dashed ? `1.5px dashed ${color}` : undefined,
                      }}
                    />
                    <span className="font-mono text-[10.5px]">{s.name}</span>
                  </span>
                )
              })}
            </div>
          )
        )}
      </div>

      {/* Expanded Fullscreen Modal */}
      {expanded && data && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
          onClick={() => setExpanded(false)}
        >
          <div
            className={`w-full max-w-4xl rounded-xl border border-slate-200 bg-white p-5 shadow-2xl ${dark ? 'ops-dark' : ''}`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="text-base font-bold text-slate-900">{title}</h3>
                {description && <p className="mt-0.5 text-xs text-slate-500">{description}</p>}
              </div>
              <button
                type="button"
                onClick={() => setExpanded(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ChartCanvas data={data} height={380} compact={false} dark={dark} />
          </div>
        </div>
      )}
    </>
  )
}

import { useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Sparkles,
  Headphones,
  X,
  Activity,
  FileSearch,
  GitCommitHorizontal,
} from 'lucide-react'
import type { OpsAnomaly } from '@/api/ops'

interface AiInspectBarProps {
  anomalies: OpsAnomaly[]
}

export function AiInspectBar({ anomalies }: AiInspectBarProps) {
  const [open, setOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)

  const summaryText =
    anomalies.length > 0
      ? `AI 巡检发现 ${anomalies.length} 个异常（${Array.from(new Set(anomalies.map((a) => a.category))).join('、')}）`
      : 'AI 巡检正常 · 核心指标暂无异常波动'

  return (
    <>
      {/* Argos-style Collapsible AI Inspection Bar (Shell placeholder for upcoming AI Agent) */}
      <div className="rounded-lg border border-slate-200/90 bg-white overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs">
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            className="flex items-center gap-2 text-left text-slate-700 hover:text-slate-950 cursor-pointer"
          >
            {open ? (
              <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-slate-400 shrink-0" />
            )}
            <Sparkles className="h-4 w-4 text-[#1664FF] shrink-0" />
            <span className="font-medium">{summaryText}</span>
            <span className="rounded bg-blue-50 px-1.5 py-0.5 text-[10px] font-semibold text-[#1664FF]">
              AI 诊断待接入
            </span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-1 rounded-md border border-blue-200 bg-blue-50/70 px-2.5 py-1 text-[11px] font-semibold text-[#1664FF] hover:bg-blue-100 transition-colors cursor-pointer"
          >
            <Sparkles className="h-3 w-3" />
            打开 AI 诊断助手
          </button>
        </div>

        {open && (
          <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3 text-xs space-y-2.5">
            {anomalies.length > 0 ? (
              <div className="space-y-2">
                {anomalies.map((a) => (
                  <div
                    key={a.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-white px-3 py-2"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          a.severity === 'critical'
                            ? 'bg-rose-50 text-rose-600'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {a.category}
                      </span>
                      <span className="font-semibold text-slate-800">{a.title}</span>
                      <span className="text-slate-500">{a.summary}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="text-slate-500">
                当前规则巡检未发现指标异常。后续接入 AI 巡检 Agent 后，将在此自动展示异常根因摘要与排查链路。
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom-Right Floating Blue AI Assistant Orb (Argos Style Shell) */}
      <button
        type="button"
        onClick={() => setDrawerOpen(true)}
        title="AI 观测诊断助手（待接入）"
        className="fixed right-5 bottom-20 sm:bottom-6 z-40 flex h-11 w-11 items-center justify-center rounded-full bg-[#1664FF] text-white shadow-lg shadow-blue-600/35 hover:bg-blue-700 hover:scale-105 transition-all cursor-pointer"
      >
        <Headphones className="h-5 w-5" />
      </button>

      {/* AI Assistant Drawer (Clean Extensible Placeholder) */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
          <div className="fixed inset-0" onClick={() => setDrawerOpen(false)} />
          <div className="relative z-10 flex h-full w-full max-w-md flex-col bg-white shadow-2xl animate-drawer-in">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
              <div className="flex items-center gap-2">
                <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#1664FF] text-white">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div>
                  <h3 className="text-sm font-bold text-slate-900">ByteBid AI 观测诊断助手</h3>
                  <p className="text-[11px] text-slate-500">已预留接入位 · 后续对接 Apollo 多模型路由</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              <div className="rounded-xl border border-blue-100 bg-blue-50/60 p-4 space-y-2">
                <div className="text-xs font-bold text-[#1664FF]">AI 智能巡检模块（规划占位）</div>
                <p className="text-xs leading-relaxed text-slate-600">
                  当前已打通底层 Prometheus 指标、Loki 日志与 Apollo 变更事件流，AI Agent 诊断与问答能力将在下一阶段接入。
                </p>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="font-semibold text-slate-700">预留智能能力</div>
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3">
                  <Activity className="h-4 w-4 text-[#1664FF] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-800">黄金指标异常归因</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      自动关联 QPS 突增/跌落、尾延迟升高与热点接口定位
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3">
                  <FileSearch className="h-4 w-4 text-[#1664FF] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-800">Loki 错误日志聚类</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      自动汇总窗口内异常报错堆栈，提炼 Top 根因模式
                    </div>
                  </div>
                </div>
                <div className="flex items-start gap-2.5 rounded-lg border border-slate-200 p-3">
                  <GitCommitHorizontal className="h-4 w-4 text-[#1664FF] shrink-0 mt-0.5" />
                  <div>
                    <div className="font-semibold text-slate-800">Apollo 配置变更关联分析</div>
                    <div className="mt-0.5 text-[11px] text-slate-500">
                      自动比对异常前后 Apollo 配置发布与服务重启事件，输出回滚建议
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs text-slate-400">
                <span>AI 对话排障能力接入后即可在此直接提问...</span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}

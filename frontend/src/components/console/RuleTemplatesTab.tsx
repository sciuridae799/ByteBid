import { useState } from 'react'
import { Plus, Trash2, Sparkles } from 'lucide-react'
import type { DurationSec, ExtendSec, IncrementMode, RuleTemplate } from '@/types/auction'
import { formatShortDuration, formatYuan } from '@/utils/format'
import { useAuctionStore } from '@/stores/useAuctionStore'

export function RuleTemplatesTab({ templates }: { templates: RuleTemplate[] }) {
  const saveRuleTemplate = useAuctionStore((s) => s.saveRuleTemplate)
  const deleteRuleTemplate = useAuctionStore((s) => s.deleteRuleTemplate)

  const [creating, setCreating] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [startPrice, setStartPrice] = useState(0)
  const [incrementMode, setIncrementMode] = useState<IncrementMode>('RULE_BASED')
  const [fixedIncrement, setFixedIncrement] = useState(20)
  const [durationSec, setDurationSec] = useState<DurationSec>(180)
  const [extendSec, setExtendSec] = useState<ExtendSec>(10)

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    await saveRuleTemplate(name, description, {
      startPrice,
      incrementMode,
      fixedIncrement,
      buyoutPrice: null,
      durationSec,
      extendSec,
      payWindowSec: 86400,
    })
    setName('')
    setDescription('')
    setCreating(false)
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-slate-900">竞拍规则模板</h2>
          <p className="text-xs text-slate-500">提前沉淀常用玩法，直播中控台开拍时可一键填充</p>
        </div>
        <button
          type="button"
          onClick={() => setCreating((c) => !c)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#1664FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
        >
          <Plus className="h-3.5 w-3.5" />
          新建规则模板
        </button>
      </div>

      {creating && (
        <form
          onSubmit={(e) => void handleSave(e)}
          className="rounded-2xl border border-blue-200 bg-blue-50/40 p-4 space-y-3 text-xs"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="模板名称（如：翡翠夜场 3 分钟阶梯）"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-[#1664FF] focus:outline-none"
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="适用场景说明（可选）"
              className="rounded-lg border border-slate-200 bg-white px-3 py-2 focus:border-[#1664FF] focus:outline-none"
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="mb-1 block text-slate-500">起拍价 (¥)</label>
              <input
                type="number"
                min={0}
                value={startPrice}
                onChange={(e) => setStartPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5"
              />
            </div>
            <div>
              <label className="mb-1 block text-slate-500">加价模式</label>
              <select
                value={incrementMode}
                onChange={(e) => setIncrementMode(e.target.value as IncrementMode)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value="RULE_BASED">8档阶梯加价</option>
                <option value="FIXED">固定加价</option>
              </select>
            </div>
            {incrementMode === 'FIXED' ? (
              <div>
                <label className="mb-1 block text-slate-500">固定加价 (¥)</label>
                <input
                  type="number"
                  min={1}
                  value={fixedIncrement}
                  onChange={(e) => setFixedIncrement(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-slate-500">竞拍时长</label>
                <select
                  value={durationSec}
                  onChange={(e) => setDurationSec(Number(e.target.value) as DurationSec)}
                  className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
                >
                  <option value={30}>30秒</option>
                  <option value={60}>1分钟</option>
                  <option value={180}>3分钟</option>
                  <option value={300}>5分钟</option>
                  <option value={600}>10分钟</option>
                </select>
              </div>
            )}
            <div>
              <label className="mb-1 block text-slate-500">防狙击延时</label>
              <select
                value={extendSec}
                onChange={(e) => setExtendSec(Number(e.target.value) as ExtendSec)}
                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
              >
                <option value={0}>不延时</option>
                <option value={10}>10秒</option>
                <option value={15}>15秒</option>
                <option value={30}>30秒</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setCreating(false)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-slate-600"
            >
              取消
            </button>
            <button
              type="submit"
              className="rounded-lg bg-[#1664FF] px-4 py-1.5 font-semibold text-white"
            >
              保存模板
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {templates.map((tpl) => (
          <div
            key={tpl.id}
            className="flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
          >
            <div>
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm font-bold text-slate-900">
                  <Sparkles className="h-4 w-4 text-[#1664FF] shrink-0" />
                  {tpl.name}
                </div>
                <button
                  type="button"
                  onClick={() => void deleteRuleTemplate(tpl.id)}
                  className="text-slate-300 hover:text-rose-500 transition-colors"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <p className="mt-1.5 text-xs text-slate-500 leading-relaxed">{tpl.description}</p>
            </div>
            <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3 text-[11px]">
              <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                起拍 {formatYuan(tpl.rule.startPrice)}
              </span>
              <span className="rounded bg-blue-50 px-2 py-0.5 text-[#1664FF]">
                {tpl.rule.incrementMode === 'RULE_BASED'
                  ? '8档阶梯'
                  : `固定 +¥${tpl.rule.fixedIncrement}`}
              </span>
              <span className="rounded bg-slate-100 px-2 py-0.5 text-slate-700">
                {formatShortDuration(tpl.rule.durationSec)} / 延时 {tpl.rule.extendSec}s
              </span>
              {tpl.rule.buyoutPrice !== null && (
                <span className="rounded bg-amber-50 px-2 py-0.5 text-amber-700">
                  封顶 {formatYuan(tpl.rule.buyoutPrice)}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

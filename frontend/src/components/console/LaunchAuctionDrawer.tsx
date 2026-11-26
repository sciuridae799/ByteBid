import { useEffect, useState } from 'react'
import { X, Sparkles, Info, ChevronDown, ChevronUp } from 'lucide-react'
import type {
  AuctionRule,
  DurationSec,
  ExtendSec,
  IncrementMode,
  Product,
  RuleTemplate,
} from '@/types/auction'
import { ProductArtwork } from '@/components/common/ProductArtwork'
import { RULE_INCREMENT_TIERS } from '@/utils/pricing'

interface LaunchAuctionDrawerProps {
  product: Product | null
  templates: RuleTemplate[]
  initialRule?: AuctionRule
  onClose: () => void
  onLaunch: (productId: string, rule: AuctionRule) => Promise<void>
}

const DURATIONS: { value: DurationSec; label: string }[] = [
  { value: 30, label: '30秒' },
  { value: 60, label: '1分钟' },
  { value: 180, label: '3分钟' },
  { value: 300, label: '5分钟' },
  { value: 600, label: '10分钟' },
]

const EXTENDS: { value: ExtendSec; label: string }[] = [
  { value: 0, label: '不延时 (0s)' },
  { value: 10, label: '10秒' },
  { value: 15, label: '15秒' },
  { value: 30, label: '30秒' },
]

export function LaunchAuctionDrawer({
  product,
  templates,
  initialRule,
  onClose,
  onLaunch,
}: LaunchAuctionDrawerProps) {
  const [startPrice, setStartPrice] = useState(0)
  const [incrementMode, setIncrementMode] = useState<IncrementMode>('RULE_BASED')
  const [fixedIncrement, setFixedIncrement] = useState(20)
  const [enableBuyout, setEnableBuyout] = useState(false)
  const [buyoutPrice, setBuyoutPrice] = useState(1999)
  const [durationSec, setDurationSec] = useState<DurationSec>(180)
  const [extendSec, setExtendSec] = useState<ExtendSec>(10)
  const [payWindowSec, setPayWindowSec] = useState(86400)
  const [showTiers, setShowTiers] = useState(false)
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (!initialRule) return
    setStartPrice(initialRule.startPrice)
    setIncrementMode(initialRule.incrementMode)
    setFixedIncrement(initialRule.fixedIncrement)
    setEnableBuyout(initialRule.buyoutPrice !== null)
    setBuyoutPrice(initialRule.buyoutPrice ?? Math.max(500, initialRule.startPrice * 5))
    setDurationSec(initialRule.durationSec)
    setExtendSec(initialRule.extendSec)
    setPayWindowSec(initialRule.payWindowSec)
  }, [initialRule, product?.id])

  if (!product) return null

  const applyTemplate = (tplId: string) => {
    const tpl = templates.find((t) => t.id === tplId)
    if (!tpl) return
    setStartPrice(tpl.rule.startPrice)
    setIncrementMode(tpl.rule.incrementMode)
    setFixedIncrement(tpl.rule.fixedIncrement)
    setEnableBuyout(tpl.rule.buyoutPrice !== null)
    if (tpl.rule.buyoutPrice !== null) setBuyoutPrice(tpl.rule.buyoutPrice)
    setDurationSec(tpl.rule.durationSec)
    setExtendSec(tpl.rule.extendSec)
    setPayWindowSec(tpl.rule.payWindowSec)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (enableBuyout && buyoutPrice <= startPrice) return
    setSubmitting(true)
    try {
      await onLaunch(product.id, {
        startPrice: Math.max(0, Math.floor(startPrice)),
        incrementMode,
        fixedIncrement: Math.max(1, Math.floor(fixedIncrement)),
        buyoutPrice: enableBuyout ? Math.floor(buyoutPrice) : null,
        durationSec,
        extendSec,
        payWindowSec,
      })
      onClose()
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/40 backdrop-blur-[2px]">
      <div className="fixed inset-0" onClick={onClose} />
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 flex h-full w-full max-w-lg flex-col bg-white shadow-2xl animate-drawer-in"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">配置竞拍规则并开拍</h2>
            <p className="text-xs text-slate-500">开拍后自动弹出讲解卡，且竞拍中不可修改或取消</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Product Preview */}
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3">
            <ProductArtwork product={product} size="sm" showAuctionTag />
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-semibold text-slate-900">{product.title}</div>
              <div className="mt-0.5 truncate text-xs text-slate-500">
                {product.category} · {product.visual.spec}
              </div>
            </div>
          </div>

          {/* Template Quick Fill */}
          {templates.length > 0 && (
            <div>
              <label className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold text-slate-700">
                <Sparkles className="h-3.5 w-3.5 text-[#1664FF]" />
                使用竞拍规则模板一键填充
              </label>
              <div className="flex flex-wrap gap-2">
                {templates.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl.id)}
                    className="rounded-lg border border-blue-200 bg-blue-50/70 px-3 py-1.5 text-xs font-medium text-[#1664FF] hover:bg-blue-100 transition-colors"
                  >
                    {tpl.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Start Price */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              起拍价（整数元，支持 ¥0 起拍）
            </label>
            <div className="relative">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                ¥
              </span>
              <input
                type="number"
                min={0}
                max={2000000}
                value={startPrice}
                onChange={(e) => setStartPrice(Number(e.target.value))}
                className="w-full rounded-lg border border-slate-200 py-2 pl-7 pr-3 text-sm font-semibold text-slate-900 focus:border-[#1664FF] focus:outline-none"
              />
            </div>
          </div>

          {/* Increment Mode */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">加价增幅模式</label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setIncrementMode('RULE_BASED')}
                className={`rounded-xl border p-3 text-left transition-all ${
                  incrementMode === 'RULE_BASED'
                    ? 'border-[#1664FF] bg-blue-50/60 ring-1 ring-[#1664FF]'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">使用加价规则（推荐）</div>
                <div className="mt-0.5 text-[11px] text-slate-500">官方 8 档随当前价自适应递增</div>
              </button>
              <button
                type="button"
                onClick={() => setIncrementMode('FIXED')}
                className={`rounded-xl border p-3 text-left transition-all ${
                  incrementMode === 'FIXED'
                    ? 'border-[#1664FF] bg-blue-50/60 ring-1 ring-[#1664FF]'
                    : 'border-slate-200 hover:border-slate-300'
                }`}
              >
                <div className="text-xs font-bold text-slate-900">固定加价幅度</div>
                <div className="mt-0.5 text-[11px] text-slate-500">每次按固定金额加一手</div>
              </button>
            </div>

            {incrementMode === 'FIXED' ? (
              <div className="mt-2.5">
                <div className="relative">
                  <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-xs text-slate-400">
                    每次加价 ¥
                  </span>
                  <input
                    type="number"
                    min={1}
                    max={20000}
                    value={fixedIncrement}
                    onChange={(e) => setFixedIncrement(Number(e.target.value))}
                    className="w-full rounded-lg border border-slate-200 py-2 pl-20 pr-3 text-sm font-semibold text-slate-900 focus:border-[#1664FF] focus:outline-none"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-2">
                <button
                  type="button"
                  onClick={() => setShowTiers((s) => !s)}
                  className="inline-flex items-center gap-1 text-xs text-[#1664FF] hover:underline"
                >
                  {showTiers ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                  {showTiers ? '收起 8 档阶梯对照表' : '查看官方 8 档自适应阶梯表'}
                </button>
                {showTiers && (
                  <div className="mt-2 grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-[11px]">
                    {RULE_INCREMENT_TIERS.map((tier) => (
                      <div key={tier.label} className="flex justify-between rounded bg-white px-2 py-1">
                        <span className="text-slate-600">{tier.label}</span>
                        <span className="font-semibold text-[#1664FF]">+¥{tier.step}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Buyout Ceiling */}
          <div className="rounded-xl border border-slate-200 p-3.5">
            <label className="flex items-center justify-between cursor-pointer">
              <div>
                <div className="text-xs font-semibold text-slate-800">设置封顶价（可选）</div>
                <div className="text-[11px] text-slate-500">买家出价达到封顶价时立即成交结拍</div>
              </div>
              <input
                type="checkbox"
                checked={enableBuyout}
                onChange={(e) => setEnableBuyout(e.target.checked)}
                className="h-4 w-4 accent-[#1664FF]"
              />
            </label>
            {enableBuyout && (
              <div className="mt-3">
                <input
                  type="number"
                  min={startPrice + 1}
                  max={2000000}
                  value={buyoutPrice}
                  onChange={(e) => setBuyoutPrice(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-semibold text-slate-900 focus:border-[#1664FF] focus:outline-none"
                />
                {buyoutPrice <= startPrice && (
                  <p className="mt-1 text-[11px] text-rose-500">封顶价必须高于起拍价</p>
                )}
              </div>
            )}
          </div>

          {/* Duration */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">竞拍时长</label>
            <div className="grid grid-cols-5 gap-2">
              {DURATIONS.map((d) => (
                <button
                  key={d.value}
                  type="button"
                  onClick={() => setDurationSec(d.value)}
                  className={`rounded-lg border py-2 text-xs font-medium transition-colors ${
                    durationSec === d.value
                      ? 'border-[#1664FF] bg-[#1664FF] text-white'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {d.label}
                </button>
              ))}
            </div>
          </div>

          {/* Anti-sniping Extend */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">
              防狙击延时时间（末段出价自动顺延）
            </label>
            <div className="grid grid-cols-4 gap-2">
              {EXTENDS.map((ex) => (
                <button
                  key={ex.value}
                  type="button"
                  onClick={() => setExtendSec(ex.value)}
                  className={`rounded-lg border py-2 text-xs font-medium transition-colors ${
                    extendSec === ex.value
                      ? 'border-[#1664FF] bg-[#1664FF] text-white'
                      : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {ex.label}
                </button>
              ))}
            </div>
          </div>

          {/* Pay Window */}
          <div>
            <label className="mb-1.5 block text-xs font-semibold text-slate-700">中拍后支付时限</label>
            <select
              value={payWindowSec}
              onChange={(e) => setPayWindowSec(Number(e.target.value))}
              className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 focus:border-[#1664FF] focus:outline-none"
            >
              <option value={1800}>30 分钟内支付</option>
              <option value={3600}>1 小时内支付</option>
              <option value={86400}>24 小时内支付（官方默认）</option>
            </select>
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-blue-50/70 p-3 text-[11px] text-slate-600">
            <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#1664FF]" />
            <span>
              规范提示：直播口播请使用「竞拍 / 开拍 / 出价 / 加一手 / 中拍」，避免使用「拍卖」字样；开启延时且无封顶价时，持续满 2 倍时长后可「强制结拍」。
            </span>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 px-6 py-4 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || (enableBuyout && buyoutPrice <= startPrice)}
            className="rounded-lg bg-[#1664FF] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-blue-700 disabled:opacity-50"
          >
            {submitting ? '正在开拍...' : '确认信息并开始竞拍'}
          </button>
        </div>
      </form>
    </div>
  )
}

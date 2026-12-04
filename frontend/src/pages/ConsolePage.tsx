import { useMemo, useState } from 'react'
import {
  Radio,
  Package,
  History,
  Plus,
  Play,
  FileText,
  Megaphone,
  MegaphoneOff,
  CheckCircle2,
  Check,
  Gavel,
  TrendingUp,
  Clock,
  ExternalLink,
  Lock,
  ShieldAlert,
  Flame,
  Pencil,
  Trash2,
  Search,
  Eye,
  SlidersHorizontal,
} from 'lucide-react'
import type { AuctionRule, Product } from '@/types/auction'
import { useAuctionStore } from '@/stores/useAuctionStore'
import { useSessionStore } from '@/stores/useSessionStore'
import { useNow } from '@/utils/useNow'
import { ProductArtwork } from '@/components/common/ProductArtwork'
import { AuctionStatusBadge } from '@/components/common/StatusBadge'
import { PhonePreview } from '@/components/console/PhonePreview'
import { LaunchAuctionDrawer } from '@/components/console/LaunchAuctionDrawer'
import { ProductFormModal } from '@/components/console/ProductFormModal'
import { BidHistoryModal } from '@/components/console/BidHistoryModal'
import { RuleTemplatesTab } from '@/components/console/RuleTemplatesTab'
import { HistoryRecordsTab } from '@/components/console/HistoryRecordsTab'
import { formatCountdown, formatShortDuration, formatYuan, maskUserName } from '@/utils/format'

type ConsoleTab = 'live_console' | 'products' | 'templates' | 'history'

const STEPS = [
  '发布竞拍商品',
  '配置竞拍规则',
  '中控台开拍',
  '买家实时出价',
  '结拍成单履约',
]

export function ConsolePage() {
  const {
    products,
    auctions,
    bids,
    orders,
    templates,
    feed,
    createProduct,
    updateProduct,
    deleteProduct,
    launchAuction,
    forceEndAuction,
    toggleExplain,
    showToast,
  } = useAuctionStore()
  const { currentUser, demoAccounts, openAuthModal, quickLogin } = useSessionStore()
  const hasDefaultMerchant = demoAccounts.some((a) => a.id === 'u_merchant')

  const isMerchant = currentUser?.role === 'MERCHANT'

  const now = useNow(250)
  const [tab, setTab] = useState<ConsoleTab>('live_console')
  const [launchTarget, setLaunchTarget] = useState<{ product: Product; rule?: AuctionRule } | null>(null)
  const [productModalOpen, setProductModalOpen] = useState(false)
  const [editingProduct, setEditingProduct] = useState<Product | null>(null)
  const [productQuery, setProductQuery] = useState('')
  const [productCategory, setProductCategory] = useState('全部')
  const [showMobilePreview, setShowMobilePreview] = useState(false)
  const [inspectAuctionId, setInspectAuctionId] = useState<string | null>(null)
  const [selectedAuctionId, setSelectedAuctionId] = useState<string | null>(null)

  const liveAuction = useMemo(
    () => auctions.find((a) => a.status === 'LIVE') ?? null,
    [auctions],
  )
  const liveProduct = useMemo(
    () => products.find((p) => p.id === liveAuction?.productId) ?? null,
    [products, liveAuction],
  )

  const inspectAuction = auctions.find((a) => a.id === inspectAuctionId) ?? null
  const inspectProduct = products.find((p) => p.id === inspectAuction?.productId) ?? null
  const inspectBids = inspectAuction ? bids.filter((b) => b.auctionId === inspectAuction.id) : []
  const inspectOrder = inspectAuction
    ? orders.find((o) => o.auctionId === inspectAuction.id)
    : undefined

  const consoleRows = useMemo(() => {
    const orderWeight = { LIVE: 0, PREVIEW: 1, SOLD: 2, UNSOLD: 3 }
    return [...auctions].sort((a, b) => orderWeight[a.status] - orderWeight[b.status])
  }, [auctions])

  const selectedAuction = useMemo(() => {
    if (selectedAuctionId) {
      const found = consoleRows.find((a) => a.id === selectedAuctionId)
      if (found) return found
    }
    return liveAuction ?? consoleRows[0] ?? null
  }, [consoleRows, liveAuction, selectedAuctionId])

  const selectedProduct = useMemo(
    () => products.find((p) => p.id === selectedAuction?.productId) ?? null,
    [products, selectedAuction],
  )

  const selectedOrder = useMemo(
    () => (selectedAuction ? orders.find((o) => o.auctionId === selectedAuction.id) ?? null : null),
    [orders, selectedAuction],
  )

  // Selected-auction-driven lifecycle step: 0..4 active, 5 = all completed
  const activeStepIdx = useMemo(() => {
    if (!selectedAuction) return 0
    if (selectedAuction.status === 'PREVIEW') return 1
    if (selectedAuction.status === 'LIVE') return selectedAuction.bidCount > 0 ? 3 : 2
    if (selectedAuction.status === 'SOLD') {
      if (selectedOrder?.status === 'PAID') return 5
      return 4
    }
    return 4
  }, [selectedAuction, selectedOrder])

  const totalGmv = orders.reduce((acc, o) => acc + o.finalPrice, 0)
  const paidOrdersCount = orders.filter((o) => o.status === 'PAID').length
  const pendingOrders = orders.filter((o) => o.status === 'PENDING_PAY').length
  const totalExtends = auctions.reduce((acc, a) => acc + a.extendedCount, 0)



  const productCategories = useMemo(() => {
    const cats = Array.from(new Set(products.map((p) => p.category).filter(Boolean)))
    return ['全部', ...cats]
  }, [products])

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase()
    return products.filter((prod) => {
      if (productCategory !== '全部' && prod.category !== productCategory) return false
      if (!q) return true
      return (
        prod.title.toLowerCase().includes(q) ||
        prod.subtitle.toLowerCase().includes(q) ||
        prod.visual.origin.toLowerCase().includes(q) ||
        prod.visual.spec.toLowerCase().includes(q)
      )
    })
  }, [products, productQuery, productCategory])

  if (!isMerchant) {
    return (
      <div className="min-h-[calc(100vh-3.5rem)] bg-[#F5F6F8] flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-7 text-center shadow-sm space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-[#1664FF]">
            {currentUser ? <ShieldAlert className="h-6 w-6" /> : <Lock className="h-6 w-6" />}
          </div>
          <div className="space-y-1.5">
            <h1 className="text-lg font-bold text-slate-900">登录商家中控台</h1>
            <p className="text-xs leading-relaxed text-slate-500">
              {currentUser
                ? `当前账号「${currentUser.name}」为买家身份，暂无法管理直播间商品与开拍，请切换商家账号后进入。`
                : '请使用商家或主播账号登录，即可上架拍品、配置规则并实时控场开拍。'}
            </p>
          </div>
          <div className="flex flex-col gap-2 pt-1">
            {hasDefaultMerchant && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const u = await quickLogin('u_merchant')
                    showToast('success', `已切换为商家账号：${u.name}`)
                  } catch (err) {
                    showToast('error', err instanceof Error ? err.message : '登录失败')
                  }
                }}
                className="w-full rounded-xl bg-[#1664FF] py-2.5 text-sm font-bold text-white hover:bg-blue-700 transition-colors"
              >
                进入「ByteBid 主播中控」工作台
              </button>
            )}
            <button
              type="button"
              onClick={() => openAuthModal({ preferRole: 'MERCHANT', hint: '请使用商家账号登录或注册新商家号' })}
              className={`w-full rounded-xl py-2.5 text-xs font-semibold transition-colors ${
                hasDefaultMerchant
                  ? 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                  : 'bg-[#1664FF] text-sm font-bold text-white hover:bg-blue-700'
              }`}
            >
              {hasDefaultMerchant ? '使用其他账号登录 / 注册商家号' : '登录 / 注册商家账号'}
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-[calc(100vh-3.5rem)] bg-[#F5F6F8] text-slate-900">
      <div className="mx-auto flex max-w-[1600px] flex-col lg:flex-row">
        {/* Left Doudian Sidebar (slim 192px for generous table room) */}
        <aside className="sticky top-14 z-30 w-full lg:w-48 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 bg-white/95 backdrop-blur-md p-2.5 lg:p-3 flex flex-col justify-between lg:h-[calc(100vh-3.5rem)] lg:overflow-y-auto">
          <div>
            <div className="hidden lg:block mb-2 px-2.5 text-[11px] font-semibold tracking-wider text-slate-400">
              抖店 · 竞拍工作台
            </div>
            <nav className="grid grid-cols-4 lg:flex lg:flex-col gap-1">
              {(
                [
                  { key: 'live_console', label: '直播中控台', short: '中控台', icon: Radio },
                  { key: 'products', label: '商品管理', short: '商品', icon: Package },
                  { key: 'templates', label: '规则模板', short: '模板', icon: SlidersHorizontal },
                  { key: 'history', label: '记录与订单', short: '订单', icon: History },
                ] as const
              ).map((item) => {
                const Icon = item.icon
                const active = tab === item.key
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setTab(item.key)}
                    className={`flex shrink-0 items-center justify-center lg:justify-start gap-1.5 lg:gap-2 whitespace-nowrap rounded-xl px-2 lg:px-3 py-2 lg:py-2.5 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-blue-50 text-[#1664FF]'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 lg:h-4 lg:w-4 shrink-0" />
                    <span className="sm:hidden">{item.short}</span>
                    <span className="hidden sm:inline">{item.label}</span>
                  </button>
                )
              })}
            </nav>
          </div>

          {/* Purposeful Sidebar Footer */}
          <div className="mt-6 hidden lg:block space-y-2.5">
            <div className="rounded-xl border border-slate-200/80 bg-slate-50 p-3 text-[11px] space-y-1.5">
              <div className="flex items-center justify-between font-semibold text-slate-700">
                <span>直播间状态</span>
                <span className={liveAuction ? 'text-rose-500' : 'text-slate-400'}>
                  {liveAuction ? '● 竞拍中' : '空闲'}
                </span>
              </div>
              <p className="leading-relaxed text-slate-500">
                同一时刻仅支持 1 件开拍，开拍后不可编辑或取消。
              </p>
            </div>
            <a
              href="/live"
              target="_blank"
              rel="noreferrer"
              className="flex w-full items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:border-blue-300 hover:text-[#1664FF] transition-colors"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              打开买家直播间
            </a>
          </div>
        </aside>

        {/* Main Workspace */}
        <main className="min-w-0 flex-1 p-4 sm:p-5 space-y-4">

          

          {tab === 'live_console' && (
            <>
              {/* Refined High-Signal KPI Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div
                  className={`rounded-xl border p-3.5 ${
                    liveAuction
                      ? 'border-rose-200 bg-gradient-to-br from-rose-50/60 to-white'
                      : 'border-slate-200 bg-white'
                  }`}
                >
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium">当前在拍最高价</span>
                    <Radio
                      className={`h-4 w-4 ${liveAuction ? 'text-[#FE2C55] animate-pulse' : 'text-slate-300'}`}
                    />
                  </div>
                  <div className="mt-1.5 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
                    <span className="tabular-nums text-xl font-extrabold text-slate-900">
                      {liveAuction ? formatYuan(liveAuction.currentPrice) : '待开拍'}
                    </span>
                    {liveAuction?.leaderName && (
                      <span className="truncate text-[11px] font-medium text-rose-600">
                        {maskUserName(liveAuction.leaderName)} 领先
                      </span>
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium">累计出价次数</span>
                    <Gavel className="h-4 w-4 text-[#1664FF]" />
                  </div>
                  <div className="mt-1.5 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
                    <span className="tabular-nums text-xl font-extrabold text-slate-900">
                      {bids.length}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      触发延时 {totalExtends} 次
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium">成交总金额</span>
                    <TrendingUp className="h-4 w-4 text-emerald-500" />
                  </div>
                  <div className="mt-1.5 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
                    <span className="tabular-nums text-xl font-extrabold text-slate-900">
                      {formatYuan(totalGmv)}
                    </span>
                    <span className="text-[11px] text-slate-400">
                      已支付 {paidOrdersCount} / {orders.length} 笔
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white p-3.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span className="font-medium">待买家支付</span>
                    <Clock className={`h-4 w-4 ${pendingOrders > 0 ? 'text-amber-500' : 'text-slate-300'}`} />
                  </div>
                  <div className="mt-1.5 flex flex-col sm:flex-row sm:items-baseline gap-0.5 sm:gap-2">
                    <span className="tabular-nums text-xl font-extrabold text-slate-900">
                      {pendingOrders} 笔
                    </span>
                    <span className="text-[11px] text-slate-400">
                      {pendingOrders > 0 ? '等待买家付款' : '暂无待付订单'}
                    </span>
                  </div>
                </div>
              </div>


              {/* Selected-Product Lifecycle Progress Bar (exclusively inside live_console) */}
              {selectedAuction && selectedProduct && (
                <div className="hidden md:block rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs space-y-3">
                  <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">
                        选中拍品进度
                      </span>
                      <span className="truncate font-bold text-slate-900">
                        {selectedProduct.title}
                      </span>
                      <AuctionStatusBadge status={selectedAuction.status} />
                      {selectedAuction.status === 'SOLD' && selectedOrder?.status === 'PAID' && (
                        <span className="shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700">
                          已支付履约
                        </span>
                      )}
                      {selectedAuction.status === 'SOLD' && selectedOrder?.status === 'PENDING_PAY' && (
                        <span className="shrink-0 rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700">
                          待买家支付
                        </span>
                      )}
                      {selectedAuction.status === 'UNSOLD' && (
                        <span className="shrink-0 rounded-full bg-orange-50 px-2 py-0.5 text-[10px] font-semibold text-orange-700">
                          已流拍 · 可再次开拍
                        </span>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {selectedAuction.status === 'LIVE' ? (
                        <button
                          type="button"
                          onClick={() => setInspectAuctionId(selectedAuction.id)}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#1664FF] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700"
                        >
                          <FileText className="h-3 w-3" />
                          管理本场出价
                        </button>
                      ) : (
                        <>
                          {selectedAuction.bidCount > 0 && (
                            <button
                              type="button"
                              onClick={() => setInspectAuctionId(selectedAuction.id)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-600 hover:border-blue-300 hover:text-[#1664FF]"
                            >
                              查看流水
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={Boolean(liveAuction)}
                            onClick={() =>
                              setLaunchTarget({ product: selectedProduct, rule: selectedAuction.rule })
                            }
                            className="inline-flex items-center gap-1 rounded-lg bg-[#1664FF] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                          >
                            <Play className="h-3 w-3" />
                            {selectedAuction.status === 'PREVIEW' ? '立即配置开拍' : '再次开拍'}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Full-width continuous step track */}
                  <div className="flex items-center w-full">
                    {STEPS.map((label, i) => {
                      const isUnsoldEnd = selectedAuction.status === 'UNSOLD' && i === 4
                      const isDone = !isUnsoldEnd && i < activeStepIdx
                      const isCurrent = !isUnsoldEnd && i === activeStepIdx
                      const lineDone = i < activeStepIdx
                      return (
                        <div
                          key={label}
                          className={`flex items-center ${i < STEPS.length - 1 ? 'flex-1' : 'shrink-0'}`}
                        >
                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition-all ${
                                isUnsoldEnd
                                  ? 'bg-orange-500 text-white ring-4 ring-orange-100'
                                  : isDone
                                    ? 'bg-emerald-500 text-white'
                                    : isCurrent
                                      ? 'bg-[#1664FF] text-white ring-4 ring-blue-100'
                                      : 'bg-slate-100 text-slate-400'
                              }`}
                            >
                              {isDone ? <Check className="h-3 w-3" /> : i + 1}
                            </span>
                            <span
                              className={`whitespace-nowrap ${
                                isUnsoldEnd
                                  ? 'font-bold text-orange-600'
                                  : isCurrent
                                    ? 'font-bold text-[#1664FF]'
                                    : isDone
                                      ? 'font-medium text-slate-700'
                                      : 'text-slate-400'
                              }`}
                            >
                              {isUnsoldEnd ? '本场已流拍' : label}
                            </span>
                          </div>
                          {i < STEPS.length - 1 && (
                            <div
                              className={`mx-3 h-[2px] flex-1 rounded-full transition-colors ${
                                lineDone ? 'bg-emerald-400' : 'bg-slate-200'
                              }`}
                            />
                          )}
                        </div>
                      )
                    })}
                  </div>
                </div>
              )}

              {/* Split Layout: Compact 264px PhonePreview + Generous Zero-Wrap Table */}
              <div className="grid grid-cols-1 xl:grid-cols-[264px_1fr] gap-4 items-start">
                <div className="xl:sticky xl:top-[4.5rem]">
                  <div className="xl:hidden mb-2">
                    <button
                      type="button"
                      onClick={() => setShowMobilePreview((v) => !v)}
                      className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-xs font-semibold text-slate-700"
                    >
                      <span className="inline-flex items-center gap-2">
                        <Eye className="h-4 w-4 text-[#1664FF]" />
                        买家端实时画面预览
                      </span>
                      <span className="text-[11px] text-[#1664FF]">
                        {showMobilePreview ? '收起' : '展开'}
                      </span>
                    </button>
                  </div>
                  <div className={showMobilePreview ? 'block' : 'hidden xl:block'}>
                    <PhonePreview
                      auction={liveAuction}
                      product={liveProduct}
                      previewAuction={selectedAuction}
                      previewProduct={selectedProduct}
                      feed={feed}
                      nowMs={now}
                    />
                  </div>
                </div>

                <div className="min-w-0 rounded-2xl border border-slate-200 bg-white overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3.5">
                    <div>
                      <h2 className="text-sm font-bold text-slate-900">直播竞拍商品列表</h2>
                      <p className="text-xs text-slate-500">
                        共 {consoleRows.length} 件<span className="hidden md:inline"> · 点击任意商品行可在上方查看进度</span> · 点击「开始竞拍」快速配置开拍
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => { setEditingProduct(null); setProductModalOpen(true) }}
                      className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1664FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                    >
                      <Plus className="h-3.5 w-3.5 shrink-0" />
                      发布竞拍商品
                    </button>
                  </div>

                  {/* Mobile Native Card List */}
                  <div className="md:hidden divide-y divide-slate-100">
                    {consoleRows.map((a) => {
                      const prod = products.find((p) => p.id === a.productId)
                      if (!prod) return null
                      const remainingMs = a.endAt ? Math.max(0, a.endAt - now) : 0
                      const canLaunch = !liveAuction && a.status !== 'LIVE'
                      return (
                        <div
                          key={a.id}
                          onClick={() => setSelectedAuctionId(a.id)}
                          className={`p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                            selectedAuction?.id === a.id
                              ? 'bg-blue-50/70'
                              : a.status === 'LIVE'
                                ? 'bg-rose-50/30'
                                : ''
                          }`}
                        >
                          <div className="flex gap-3">
                            <ProductArtwork product={prod} size="sm" showAuctionTag />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="line-clamp-2 text-xs font-bold text-slate-900">
                                  {prod.title}
                                </div>
                                <AuctionStatusBadge status={a.status} />
                              </div>
                              <div className="mt-1 flex items-baseline justify-between gap-2 text-xs">
                                <span className="tabular-nums font-extrabold text-[#FE2C55]">
                                  {formatYuan(a.currentPrice)}
                                </span>
                                <span className="text-[11px] text-slate-400">
                                  {a.status === 'LIVE'
                                    ? `剩 ${formatCountdown(remainingMs)}`
                                    : `${formatShortDuration(a.rule.durationSec)} · 延时${a.rule.extendSec}s`}
                                </span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
                            {a.status === 'LIVE' ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void toggleExplain(a.id)}
                                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white py-2 text-xs font-medium text-slate-700"
                                >
                                  {a.isExplaining ? '取消讲解' : '弹出讲解'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setInspectAuctionId(a.id)}
                                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#1664FF] py-2 text-xs font-semibold text-white"
                                >
                                  出价管理
                                </button>
                              </>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={!canLaunch}
                                  onClick={() => setLaunchTarget({ product: prod, rule: a.rule })}
                                  className="flex-1 inline-flex items-center justify-center gap-1 rounded-lg bg-[#1664FF] py-2 text-xs font-semibold text-white disabled:bg-slate-100 disabled:text-slate-400"
                                >
                                  <Play className="h-3.5 w-3.5" />
                                  {a.status === 'PREVIEW' ? '开始竞拍' : '再次开拍'}
                                </button>
                                {a.bidCount > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => setInspectAuctionId(a.id)}
                                    className="rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-600"
                                  >
                                    流水
                                  </button>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>

                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 bg-slate-50 text-slate-500">
                        <tr>
                          <th className="px-4 py-2.5 font-medium whitespace-nowrap">商品信息</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">竞拍规则</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">当前出价</th>
                          <th className="px-3 py-2.5 font-medium whitespace-nowrap">状态</th>
                          <th className="px-4 py-2.5 font-medium text-right whitespace-nowrap">操作</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {consoleRows.map((a) => {
                          const prod = products.find((p) => p.id === a.productId)
                          if (!prod) return null
                          const remainingMs = a.endAt ? Math.max(0, a.endAt - now) : 0
                          const canLaunch = !liveAuction && a.status !== 'LIVE'

                          return (
                            <tr
                              key={a.id}
                              onClick={() => setSelectedAuctionId(a.id)}
                              className={`cursor-pointer transition-colors ${
                                selectedAuction?.id === a.id
                                  ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-200'
                                  : a.status === 'LIVE'
                                    ? 'bg-rose-50/30 hover:bg-rose-50/50'
                                    : 'hover:bg-slate-50/80'
                              }`}
                            >
                              <td className="px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <ProductArtwork product={prod} size="xs" showAuctionTag />
                                  <div className="min-w-0 max-w-[240px] 2xl:max-w-[300px]">
                                    <div className="flex items-center gap-1.5">
                                      {a.isExplaining && (
                                        <span className="shrink-0 whitespace-nowrap rounded bg-[#FE2C55] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                                          讲解中
                                        </span>
                                      )}
                                      <span className="truncate font-semibold text-slate-900" title={prod.title}>
                                        {prod.title}
                                      </span>
                                    </div>
                                    <div className="mt-0.5 truncate text-[11px] text-slate-400">
                                      {prod.category} · {prod.visual.spec}
                                    </div>
                                  </div>
                                </div>
                              </td>

                              <td className="px-3 py-3 text-slate-600 whitespace-nowrap">
                                <div className="font-medium text-slate-800">
                                  起拍 {formatYuan(a.rule.startPrice)} ·{' '}
                                  {a.rule.incrementMode === 'RULE_BASED'
                                    ? '8档阶梯'
                                    : `+¥${a.rule.fixedIncrement}`}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-400">
                                  {formatShortDuration(a.rule.durationSec)} / 延时 {a.rule.extendSec}s
                                  {a.rule.buyoutPrice !== null && ` / 封顶 ${formatYuan(a.rule.buyoutPrice)}`}
                                </div>
                              </td>

                              <td className="px-3 py-3 whitespace-nowrap">
                                <div className="tabular-nums font-bold text-[#FE2C55]">
                                  {formatYuan(a.currentPrice)}
                                </div>
                                <div className="mt-0.5 text-[11px] text-slate-500">
                                  {a.leaderName
                                    ? `${maskUserName(a.leaderName)} · ${a.bidCount}次`
                                    : '暂无出价'}
                                </div>
                                {a.status === 'LIVE' && (a.proxyBidCount ?? 0) > 0 && (
                                  <span className="mt-1 inline-flex items-center gap-0.5 whitespace-nowrap rounded-full border border-amber-200 bg-amber-50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-700">
                                    <Flame className="h-2.5 w-2.5" />
                                    {a.proxyBidCount} 人点天灯
                                  </span>
                                )}
                              </td>

                              <td className="px-3 py-3 whitespace-nowrap">
                                <div className="flex flex-col items-start gap-1">
                                  <AuctionStatusBadge status={a.status} />
                                  {a.status === 'LIVE' && (
                                    <span className="tabular-nums text-[11px] font-bold text-rose-600">
                                      {formatCountdown(remainingMs)}
                                    </span>
                                  )}
                                </div>
                              </td>

                              <td className="px-4 py-3 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                                <div className="inline-flex items-center justify-end gap-1.5">
                                  {a.status === 'LIVE' ? (
                                    <>
                                      <button
                                        type="button"
                                        onClick={() => void toggleExplain(a.id)}
                                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                                      >
                                        {a.isExplaining ? (
                                          <>
                                            <MegaphoneOff className="h-3 w-3 shrink-0" />
                                            取消讲解
                                          </>
                                        ) : (
                                          <>
                                            <Megaphone className="h-3 w-3 shrink-0" />
                                            弹出讲解
                                          </>
                                        )}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setInspectAuctionId(a.id)}
                                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#1664FF] px-2.5 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700"
                                      >
                                        <FileText className="h-3 w-3 shrink-0" />
                                        出价管理
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <button
                                        type="button"
                                        disabled={!canLaunch}
                                        title={
                                          canLaunch
                                            ? '配置规则并开拍'
                                            : '已有商品正在竞拍中，请等待当前场次结拍'
                                        }
                                        onClick={() =>
                                          setLaunchTarget({ product: prod, rule: a.rule })
                                        }
                                        className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg bg-[#1664FF] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-blue-700 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                                      >
                                        <Play className="h-3 w-3 shrink-0" />
                                        {a.status === 'PREVIEW' ? '开始竞拍' : '再次开拍'}
                                      </button>
                                      {a.bidCount > 0 && (
                                        <button
                                          type="button"
                                          onClick={() => setInspectAuctionId(a.id)}
                                          className="inline-flex items-center whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-600 hover:border-blue-300 hover:text-[#1664FF]"
                                        >
                                          流水
                                        </button>
                                      )}
                                    </>
                                  )}
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}

          {tab === 'products' && (
            <div className="space-y-6">
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">竞拍商品库（{filteredProducts.length} / {products.length}）</h2>
                    <p className="text-xs text-slate-500">支持新增、上传实拍图、编辑、搜索筛选与删除未开拍商品</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => { setEditingProduct(null); setProductModalOpen(true) }}
                    className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#1664FF] px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
                  >
                    <Plus className="h-3.5 w-3.5 shrink-0" />
                    新建竞拍商品
                  </button>
                </div>

                {/* Search & Category Filter */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {productCategories.map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setProductCategory(cat)}
                        className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
                          productCategory === cat
                            ? 'bg-blue-50 text-[#1664FF] font-semibold'
                            : 'text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                  <div className="relative w-full sm:w-60">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                    <input
                      value={productQuery}
                      onChange={(e) => setProductQuery(e.target.value)}
                      placeholder="搜索标题 / 产地 / 规格"
                      className="w-full rounded-lg border border-slate-200 bg-slate-50 py-1.5 pl-8 pr-3 text-xs text-slate-800 focus:border-[#1664FF] focus:bg-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
                  {filteredProducts.map((prod) => (
                    <div
                      key={prod.id}
                      className="flex gap-3.5 rounded-2xl border border-slate-200 bg-white p-4"
                    >
                      <ProductArtwork product={prod} size="md" showAuctionTag />
                      <div className="min-w-0 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-start justify-between gap-2">
                            <div className="line-clamp-2 text-xs font-bold text-slate-900">
                              {prod.title}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                title="编辑商品"
                                onClick={() => {
                                  setEditingProduct(prod)
                                  setProductModalOpen(true)
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-blue-50 hover:text-[#1664FF] transition-colors"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                title="删除商品"
                                onClick={() => {
                                  if (window.confirm(`确认删除拍品「${prod.title}」吗？`)) {
                                    void deleteProduct(prod.id).catch(() => {})
                                  }
                                }}
                                className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-500 transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="mt-1 text-[11px] text-slate-500 truncate">
                            {prod.category} · {prod.visual.origin} · {prod.visual.spec}
                          </div>
                        </div>
                        <div className="mt-2 flex items-center justify-between">
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600">
                            <CheckCircle2 className="h-3 w-3" />
                            可开拍
                          </span>
                          <button
                            type="button"
                            disabled={Boolean(liveAuction)}
                            onClick={() => setLaunchTarget({ product: prod })}
                            className="whitespace-nowrap text-xs font-semibold text-[#1664FF] hover:underline disabled:text-slate-300 disabled:no-underline"
                          >
                            去开拍 →
                          </button>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </div>
          )}

          {tab === 'templates' && <RuleTemplatesTab templates={templates} />}

          {tab === 'history' && (
            <HistoryRecordsTab
              auctions={auctions}
              products={products}
              orders={orders}
              onInspectBids={(id) => setInspectAuctionId(id)}
            />
          )}
        </main>
      </div>

      <LaunchAuctionDrawer
        product={launchTarget?.product ?? null}
        initialRule={launchTarget?.rule}
        templates={templates}
        onClose={() => setLaunchTarget(null)}
        onLaunch={async (productId, rule) => {
          await launchAuction({ productId, rule })
        }}
      />

      <ProductFormModal
        open={productModalOpen}
        editingProduct={editingProduct}
        onClose={() => {
          setProductModalOpen(false)
          setEditingProduct(null)
        }}
        onSubmit={async (input, productId) => {
          if (productId) {
            await updateProduct(productId, input)
          } else {
            await createProduct(input)
          }
        }}
      />

      <BidHistoryModal
        auction={inspectAuction}
        product={inspectProduct}
        bids={inspectBids}
        order={inspectOrder}
        nowMs={now}
        onClose={() => setInspectAuctionId(null)}
        onForceEnd={async (id) => {
          await forceEndAuction(id)
        }}
      />
    </div>
  )
}

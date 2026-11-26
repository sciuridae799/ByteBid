import { create } from 'zustand'
import type {
  AuctionRule,
  AuctionSnapshot,
  BotStatus,
  CreateProductInput,
  LaunchAuctionInput,
  OrderItem,
  Product,
  WsConnectionState,
} from '@/types/auction'
import { ApiError, auctionApi, botApi, normalizeOrder, normalizeSnapshot } from '@/api/client'
import { createAuctionSocket } from '@/ws/socket'
import { makeId } from '@/utils/format'
import { useSessionStore } from '@/stores/useSessionStore'

export interface OutbidBanner {
  auctionId: string
  newLeaderName: string
  newPrice: number
  ts: number
}

export interface ToastMessage {
  id: string
  kind: 'info' | 'success' | 'warning' | 'error'
  text: string
}

interface AuctionStoreState extends AuctionSnapshot {
  initialized: boolean
  wsState: WsConnectionState
  botStatus: BotStatus
  outbidBanner: OutbidBanner | null
  winOrderModal: OrderItem | null
  extendFlashTs: number | null
  toast: ToastMessage | null

  init: () => Promise<() => void>
  refresh: () => Promise<void>
  tickSettle: () => Promise<void>
  createProduct: (input: CreateProductInput) => Promise<Product>
  launchAuction: (input: LaunchAuctionInput) => Promise<void>
  placeBid: (auctionId: string, amount: number) => Promise<boolean>
  forceEndAuction: (auctionId: string) => Promise<void>
  toggleExplain: (auctionId: string) => Promise<void>
  payOrder: (orderId: string, address?: string) => Promise<void>
  saveRuleTemplate: (name: string, description: string, rule: AuctionRule) => Promise<void>
  deleteRuleTemplate: (templateId: string) => Promise<void>
  resetDemo: () => Promise<void>
  refreshBotStatus: () => Promise<void>
  startBot: (intervalMs?: number, maxBids?: number) => Promise<void>
  stopBot: () => Promise<void>
  simulateReconnect: () => void
  dismissWinModal: () => void
  dismissOutbid: () => void
  showToast: (kind: ToastMessage['kind'], text: string) => void
}

const socket = createAuctionSocket()

function handleApiErr(
  err: unknown,
  showToast: (kind: ToastMessage['kind'], text: string) => void,
  fallback: string,
  preferRole?: 'BUYER' | 'MERCHANT',
) {
  if (err instanceof ApiError) {
    if (err.status === 401) {
      useSessionStore.getState().logout()
      useSessionStore.getState().openAuthModal({
        hint: err.message || '请先登录后再操作',
        preferRole,
      })
      showToast('warning', err.message || '请先登录后再操作')
      return
    }
    if (err.status === 403) {
      showToast('error', err.message || '权限不足')
      return
    }
    showToast('error', err.message || fallback)
    return
  }
  showToast('error', err instanceof Error ? err.message : fallback)
}

export const useAuctionStore = create<AuctionStoreState>((set, get) => ({
  products: [],
  auctions: [],
  bids: [],
  orders: [],
  templates: [],
  feed: [],
  initialized: false,
  wsState: 'connected',
  botStatus: { running: false, intervalMs: 1200, maxBids: 25, placedCount: 0 },
  outbidBanner: null,
  winOrderModal: null,
  extendFlashTs: null,
  toast: null,

  showToast: (kind, text) => {
    const id = makeId('toast')
    set({ toast: { id, kind, text } })
    window.setTimeout(() => {
      if (get().toast?.id === id) set({ toast: null })
    }, 3200)
  },

  init: async () => {
    const snapshot = await auctionApi.getSnapshot()
    set({ ...snapshot, initialized: true })

    socket.connect()
    const unsubState = socket.onStateChange((wsState) => set({ wsState }))
    const unsubEvent = socket.subscribe((event) => {
      const currentUserId = useSessionStore.getState().currentUserId

      if (event.type === 'SNAPSHOT_SYNC') {
        set({ ...normalizeSnapshot(event.snapshot) })
      } else if (event.type === 'BID_ACCEPTED') {
        if (event.bid.triggeredExtend) {
          set({ extendFlashTs: Date.now() })
        }
        if (currentUserId && event.outbidUserId === currentUserId && event.bid.userId !== currentUserId) {
          set({
            outbidBanner: {
              auctionId: event.auction.id,
              newLeaderName: event.bid.userName,
              newPrice: event.bid.amount,
              ts: Date.now(),
            },
          })
        }
      } else if (event.type === 'AUCTION_ENDED') {
        if (currentUserId && event.order && event.order.winnerUserId === currentUserId) {
          set({ winOrderModal: normalizeOrder(event.order), outbidBanner: null })
        }
      } else if (event.type === 'BOT_STATUS') {
        set({ botStatus: event.botStatus })
      }
    })

    return () => {
      unsubState()
      unsubEvent()
    }
  },

  refresh: async () => {
    const snapshot = await auctionApi.getSnapshot()
    set({ ...snapshot })
  },

  tickSettle: async () => {
    const prevLive = get().auctions.find((a) => a.status === 'LIVE')
    if (!prevLive || prevLive.endAt === null || Date.now() < prevLive.endAt) return

    const snapshot = await auctionApi.settleExpiredAuctions()
    set({ ...snapshot })

    const currentUserId = useSessionStore.getState().currentUserId
    if (!currentUserId) return
    const settledOrder = snapshot.orders.find(
      (o) => o.auctionId === prevLive.id && o.winnerUserId === currentUserId && o.status === 'PENDING_PAY',
    )
    if (settledOrder) {
      set({ winOrderModal: settledOrder, outbidBanner: null })
    }
  },

  createProduct: async (input) => {
    try {
      const product = await auctionApi.createProduct(input)
      await get().refresh()
      get().showToast('success', `已新增拍品「${product.title}」`)
      return product
    } catch (err) {
      handleApiErr(err, get().showToast, '新增拍品失败', 'MERCHANT')
      throw err
    }
  },

  launchAuction: async (input) => {
    try {
      await auctionApi.launchAuction(input)
      await get().refresh()
      set({ outbidBanner: null })
      get().showToast('success', '竞拍已开启并自动进入讲解状态')
    } catch (err) {
      handleApiErr(err, get().showToast, '开启竞拍失败', 'MERCHANT')
      throw err
    }
  },

  placeBid: async (auctionId, amount) => {
    const session = useSessionStore.getState()
    if (!session.currentUser) {
      session.openAuthModal({ hint: '请先登录买家账号后参与出价', preferRole: 'BUYER' })
      return false
    }
    if (session.currentUser.role === 'MERCHANT') {
      get().showToast('warning', '商家主播账号不能参与自己直播间竞拍，请切换买家账号')
      session.openAuthModal({ hint: '请选择任意买家账号参与抢拍', preferRole: 'BUYER' })
      return false
    }

    try {
      const res = await auctionApi.placeBid({
        auctionId,
        amount,
        requestId: makeId('req'),
      })
      await get().refresh()

      if (!res.accepted) {
        get().showToast('warning', res.reason ?? '出价未成功')
        return false
      }

      set({ outbidBanner: null })
      if (res.bid?.triggeredExtend) {
        set({ extendFlashTs: Date.now() })
      }
      if (res.order && res.order.winnerUserId === session.currentUser.id) {
        set({ winOrderModal: res.order })
        get().showToast('success', '封顶直拍成功！已为您锁定订单')
      } else {
        get().showToast('success', `出价成功！当前领先 ¥${amount.toLocaleString('zh-CN')}`)
      }
      return true
    } catch (err) {
      handleApiErr(err, get().showToast, '出价失败', 'BUYER')
      return false
    }
  },

  forceEndAuction: async (auctionId) => {
    try {
      const res = await auctionApi.forceEndAuction(auctionId)
      await get().refresh()
      if (!res.ok) {
        get().showToast('warning', res.reason ?? '暂不满足强制结拍条件')
        return
      }
      get().showToast('info', '已执行强制结拍')
      const currentUserId = useSessionStore.getState().currentUserId
      if (currentUserId && res.order && res.order.winnerUserId === currentUserId) {
        set({ winOrderModal: res.order })
      }
    } catch (err) {
      handleApiErr(err, get().showToast, '强制结拍失败', 'MERCHANT')
    }
  },

  toggleExplain: async (auctionId) => {
    try {
      await auctionApi.toggleExplain(auctionId)
      await get().refresh()
    } catch (err) {
      handleApiErr(err, get().showToast, '切换讲解状态失败', 'MERCHANT')
    }
  },

  payOrder: async (orderId, address) => {
    try {
      await auctionApi.payOrder(orderId, address)
      await get().refresh()
      set({ winOrderModal: null })
      get().showToast('success', '模拟支付成功，商家已收到履约通知')
    } catch (err) {
      handleApiErr(err, get().showToast, '支付失败', 'BUYER')
    }
  },

  saveRuleTemplate: async (name, description, rule) => {
    try {
      await auctionApi.saveRuleTemplate(name, description, rule)
      await get().refresh()
      get().showToast('success', `规则模板「${name}」已保存`)
    } catch (err) {
      handleApiErr(err, get().showToast, '保存模板失败', 'MERCHANT')
    }
  },

  deleteRuleTemplate: async (templateId) => {
    try {
      await auctionApi.deleteRuleTemplate(templateId)
      await get().refresh()
      get().showToast('info', '已删除规则模板')
    } catch (err) {
      handleApiErr(err, get().showToast, '删除模板失败', 'MERCHANT')
    }
  },

  resetDemo: async () => {
    try {
      const snapshot = await auctionApi.resetDemoData()
      set({
        ...snapshot,
        outbidBanner: null,
        winOrderModal: null,
        botStatus: { running: false, intervalMs: 1200, maxBids: 25, placedCount: 0 },
      })
      get().showToast('info', '演示数据已重置')
    } catch (err) {
      handleApiErr(err, get().showToast, '重置失败', 'MERCHANT')
    }
  },

  refreshBotStatus: async () => {
    const user = useSessionStore.getState().currentUser
    if (!user || user.role !== 'MERCHANT') return
    try {
      const botStatus = await botApi.getStatus()
      set({ botStatus })
    } catch {
      // ignore if unauthorized
    }
  },

  startBot: async (intervalMs = 1200, maxBids = 25) => {
    try {
      const botStatus = await botApi.start(intervalMs, maxBids)
      set({ botStatus })
      get().showToast('success', '已开启多买家模拟抢拍（Bot）')
    } catch (err) {
      handleApiErr(err, get().showToast, '启动模拟抢拍失败', 'MERCHANT')
    }
  },

  stopBot: async () => {
    try {
      const botStatus = await botApi.stop()
      set({ botStatus })
      get().showToast('info', '已停止模拟抢拍')
    } catch (err) {
      handleApiErr(err, get().showToast, '停止模拟抢拍失败', 'MERCHANT')
    }
  },

  simulateReconnect: () => {
    socket.simulateReconnect?.()
    window.setTimeout(() => {
      void get().refresh()
    }, 950)
  },

  dismissWinModal: () => set({ winOrderModal: null }),
  dismissOutbid: () => set({ outbidBanner: null }),
}))

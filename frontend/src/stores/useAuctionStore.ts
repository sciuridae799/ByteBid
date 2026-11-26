import { create } from 'zustand'
import type {
  AuctionRule,
  AuctionSnapshot,
  CreateProductInput,
  LaunchAuctionInput,
  OrderItem,
  Product,
  WsConnectionState,
} from '@/types/auction'
import { auctionApi, normalizeOrder, normalizeSnapshot } from '@/api/client'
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
  simulateOtherBid: (auctionId: string, rivalUser: { id: string; name: string }, amount: number) => Promise<boolean>
  forceEndAuction: (auctionId: string) => Promise<void>
  toggleExplain: (auctionId: string) => Promise<void>
  payOrder: (orderId: string, address?: string) => Promise<void>
  saveRuleTemplate: (name: string, description: string, rule: AuctionRule) => Promise<void>
  deleteRuleTemplate: (templateId: string) => Promise<void>
  resetDemo: () => Promise<void>
  simulateReconnect: () => void
  dismissWinModal: () => void
  dismissOutbid: () => void
  showToast: (kind: ToastMessage['kind'], text: string) => void
}

const socket = createAuctionSocket()

export const useAuctionStore = create<AuctionStoreState>((set, get) => ({
  products: [],
  auctions: [],
  bids: [],
  orders: [],
  templates: [],
  feed: [],
  initialized: false,
  wsState: 'connected',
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
        if (event.outbidUserId === currentUserId && event.bid.userId !== currentUserId) {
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
        if (event.order && event.order.winnerUserId === currentUserId) {
          set({ winOrderModal: normalizeOrder(event.order), outbidBanner: null })
        }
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
    const settledOrder = snapshot.orders.find(
      (o) => o.auctionId === prevLive.id && o.winnerUserId === currentUserId && o.status === 'PENDING_PAY',
    )
    if (settledOrder) {
      set({ winOrderModal: settledOrder, outbidBanner: null })
    }
  },

  createProduct: async (input) => {
    const product = await auctionApi.createProduct(input)
    await get().refresh()
    get().showToast('success', `已新增拍品「${product.title}」`)
    return product
  },

  launchAuction: async (input) => {
    try {
      await auctionApi.launchAuction(input)
      await get().refresh()
      set({ outbidBanner: null })
      get().showToast('success', '竞拍已开启并自动进入讲解状态')
    } catch (err) {
      get().showToast('error', err instanceof Error ? err.message : '开启竞拍失败')
      throw err
    }
  },

  placeBid: async (auctionId, amount) => {
    const user = useSessionStore.getState().getCurrentUser()
    const res = await auctionApi.placeBid({
      auctionId,
      userId: user.id,
      userName: user.name,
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
    if (res.order && res.order.winnerUserId === user.id) {
      set({ winOrderModal: res.order })
      get().showToast('success', '封顶直拍成功！已为您锁定订单')
    } else {
      get().showToast('success', `出价成功！当前领先 ¥${amount.toLocaleString('zh-CN')}`)
    }
    return true
  },

  simulateOtherBid: async (auctionId, rivalUser, amount) => {
    const currentUserId = useSessionStore.getState().currentUserId
    const res = await auctionApi.placeBid({
      auctionId,
      userId: rivalUser.id,
      userName: rivalUser.name,
      amount,
      requestId: makeId('req'),
    })
    await get().refresh()
    if (!res.accepted) {
      get().showToast('warning', res.reason ?? '模拟出价未成功')
      return false
    }
    if (res.bid?.triggeredExtend) {
      set({ extendFlashTs: Date.now() })
    }
    if (res.outbidUserId === currentUserId && rivalUser.id !== currentUserId) {
      set({
        outbidBanner: {
          auctionId,
          newLeaderName: rivalUser.name,
          newPrice: amount,
          ts: Date.now(),
        },
      })
    }
    return true
  },

  forceEndAuction: async (auctionId) => {
    const res = await auctionApi.forceEndAuction(auctionId)
    await get().refresh()
    if (!res.ok) {
      get().showToast('warning', res.reason ?? '暂不满足强制结拍条件')
      return
    }
    get().showToast('info', '已执行强制结拍')
    const currentUserId = useSessionStore.getState().currentUserId
    if (res.order && res.order.winnerUserId === currentUserId) {
      set({ winOrderModal: res.order })
    }
  },

  toggleExplain: async (auctionId) => {
    await auctionApi.toggleExplain(auctionId)
    await get().refresh()
  },

  payOrder: async (orderId, address) => {
    await auctionApi.payOrder(orderId, address)
    await get().refresh()
    set({ winOrderModal: null })
    get().showToast('success', '模拟支付成功，商家已收到履约通知')
  },

  saveRuleTemplate: async (name, description, rule) => {
    await auctionApi.saveRuleTemplate(name, description, rule)
    await get().refresh()
    get().showToast('success', `规则模板「${name}」已保存`)
  },

  deleteRuleTemplate: async (templateId) => {
    await auctionApi.deleteRuleTemplate(templateId)
    await get().refresh()
    get().showToast('info', '已删除规则模板')
  },

  resetDemo: async () => {
    const snapshot = await auctionApi.resetDemoData()
    set({ ...snapshot, outbidBanner: null, winOrderModal: null })
    get().showToast('info', '演示数据已重置')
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

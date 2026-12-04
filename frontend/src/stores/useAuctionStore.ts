import { create } from 'zustand'
import type {
  AuctionRule,
  AuctionSnapshot,
  BotStatus,
  CreateProductInput,
  LaunchAuctionInput,
  OrderItem,
  Product,
  ProxyBidItem,
  WsConnectionState,
} from '@/types/auction'
import {
  ApiError,
  auctionApi,
  botApi,
  normalizeAuction,
  normalizeOrder,
  normalizeSnapshot,
} from '@/api/client'
import { createAuctionSocket } from '@/ws/socket'
import { makeId } from '@/utils/format'
import { useSessionStore } from '@/stores/useSessionStore'

export interface OutbidBanner {
  auctionId: string
  newLeaderName: string
  newPrice: number
  isAutoBid?: boolean
  ts: number
}

export interface SkyLampExhaustedBanner {
  auctionId: string
  currentPrice: number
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
  myProxyBids: Record<string, ProxyBidItem | null>
  skyLampExhaustedBanner: SkyLampExhaustedBanner | null
  winOrderModal: OrderItem | null
  extendFlashTs: number | null
  toast: ToastMessage | null

  init: () => Promise<() => void>
  refresh: () => Promise<void>
  refreshProductsAndAuctions: () => Promise<void>
  refreshTemplates: () => Promise<void>
  refreshAuctionsAndOrders: () => Promise<void>
  refreshFeed: () => Promise<void>
  tickSettle: () => Promise<void>

  createProduct: (input: CreateProductInput) => Promise<Product>
  updateProduct: (productId: string, input: CreateProductInput) => Promise<Product>
  deleteProduct: (productId: string) => Promise<void>

  saveRuleTemplate: (name: string, description: string, rule: AuctionRule) => Promise<void>
  updateRuleTemplate: (templateId: string, name: string, description: string, rule: AuctionRule) => Promise<void>
  deleteRuleTemplate: (templateId: string) => Promise<void>

  launchAuction: (input: LaunchAuctionInput) => Promise<void>
  placeBid: (auctionId: string, amount: number) => Promise<boolean>
  fetchMyProxyBid: (auctionId: string) => Promise<void>
  setProxyBid: (auctionId: string, maxPrice: number) => Promise<boolean>
  cancelProxyBid: (auctionId: string) => Promise<boolean>
  clearMyProxyBids: () => void
  dismissSkyLampExhausted: () => void
  forceEndAuction: (auctionId: string) => Promise<void>
  toggleExplain: (auctionId: string) => Promise<void>
  payOrder: (orderId: string, address?: string) => Promise<void>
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
  myProxyBids: {},
  skyLampExhaustedBanner: null,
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

  refresh: async () => {
    const [products, auctions, bids, orders, templates, feed] = await Promise.all([
      auctionApi.listProducts(),
      auctionApi.listAuctions(),
      auctionApi.listBids(undefined, 120),
      auctionApi.listOrders(),
      auctionApi.listRuleTemplates(),
      auctionApi.listFeed(),
    ])
    set({ products, auctions, bids, orders, templates, feed, initialized: true })
  },

  refreshProductsAndAuctions: async () => {
    const [products, auctions] = await Promise.all([
      auctionApi.listProducts(),
      auctionApi.listAuctions(),
    ])
    set({ products, auctions })
  },

  refreshTemplates: async () => {
    const templates = await auctionApi.listRuleTemplates()
    set({ templates })
  },

  refreshAuctionsAndOrders: async () => {
    const [auctions, orders, feed] = await Promise.all([
      auctionApi.listAuctions(),
      auctionApi.listOrders(),
      auctionApi.listFeed(),
    ])
    set({ auctions, orders, feed })
  },

  refreshFeed: async () => {
    const feed = await auctionApi.listFeed()
    set({ feed })
  },

  init: async () => {
    await get().refresh()

    socket.connect()
    const unsubState = socket.onStateChange((wsState) => set({ wsState }))
    const unsubEvent = socket.subscribe((event) => {
      const currentUserId = useSessionStore.getState().currentUserId

      if (event.type === 'SNAPSHOT_SYNC') {
        set({ ...normalizeSnapshot(event.snapshot) })
      } else if (event.type === 'PRODUCTS_UPDATED') {
        void get().refreshProductsAndAuctions()
      } else if (event.type === 'TEMPLATES_UPDATED') {
        void get().refreshTemplates()
      } else if (event.type === 'DEMO_RESET') {
        set({ outbidBanner: null, winOrderModal: null, myProxyBids: {}, skyLampExhaustedBanner: null })
        void get().refresh()
      } else if (event.type === 'AUCTION_STARTED' || event.type === 'AUCTION_UPDATED') {
        const updated = normalizeAuction(event.auction)
        set((s) => {
          const exists = s.auctions.some((a) => a.id === updated.id)
          const auctions = exists
            ? s.auctions.map((a) => (a.id === updated.id ? updated : a))
            : [updated, ...s.auctions]
          return { auctions }
        })
        if (event.type === 'AUCTION_STARTED') {
          void get().refreshFeed()
        }
      } else if (event.type === 'BID_ACCEPTED') {
        const updated = normalizeAuction(event.auction)
        set((s) => {
          const exists = s.bids.some((b) => b.id === event.bid.id)
          const bids = exists ? s.bids : [event.bid, ...s.bids].slice(0, 120)
          const auctions = s.auctions.map((a) => (a.id === updated.id ? updated : a))
          return { bids, auctions }
        })
        if (event.bid.triggeredExtend) {
          set({ extendFlashTs: Date.now() })
        }
        if (currentUserId && event.bid.isAutoBid && event.bid.userId === currentUserId) {
          void get().fetchMyProxyBid(event.auction.id)
        }
        if (currentUserId && event.outbidUserId === currentUserId && event.bid.userId !== currentUserId) {
          set({
            outbidBanner: {
              auctionId: event.auction.id,
              newLeaderName: event.bid.userName,
              newPrice: event.bid.amount,
              isAutoBid: Boolean(event.bid.isAutoBid),
              ts: Date.now(),
            },
          })
        }
        void get().refreshFeed()
      } else if (event.type === 'AUCTION_ENDED') {
        const updated = normalizeAuction(event.auction)
        const order = event.order ? normalizeOrder(event.order) : undefined
        set((s) => {
          const auctions = s.auctions.map((a) => (a.id === updated.id ? updated : a))
          const orders = order
            ? s.orders.some((o) => o.id === order.id)
              ? s.orders.map((o) => (o.id === order.id ? order : o))
              : [order, ...s.orders]
            : s.orders
          return { auctions, orders }
        })
        set((s) => {
          const prev = s.myProxyBids[updated.id]
          if (!prev || prev.status !== 'ACTIVE') return s
          return { myProxyBids: { ...s.myProxyBids, [updated.id]: { ...prev, status: 'ENDED' } } }
        })
        if (currentUserId && order && order.winnerUserId === currentUserId) {
          set({ winOrderModal: order, outbidBanner: null })
        }
        void get().refreshFeed()
      } else if (event.type === 'ORDER_PAID') {
        const paid = normalizeOrder(event.order)
        set((s) => ({
          orders: s.orders.map((o) => (o.id === paid.id ? paid : o)),
        }))
      } else if (event.type === 'ORDER_CANCELLED') {
        const cancelled = new Set(event.orderIds)
        set((s) => ({
          orders: s.orders.map((o) => (cancelled.has(o.id) ? { ...o, status: 'CANCELLED' } : o)),
          winOrderModal: s.winOrderModal && cancelled.has(s.winOrderModal.id) ? null : s.winOrderModal,
        }))
      } else if (event.type === 'BOT_STATUS') {
        set({ botStatus: event.botStatus })
      } else if (event.type === 'SKY_LAMP_EXHAUSTED') {
        if (currentUserId && event.userIds.includes(currentUserId)) {
          set((s) => {
            const prev = s.myProxyBids[event.auctionId]
            return {
              myProxyBids: prev
                ? { ...s.myProxyBids, [event.auctionId]: { ...prev, status: 'EXHAUSTED' } }
                : s.myProxyBids,
              skyLampExhaustedBanner: {
                auctionId: event.auctionId,
                currentPrice: event.currentPrice,
                ts: Date.now(),
              },
            }
          })
          get().showToast('warning', `您的点天灯上限已被超越（当前 ¥${event.currentPrice.toLocaleString('zh-CN')}），可提高上限`)
        }
      }
    })

    return () => {
      unsubState()
      unsubEvent()
    }
  },

  tickSettle: async () => {
    const prevLive = get().auctions.find((a) => a.status === 'LIVE')
    if (!prevLive || prevLive.endAt === null || Date.now() < prevLive.endAt + 600) return

    await get().refreshAuctionsAndOrders()
    const currentUserId = useSessionStore.getState().currentUserId
    if (!currentUserId) return
    const settledOrder = get().orders.find(
      (o) => o.auctionId === prevLive.id && o.winnerUserId === currentUserId && o.status === 'PENDING_PAY',
    )
    if (settledOrder && get().winOrderModal?.id !== settledOrder.id) {
      set({ winOrderModal: settledOrder, outbidBanner: null })
    }
  },

  createProduct: async (input) => {
    try {
      const product = await auctionApi.createProduct(input)
      await get().refreshProductsAndAuctions()
      get().showToast('success', `已新增拍品「${product.title}」`)
      return product
    } catch (err) {
      handleApiErr(err, get().showToast, '新增拍品失败', 'MERCHANT')
      throw err
    }
  },

  updateProduct: async (productId, input) => {
    try {
      const product = await auctionApi.updateProduct(productId, input)
      await get().refreshProductsAndAuctions()
      get().showToast('success', `已更新拍品「${product.title}」`)
      return product
    } catch (err) {
      handleApiErr(err, get().showToast, '更新拍品失败', 'MERCHANT')
      throw err
    }
  },

  deleteProduct: async (productId) => {
    try {
      await auctionApi.deleteProduct(productId)
      await get().refreshProductsAndAuctions()
      get().showToast('info', '已删除拍品')
    } catch (err) {
      handleApiErr(err, get().showToast, '删除拍品失败', 'MERCHANT')
      throw err
    }
  },

  saveRuleTemplate: async (name, description, rule) => {
    try {
      await auctionApi.saveRuleTemplate(name, description, rule)
      await get().refreshTemplates()
      get().showToast('success', `规则模板「${name}」已保存`)
    } catch (err) {
      handleApiErr(err, get().showToast, '保存模板失败', 'MERCHANT')
      throw err
    }
  },

  updateRuleTemplate: async (templateId, name, description, rule) => {
    try {
      await auctionApi.updateRuleTemplate(templateId, name, description, rule)
      await get().refreshTemplates()
      get().showToast('success', `规则模板「${name}」已更新`)
    } catch (err) {
      handleApiErr(err, get().showToast, '更新模板失败', 'MERCHANT')
      throw err
    }
  },

  deleteRuleTemplate: async (templateId) => {
    try {
      await auctionApi.deleteRuleTemplate(templateId)
      await get().refreshTemplates()
      get().showToast('info', '已删除规则模板')
    } catch (err) {
      handleApiErr(err, get().showToast, '删除模板失败', 'MERCHANT')
    }
  },

  launchAuction: async (input) => {
    try {
      await auctionApi.launchAuction(input)
      await get().refreshAuctionsAndOrders()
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

      if (!res.accepted) {
        get().showToast('warning', res.reason ?? '出价未成功')
        return false
      }

      set((s) => {
        const nextAuctions = res.auction
          ? s.auctions.map((a) => (a.id === res.auction!.id ? res.auction! : a))
          : s.auctions
        const incoming = [res.autoBid, res.bid].filter((x): x is NonNullable<typeof x> => Boolean(x))
        const existingIds = new Set(s.bids.map((b) => b.id))
        const fresh = incoming.filter((b) => !existingIds.has(b.id))
        const nextBids = fresh.length > 0 ? [...fresh, ...s.bids].slice(0, 120) : s.bids
        const nextOrders =
          res.order && !s.orders.some((o) => o.id === res.order!.id)
            ? [res.order, ...s.orders]
            : s.orders
        return {
          auctions: nextAuctions,
          bids: nextBids,
          orders: nextOrders,
          outbidBanner: res.autoBid
            ? {
                auctionId,
                newLeaderName: res.autoBid.userName,
                newPrice: res.autoBid.amount,
                isAutoBid: true,
                ts: Date.now(),
              }
            : null,
        }
      })

      if (res.bid?.triggeredExtend || res.autoBid?.triggeredExtend) {
        set({ extendFlashTs: Date.now() })
      }
      if (res.order && res.order.winnerUserId === session.currentUser.id) {
        set({ winOrderModal: res.order })
        get().showToast('success', '封顶直拍成功！已为您锁定订单')
      } else if (res.autoBid) {
        get().showToast(
          'warning',
          `已出价 ¥${amount.toLocaleString('zh-CN')}，对方天灯自动加价至 ¥${res.autoBid.amount.toLocaleString('zh-CN')} 领先`,
        )
      } else {
        get().showToast('success', `出价成功！当前领先 ¥${amount.toLocaleString('zh-CN')}`)
      }
      void get().refreshFeed()
      return true
    } catch (err) {
      handleApiErr(err, get().showToast, '出价失败', 'BUYER')
      return false
    }
  },

  fetchMyProxyBid: async (auctionId) => {
    const user = useSessionStore.getState().currentUser
    if (!user || user.role !== 'BUYER') {
      set((s) => ({ myProxyBids: { ...s.myProxyBids, [auctionId]: null } }))
      return
    }
    try {
      const item = await auctionApi.getMyProxyBid(auctionId)
      set((s) => ({ myProxyBids: { ...s.myProxyBids, [auctionId]: item } }))
    } catch {
      // ignore when unauthenticated
    }
  },

  setProxyBid: async (auctionId, maxPrice) => {
    const session = useSessionStore.getState()
    if (!session.currentUser) {
      session.openAuthModal({ hint: '请先登录买家账号后开启点天灯', preferRole: 'BUYER' })
      return false
    }
    if (session.currentUser.role === 'MERCHANT') {
      get().showToast('warning', '商家主播账号不能参与点天灯，请切换买家账号')
      session.openAuthModal({ hint: '请选择任意买家账号参与抢拍', preferRole: 'BUYER' })
      return false
    }

    try {
      const res = await auctionApi.setProxyBid(auctionId, Math.floor(maxPrice), makeId('pxy'))
      if (!res.ok) {
        get().showToast('warning', res.reason ?? '设置点天灯失败')
        return false
      }

      set((s) => {
        const nextAuctions = res.auction
          ? s.auctions.map((a) => (a.id === res.auction!.id ? res.auction! : a))
          : s.auctions
        const emitted = [...(res.bids ?? [])].reverse()
        const existingIds = new Set(s.bids.map((b) => b.id))
        const fresh = emitted.filter((b) => !existingIds.has(b.id))
        const nextBids = fresh.length > 0 ? [...fresh, ...s.bids].slice(0, 120) : s.bids
        const nextOrders =
          res.order && !s.orders.some((o) => o.id === res.order!.id)
            ? [res.order, ...s.orders]
            : s.orders
        const nextProxyMap = {
          ...s.myProxyBids,
          [auctionId]: res.proxyBid ?? null,
        }
        const lost = res.proxyBid?.status === 'EXHAUSTED'
        return {
          auctions: nextAuctions,
          bids: nextBids,
          orders: nextOrders,
          myProxyBids: nextProxyMap,
          skyLampExhaustedBanner: lost && res.auction
            ? { auctionId, currentPrice: res.auction.currentPrice, ts: Date.now() }
            : null,
          outbidBanner: lost ? s.outbidBanner : null,
        }
      })

      if ((res.bids ?? []).some((b) => b.triggeredExtend)) {
        set({ extendFlashTs: Date.now() })
      }
      if (res.order && res.order.winnerUserId === session.currentUser.id) {
        set({ winOrderModal: res.order })
        get().showToast('success', '天灯自动出价已达封顶，成功锁定订单！')
      } else if (res.proxyBid?.status === 'EXHAUSTED') {
        get().showToast('warning', res.reason ?? '对方天灯上限更高，当前未领先')
      } else {
        get().showToast('success', `点天灯已开启 · 最高上限 ¥${Math.floor(maxPrice).toLocaleString('zh-CN')}`)
      }
      void get().refreshFeed()
      return true
    } catch (err) {
      handleApiErr(err, get().showToast, '设置点天灯失败', 'BUYER')
      return false
    }
  },

  cancelProxyBid: async (auctionId) => {
    try {
      const res = await auctionApi.cancelProxyBid(auctionId)
      if (!res.ok) {
        get().showToast('warning', res.reason ?? '取消失败')
        return false
      }
      set((s) => ({
        auctions: res.auction
          ? s.auctions.map((a) => (a.id === res.auction!.id ? res.auction! : a))
          : s.auctions,
        myProxyBids: {
          ...s.myProxyBids,
          [auctionId]: s.myProxyBids[auctionId]
            ? { ...s.myProxyBids[auctionId]!, status: 'CANCELLED' }
            : null,
        },
      }))
      get().showToast('info', '已取消点天灯自动跟拍（已出价记录不受影响）')
      return true
    } catch (err) {
      handleApiErr(err, get().showToast, '取消点天灯失败', 'BUYER')
      return false
    }
  },

  clearMyProxyBids: () => set({ myProxyBids: {}, skyLampExhaustedBanner: null }),
  dismissSkyLampExhausted: () => set({ skyLampExhaustedBanner: null }),

  forceEndAuction: async (auctionId) => {
    try {
      const res = await auctionApi.forceEndAuction(auctionId)
      await get().refreshAuctionsAndOrders()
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
      const updated = await auctionApi.toggleExplain(auctionId)
      set((s) => ({
        auctions: s.auctions.map((a) => (a.id === updated.id ? updated : a)),
      }))
    } catch (err) {
      handleApiErr(err, get().showToast, '切换讲解状态失败', 'MERCHANT')
    }
  },

  payOrder: async (orderId, address) => {
    try {
      const paid = await auctionApi.payOrder(orderId, address)
      set((s) => ({
        orders: s.orders.map((o) => (o.id === paid.id ? paid : o)),
        winOrderModal: null,
      }))
      get().showToast('success', '支付成功，商家将尽快为您安排发货')
    } catch (err) {
      handleApiErr(err, get().showToast, '支付失败', 'BUYER')
    }
  },

  resetDemo: async () => {
    try {
      await auctionApi.resetDemoData()
      await get().refresh()
      set({
        outbidBanner: null,
        winOrderModal: null,
        botStatus: { running: false, intervalMs: 1200, maxBids: 25, placedCount: 0 },
      })
      get().showToast('info', '已恢复默认场次数据')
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
      get().showToast('success', '已开启竞拍预演')
    } catch (err) {
      handleApiErr(err, get().showToast, '开启预演失败', 'MERCHANT')
    }
  },

  stopBot: async () => {
    try {
      const botStatus = await botApi.stop()
      set({ botStatus })
      get().showToast('info', '已停止竞拍预演')
    } catch (err) {
      handleApiErr(err, get().showToast, '停止预演失败', 'MERCHANT')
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

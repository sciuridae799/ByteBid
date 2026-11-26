import type {
  AuthUser,
  AuctionRule,
  BotStatus,
  UserRole,
  AuctionSession,
  AuctionSnapshot,
  BidRecord,
  CreateProductInput,
  LaunchAuctionInput,
  LiveFeedEvent,
  OrderItem,
  PlaceBidInput,
  PlaceBidResult,
  Product,
  RuleTemplate,
} from '@/types/auction'
import { createInitialSnapshot, MOTIF_PRESETS } from '@/api/mockSeed'
import { localBroadcastSocket } from '@/ws/socket'
import { formatYuan, makeId, maskUserName } from '@/utils/format'
import { checkForceEndEligibility, getNextMinBid } from '@/utils/pricing'

export interface AuctionApi {
  getSnapshot(): Promise<AuctionSnapshot>
  createProduct(input: CreateProductInput): Promise<Product>
  launchAuction(input: LaunchAuctionInput): Promise<AuctionSession>
  placeBid(input: PlaceBidInput): Promise<PlaceBidResult>
  forceEndAuction(auctionId: string): Promise<{ ok: boolean; reason?: string; auction?: AuctionSession; order?: OrderItem }>
  toggleExplain(auctionId: string): Promise<AuctionSession>
  settleExpiredAuctions(): Promise<AuctionSnapshot>
  payOrder(orderId: string, address?: string): Promise<OrderItem>
  saveRuleTemplate(name: string, description: string, rule: AuctionRule): Promise<RuleTemplate>
  deleteRuleTemplate(templateId: string): Promise<void>
  resetDemoData(): Promise<AuctionSnapshot>
}

const STORAGE_KEY = 'bytebid_snapshot_v1'

class LocalMockAuctionApi implements AuctionApi {
  private handledRequests = new Set<string>()

  private load(): AuctionSnapshot {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY)
      if (raw) {
        return JSON.parse(raw) as AuctionSnapshot
      }
    } catch {
      // Fallback to fresh seed
    }
    const seed = createInitialSnapshot()
    this.save(seed, false)
    return seed
  }

  private save(snapshot: AuctionSnapshot, notify = true): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot))
    } catch {
      // Ignore storage quota errors
    }
    if (notify) {
      localBroadcastSocket.broadcast({ type: 'SNAPSHOT_SYNC', snapshot })
    }
  }

  private pushFeed(snapshot: AuctionSnapshot, event: Omit<LiveFeedEvent, 'id' | 'createdAt'>): void {
    snapshot.feed = [
      { ...event, id: makeId('feed'), createdAt: Date.now() },
      ...snapshot.feed,
    ].slice(0, 40)
  }

  private finalizeAuction(
    snapshot: AuctionSnapshot,
    auction: AuctionSession,
    reason: 'TIMEOUT' | 'BUYOUT' | 'FORCE_END',
    now: number,
  ): OrderItem | undefined {
    auction.endedAt = now
    auction.endReason = reason
    auction.isExplaining = false

    const product = snapshot.products.find((p) => p.id === auction.productId)
    const productTitle = product?.title ?? '竞拍商品'

    if (auction.bidCount > 0 && auction.leaderUserId && auction.leaderName) {
      auction.status = 'SOLD'
      const order: OrderItem = {
        id: makeId('ord'),
        auctionId: auction.id,
        productId: auction.productId,
        productTitle,
        winnerUserId: auction.leaderUserId,
        winnerName: auction.leaderName,
        finalPrice: auction.currentPrice,
        status: 'PENDING_PAY',
        payDeadlineAt: now + auction.rule.payWindowSec * 1000,
        paidAt: null,
        createdAt: now,
        address: `北京市朝阳区抖音电商园 · ${auction.leaderName} 139****8801`,
      }
      snapshot.orders = [order, ...snapshot.orders]
      this.pushFeed(snapshot, {
        auctionId: auction.id,
        type: 'SOLD',
        text: `${maskUserName(auction.leaderName)} ${reason === 'BUYOUT' ? '封顶直拍' : '成功中拍'}「${productTitle}」`,
        highlight: formatYuan(auction.currentPrice),
      })
      return order
    }

    auction.status = 'UNSOLD'
    this.pushFeed(snapshot, {
      auctionId: auction.id,
      type: 'UNSOLD',
      text: `「${productTitle}」无人出价，本场已流拍`,
    })
    return undefined
  }

  async getSnapshot(): Promise<AuctionSnapshot> {
    return this.settleExpiredAuctions()
  }

  async createProduct(input: CreateProductInput): Promise<Product> {
    const snapshot = this.load()
    const preset = MOTIF_PRESETS[input.motif]
    const product: Product = {
      id: makeId('prod'),
      title: input.title.trim(),
      subtitle: input.subtitle.trim() || '一物一拍 · 品质溯源保障',
      category: input.category,
      serviceTags: input.serviceTags.length > 0 ? input.serviceTags : ['默认包邮', '一物一拍'],
      visual: {
        gradient: preset.gradient,
        accent: preset.accent,
        badge: preset.badge,
        motif: input.motif,
        origin: input.origin.trim() || '源头产地直发',
        spec: input.spec.trim() || '精选单品',
      },
      createdAt: Date.now(),
    }

    const previewAuction: AuctionSession = {
      id: makeId('auc'),
      productId: product.id,
      status: 'PREVIEW',
      isExplaining: false,
      rule: {
        startPrice: 99,
        incrementMode: 'RULE_BASED',
        fixedIncrement: 20,
        buyoutPrice: null,
        durationSec: 180,
        extendSec: 10,
        payWindowSec: 86400,
      },
      currentPrice: 99,
      bidCount: 0,
      viewerCount: 38,
      leaderUserId: null,
      leaderName: null,
      startedAt: null,
      endAt: null,
      endedAt: null,
      endReason: null,
      extendedCount: 0,
      version: 0,
    }

    snapshot.products = [product, ...snapshot.products]
    snapshot.auctions = [previewAuction, ...snapshot.auctions]
    this.save(snapshot)
    return product
  }

  async launchAuction(input: LaunchAuctionInput): Promise<AuctionSession> {
    const snapshot = this.load()
    const active = snapshot.auctions.find((a) => a.status === 'LIVE')
    if (active) {
      throw new Error('直播间同一时刻仅支持 1 件商品在拍，请等待当前场次结拍')
    }

    const now = Date.now()
    const product = snapshot.products.find((p) => p.id === input.productId)
    if (!product) throw new Error('商品不存在')

    // Reuse existing PREVIEW session for this product if present, otherwise create a new round
    let session = snapshot.auctions.find(
      (a) => a.productId === input.productId && a.status === 'PREVIEW',
    )

    // Clear explaining on other items
    snapshot.auctions.forEach((a) => {
      a.isExplaining = false
    })

    if (!session) {
      session = {
        id: makeId('auc'),
        productId: input.productId,
        status: 'LIVE',
        isExplaining: true,
        rule: input.rule,
        currentPrice: input.rule.startPrice,
        bidCount: 0,
        viewerCount: 120 + Math.floor(Math.random() * 80),
        leaderUserId: null,
        leaderName: null,
        startedAt: now,
        endAt: now + input.rule.durationSec * 1000,
        endedAt: null,
        endReason: null,
        extendedCount: 0,
        version: 1,
      }
      snapshot.auctions = [session, ...snapshot.auctions]
    } else {
      session.status = 'LIVE'
      session.isExplaining = true
      session.rule = { ...input.rule }
      session.currentPrice = input.rule.startPrice
      session.bidCount = 0
      session.leaderUserId = null
      session.leaderName = null
      session.startedAt = now
      session.endAt = now + input.rule.durationSec * 1000
      session.endedAt = null
      session.endReason = null
      session.extendedCount = 0
      session.version += 1
      // Move active session to top
      snapshot.auctions = [session, ...snapshot.auctions.filter((a) => a.id !== session!.id)]
    }

    this.pushFeed(snapshot, {
      auctionId: session.id,
      type: 'START',
      text: `主播已开拍「${product.title}」，起拍价`,
      highlight: formatYuan(input.rule.startPrice),
    })

    this.save(snapshot)
    localBroadcastSocket.broadcast({ type: 'AUCTION_STARTED', auction: session })
    return session
  }

  async placeBid(input: PlaceBidInput): Promise<PlaceBidResult> {
    if (this.handledRequests.has(input.requestId)) {
      return { accepted: false, reason: '重复提交，已幂等拦截' }
    }

    const snapshot = this.load()
    const now = Date.now()
    const auction = snapshot.auctions.find((a) => a.id === input.auctionId)
    if (!auction) return { accepted: false, reason: '竞拍场次不存在' }
    if (auction.status !== 'LIVE' || (auction.endAt !== null && now >= auction.endAt)) {
      return { accepted: false, reason: '本场竞拍已结束' }
    }
    const actorId = input.userId ?? 'u_lin'
    const actorName = input.userName ?? '林晓微'
    if (auction.leaderUserId === actorId) {
      return { accepted: false, reason: '您当前已是最高领先者，无需连续给自己加价' }
    }

    const minBid = getNextMinBid(auction)
    if (input.amount < minBid) {
      return { accepted: false, reason: `当前最低有效出价为 ${formatYuan(minBid)}` }
    }
    if (auction.rule.buyoutPrice !== null && input.amount > auction.rule.buyoutPrice) {
      return { accepted: false, reason: `出价不能超过封顶价 ${formatYuan(auction.rule.buyoutPrice)}` }
    }

    this.handledRequests.add(input.requestId)

    const outbidUserId = auction.leaderUserId
    const isBuyout = auction.rule.buyoutPrice !== null && input.amount >= auction.rule.buyoutPrice
    let triggeredExtend = false

    // Anti-sniping extension: bid placed within last extendSec seconds
    if (!isBuyout && auction.rule.extendSec > 0 && auction.endAt !== null) {
      const remainingMs = auction.endAt - now
      if (remainingMs <= auction.rule.extendSec * 1000) {
        auction.endAt = now + auction.rule.extendSec * 1000
        auction.extendedCount += 1
        triggeredExtend = true
      }
    }

    auction.currentPrice = input.amount
    auction.bidCount += 1
    auction.viewerCount += 1
    auction.leaderUserId = actorId
    auction.leaderName = actorName
    auction.version += 1

    const bid: BidRecord = {
      id: makeId('bid'),
      auctionId: auction.id,
      userId: actorId,
      userName: actorName,
      amount: input.amount,
      isBuyout,
      triggeredExtend,
      createdAt: now,
    }

    snapshot.bids = [bid, ...snapshot.bids]

    this.pushFeed(snapshot, {
      auctionId: auction.id,
      type: 'BID',
      text: `${maskUserName(actorName)} 出价`,
      highlight: formatYuan(input.amount),
    })

    if (triggeredExtend) {
      this.pushFeed(snapshot, {
        auctionId: auction.id,
        type: 'EXTEND',
        text: `末段抢拍触发防狙击延时`,
        highlight: `+${auction.rule.extendSec}s`,
      })
    }

    let order: OrderItem | undefined
    if (isBuyout) {
      order = this.finalizeAuction(snapshot, auction, 'BUYOUT', now)
    }

    this.save(snapshot)
    localBroadcastSocket.broadcast({
      type: 'BID_ACCEPTED',
      bid,
      auction,
      outbidUserId,
    })
    if (order) {
      localBroadcastSocket.broadcast({ type: 'AUCTION_ENDED', auction, order })
    }

    return { accepted: true, bid, auction, order, outbidUserId, outbidAmount: input.amount }
  }

  async forceEndAuction(auctionId: string) {
    const snapshot = this.load()
    const now = Date.now()
    const auction = snapshot.auctions.find((a) => a.id === auctionId)
    if (!auction) return { ok: false, reason: '场次不存在' }

    const check = checkForceEndEligibility(auction, now)
    if (!check.allowed) {
      return { ok: false, reason: check.reason }
    }

    const order = this.finalizeAuction(snapshot, auction, 'FORCE_END', now)
    this.save(snapshot)
    localBroadcastSocket.broadcast({ type: 'AUCTION_ENDED', auction, order })
    return { ok: true, auction, order }
  }

  async toggleExplain(auctionId: string): Promise<AuctionSession> {
    const snapshot = this.load()
    const auction = snapshot.auctions.find((a) => a.id === auctionId)
    if (!auction) throw new Error('场次不存在')
    auction.isExplaining = !auction.isExplaining
    this.save(snapshot)
    return auction
  }

  async settleExpiredAuctions(): Promise<AuctionSnapshot> {
    const snapshot = this.load()
    const now = Date.now()
    let changed = false

    for (const auction of snapshot.auctions) {
      if (auction.status === 'LIVE' && auction.endAt !== null && now >= auction.endAt) {
        const order = this.finalizeAuction(snapshot, auction, 'TIMEOUT', now)
        localBroadcastSocket.broadcast({ type: 'AUCTION_ENDED', auction, order })
        changed = true
      }
    }

    if (changed) {
      this.save(snapshot)
    }
    return snapshot
  }

  async payOrder(orderId: string, address?: string): Promise<OrderItem> {
    const snapshot = this.load()
    const order = snapshot.orders.find((o) => o.id === orderId)
    if (!order) throw new Error('订单不存在')
    if (order.status !== 'PENDING_PAY') return order

    order.status = 'PAID'
    order.paidAt = Date.now()
    if (address && address.trim()) {
      order.address = address.trim()
    }
    this.save(snapshot)
    localBroadcastSocket.broadcast({ type: 'ORDER_PAID', order })
    return order
  }

  async saveRuleTemplate(
    name: string,
    description: string,
    rule: AuctionRule,
  ): Promise<RuleTemplate> {
    const snapshot = this.load()
    const tpl: RuleTemplate = {
      id: makeId('tpl'),
      name: name.trim(),
      description: description.trim() || '自定义竞拍规则模板',
      rule: { ...rule },
    }
    snapshot.templates = [tpl, ...snapshot.templates]
    this.save(snapshot)
    return tpl
  }

  async deleteRuleTemplate(templateId: string): Promise<void> {
    const snapshot = this.load()
    snapshot.templates = snapshot.templates.filter((t) => t.id !== templateId)
    this.save(snapshot)
  }

  async resetDemoData(): Promise<AuctionSnapshot> {
    const seed = createInitialSnapshot()
    this.save(seed)
    return seed
  }
}

/**
 * 生产 HTTP API 客户端骨架（后续对接 Go Hertz /api/v1/...）：
 * 保持与 LocalMockAuctionApi 完全一致的接口契约，组件层零修改。
 */
export const AUTH_STORAGE_KEY = 'bytebid_auth_session_v1'

export function getStoredToken(): string | null {
  try {
    const raw = sessionStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: string }
    return parsed.token ?? null
  } catch {
    return null
  }
}

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken()
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(init?.headers ? (init.headers as Record<string, string>) : {}),
  }
  const res = await fetch(url, {
    ...init,
    headers,
  })
  if (!res.ok) {
    const body = (await res.text()).trim()
    throw new ApiError(res.status, body || `HTTP ${res.status}`)
  }
  return (await res.json()) as T
}

export function normalizeAuction(a: AuctionSession): AuctionSession {
  return {
    ...a,
    isExplaining: Boolean(a.isExplaining),
    leaderUserId: a.leaderUserId ?? null,
    leaderName: a.leaderName ?? null,
    startedAt: a.startedAt ?? null,
    endAt: a.endAt ?? null,
    endedAt: a.endedAt ?? null,
    endReason: a.endReason ?? null,
    rule: {
      ...a.rule,
      buyoutPrice: a.rule?.buyoutPrice ?? null,
    },
  }
}

export function normalizeOrder(o: OrderItem): OrderItem {
  return {
    ...o,
    paidAt: o.paidAt ?? null,
  }
}

export function normalizeSnapshot(snap: AuctionSnapshot): AuctionSnapshot {
  return {
    products: (snap.products ?? []).map((p) => ({
      ...p,
      serviceTags: p.serviceTags ?? [],
    })),
    auctions: (snap.auctions ?? []).map(normalizeAuction),
    bids: snap.bids ?? [],
    orders: (snap.orders ?? []).map(normalizeOrder),
    templates: (snap.templates ?? []).map((t) => ({
      ...t,
      rule: { ...t.rule, buyoutPrice: t.rule?.buyoutPrice ?? null },
    })),
    feed: snap.feed ?? [],
  }
}

export const authApi = {
  listDemoAccounts: async (): Promise<AuthUser[]> => {
    const res = await requestJson<{ accounts: AuthUser[] }>('/api/v1/auth/demo-accounts')
    return res.accounts ?? []
  },
  login: (username: string, password: string) =>
    requestJson<{ token: string; user: AuthUser }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    }),
  register: (input: { username: string; password: string; name: string; role?: UserRole }) =>
    requestJson<{ token: string; user: AuthUser }>('/api/v1/auth/register', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  quickLogin: (userId: string) =>
    requestJson<{ token: string; user: AuthUser }>('/api/v1/auth/quick-login', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),
  getMe: () => requestJson<AuthUser>('/api/v1/auth/me'),
}

export const botApi = {
  getStatus: () => requestJson<BotStatus>('/api/v1/bot/status'),
  start: (intervalMs = 1200, maxBids = 25) =>
    requestJson<BotStatus>('/api/v1/bot/start', {
      method: 'POST',
      body: JSON.stringify({ intervalMs, maxBids }),
    }),
  stop: () => requestJson<BotStatus>('/api/v1/bot/stop', { method: 'POST' }),
}

const httpAuctionApi: AuctionApi = {
  getSnapshot: async () => normalizeSnapshot(await requestJson<AuctionSnapshot>('/api/v1/snapshot')),
  createProduct: (input) =>
    requestJson<Product>('/api/v1/products', { method: 'POST', body: JSON.stringify(input) }),
  launchAuction: async (input) =>
    normalizeAuction(
      await requestJson<AuctionSession>('/api/v1/auctions/launch', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    ),
  placeBid: async (input) => {
    const res = await requestJson<PlaceBidResult>(`/api/v1/auctions/${input.auctionId}/bids`, {
      method: 'POST',
      headers: { 'Idempotency-Key': input.requestId },
      body: JSON.stringify({
        amount: input.amount,
        requestId: input.requestId,
      }),
    })
    return {
      ...res,
      auction: res.auction ? normalizeAuction(res.auction) : undefined,
      order: res.order ? normalizeOrder(res.order) : undefined,
    }
  },
  forceEndAuction: async (auctionId) => {
    const res = await requestJson<{ ok: boolean; reason?: string; auction?: AuctionSession; order?: OrderItem }>(
      `/api/v1/auctions/${auctionId}/force-end`,
      { method: 'POST' },
    )
    return {
      ...res,
      auction: res.auction ? normalizeAuction(res.auction) : undefined,
      order: res.order ? normalizeOrder(res.order) : undefined,
    }
  },
  toggleExplain: async (auctionId) =>
    normalizeAuction(
      await requestJson<AuctionSession>(`/api/v1/auctions/${auctionId}/explain`, { method: 'POST' }),
    ),
  settleExpiredAuctions: async () =>
    normalizeSnapshot(await requestJson<AuctionSnapshot>('/api/v1/snapshot')),
  payOrder: async (orderId, address) =>
    normalizeOrder(
      await requestJson<OrderItem>(`/api/v1/orders/${orderId}/pay`, {
        method: 'POST',
        body: JSON.stringify({ address }),
      }),
    ),
  saveRuleTemplate: (name, description, rule) =>
    requestJson<RuleTemplate>('/api/v1/rule-templates', {
      method: 'POST',
      body: JSON.stringify({ name, description, rule }),
    }),
  deleteRuleTemplate: (templateId) =>
    requestJson<void>(`/api/v1/rule-templates/${templateId}`, { method: 'DELETE' }),
  resetDemoData: async () =>
    normalizeSnapshot(await requestJson<AuctionSnapshot>('/api/v1/demo/reset', { method: 'POST' })),
}

export const auctionApi: AuctionApi =
  import.meta.env.VITE_DATA_MODE === 'live' ? httpAuctionApi : new LocalMockAuctionApi()

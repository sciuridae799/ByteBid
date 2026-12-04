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
  ProxyBidItem,
  SetProxyBidResult,
  CancelProxyBidResult,
  Product,
  RuleTemplate,
} from '@/types/auction'

export const AUTH_STORAGE_KEY = 'bytebid_auth_session_v1'

export function getStoredToken(): string | null {
  try {
    const raw = window.sessionStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { token?: string }
    return parsed?.token ?? null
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

export function normalizeProduct(p: Product): Product {
  return {
    ...p,
    serviceTags: p.serviceTags ?? [],
    imageUrl: p.imageUrl || undefined,
  }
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
    proxyBidCount: a.proxyBidCount ?? 0,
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

export function normalizeTemplate(t: RuleTemplate): RuleTemplate {
  return {
    ...t,
    rule: {
      ...t.rule,
      buyoutPrice: t.rule?.buyoutPrice ?? null,
    },
  }
}

export function normalizeSnapshot(snap: AuctionSnapshot): AuctionSnapshot {
  return {
    products: (snap.products ?? []).map(normalizeProduct),
    auctions: (snap.auctions ?? []).map(normalizeAuction),
    bids: snap.bids ?? [],
    orders: (snap.orders ?? []).map(normalizeOrder),
    templates: (snap.templates ?? []).map(normalizeTemplate),
    feed: snap.feed ?? [],
  }
}

export const authApi = {
  listDemoAccounts: async (): Promise<AuthUser[]> => {
    const res = await requestJson<{ accounts: AuthUser[] }>('/api/v1/auth/accounts')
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

export const auctionApi = {
  // Split domain Read APIs
  listProducts: async (params?: { q?: string; category?: string }): Promise<Product[]> => {
    const qs = new URLSearchParams()
    if (params?.q) qs.set('q', params.q)
    if (params?.category && params.category !== '全部') qs.set('category', params.category)
    const suffix = qs.toString() ? `?${qs.toString()}` : ''
    const res = await requestJson<{ products: Product[] }>(`/api/v1/products${suffix}`)
    return (res.products ?? []).map(normalizeProduct)
  },
  listAuctions: async (): Promise<AuctionSession[]> => {
    const res = await requestJson<{ auctions: AuctionSession[] }>('/api/v1/auctions')
    return (res.auctions ?? []).map(normalizeAuction)
  },
  listBids: async (auctionId?: string, limit = 120): Promise<BidRecord[]> => {
    const qs = new URLSearchParams()
    if (auctionId) qs.set('auction_id', auctionId)
    if (limit > 0) qs.set('limit', String(limit))
    const res = await requestJson<{ bids: BidRecord[] }>(`/api/v1/bids?${qs.toString()}`)
    return res.bids ?? []
  },
  listOrders: async (): Promise<OrderItem[]> => {
    const res = await requestJson<{ orders: OrderItem[] }>('/api/v1/orders')
    return (res.orders ?? []).map(normalizeOrder)
  },
  listRuleTemplates: async (): Promise<RuleTemplate[]> => {
    const res = await requestJson<{ templates: RuleTemplate[] }>('/api/v1/rule-templates')
    return (res.templates ?? []).map(normalizeTemplate)
  },
  listFeed: async (): Promise<LiveFeedEvent[]> => {
    const res = await requestJson<{ feed: LiveFeedEvent[] }>('/api/v1/feed')
    return res.feed ?? []
  },

  // Product CRUD + Image Upload
  uploadProductImage: async (file: File): Promise<string> => {
    const token = getStoredToken()
    const form = new FormData()
    form.append('file', file)
    const res = await fetch('/api/v1/uploads/image', {
      method: 'POST',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      body: form,
    })
    const text = await res.text()
    let parsed: { url?: string; error?: string } | null = null
    try {
      parsed = JSON.parse(text) as { url?: string; error?: string }
    } catch {
      parsed = null
    }
    if (!res.ok || !parsed?.url) {
      throw new ApiError(res.status, parsed?.error || text || '图片上传失败')
    }
    return parsed.url
  },
  createProduct: async (input: CreateProductInput): Promise<Product> =>
    normalizeProduct(
      await requestJson<Product>('/api/v1/products', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    ),
  updateProduct: async (productId: string, input: CreateProductInput): Promise<Product> =>
    normalizeProduct(
      await requestJson<Product>(`/api/v1/products/${productId}`, {
        method: 'PUT',
        body: JSON.stringify(input),
      }),
    ),
  deleteProduct: (productId: string) =>
    requestJson<{ ok: boolean }>(`/api/v1/products/${productId}`, { method: 'DELETE' }),

  // Rule Template CRUD
  saveRuleTemplate: async (name: string, description: string, rule: AuctionRule): Promise<RuleTemplate> =>
    normalizeTemplate(
      await requestJson<RuleTemplate>('/api/v1/rule-templates', {
        method: 'POST',
        body: JSON.stringify({ name, description, rule }),
      }),
    ),
  updateRuleTemplate: async (
    templateId: string,
    name: string,
    description: string,
    rule: AuctionRule,
  ): Promise<RuleTemplate> =>
    normalizeTemplate(
      await requestJson<RuleTemplate>(`/api/v1/rule-templates/${templateId}`, {
        method: 'PUT',
        body: JSON.stringify({ name, description, rule }),
      }),
    ),
  deleteRuleTemplate: (templateId: string) =>
    requestJson<{ ok: boolean }>(`/api/v1/rule-templates/${templateId}`, { method: 'DELETE' }),

  // Auction & Order Actions
  launchAuction: async (input: LaunchAuctionInput): Promise<AuctionSession> =>
    normalizeAuction(
      await requestJson<AuctionSession>('/api/v1/auctions/launch', {
        method: 'POST',
        body: JSON.stringify(input),
      }),
    ),
  placeBid: async (input: PlaceBidInput): Promise<PlaceBidResult> => {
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
  forceEndAuction: async (auctionId: string) => {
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
  toggleExplain: async (auctionId: string): Promise<AuctionSession> =>
    normalizeAuction(
      await requestJson<AuctionSession>(`/api/v1/auctions/${auctionId}/explain`, { method: 'POST' }),
    ),
  payOrder: async (orderId: string, address?: string): Promise<OrderItem> =>
    normalizeOrder(
      await requestJson<OrderItem>(`/api/v1/orders/${orderId}/pay`, {
        method: 'POST',
        body: JSON.stringify({ address }),
      }),
    ),
  getMyProxyBid: async (auctionId: string): Promise<ProxyBidItem | null> => {
    const res = await requestJson<{ proxyBid?: ProxyBidItem }>(`/api/v1/auctions/${auctionId}/proxy-bid/me`)
    return res.proxyBid ?? null
  },
  setProxyBid: async (auctionId: string, maxPrice: number, requestId: string): Promise<SetProxyBidResult> => {
    const res = await requestJson<SetProxyBidResult>(`/api/v1/auctions/${auctionId}/proxy-bid`, {
      method: 'POST',
      headers: { 'Idempotency-Key': requestId },
      body: JSON.stringify({ maxPrice, requestId }),
    })
    return {
      ...res,
      auction: res.auction ? normalizeAuction(res.auction) : undefined,
      order: res.order ? normalizeOrder(res.order) : undefined,
      bids: res.bids ?? [],
    }
  },
  cancelProxyBid: async (auctionId: string): Promise<CancelProxyBidResult> => {
    const res = await requestJson<CancelProxyBidResult>(`/api/v1/auctions/${auctionId}/proxy-bid`, {
      method: 'DELETE',
    })
    return {
      ...res,
      auction: res.auction ? normalizeAuction(res.auction) : undefined,
    }
  },
  resetDemoData: () => requestJson<{ ok: boolean }>('/api/v1/demo/reset', { method: 'POST' }),
}

export type AuctionStatus = 'PREVIEW' | 'LIVE' | 'SOLD' | 'UNSOLD'

export type IncrementMode = 'FIXED' | 'RULE_BASED'

export type DurationSec = 30 | 60 | 180 | 300 | 600

export type ExtendSec = 0 | 10 | 15 | 30

export type EndReason = 'TIMEOUT' | 'BUYOUT' | 'FORCE_END' | null

export type UserRole = 'BUYER' | 'MERCHANT'

export interface AuthUser {
  id: string
  username: string
  name: string
  role: UserRole
  avatarBg: string
  avatarText: string
}

export interface BotStatus {
  running: boolean
  auctionId?: string | null
  intervalMs: number
  maxBids: number
  placedCount: number
}

export interface ProductVisual {
  gradient: string
  accent: string
  motif: 'jade' | 'wood' | 'scroll' | 'liquor' | 'tea' | 'watch'
  badge: string
  origin: string
  spec: string
}

export interface Product {
  id: string
  title: string
  subtitle: string
  category: string
  serviceTags: string[]
  visual: ProductVisual
  createdAt: number
  imageUrl?: string
}

export interface AuctionRule {
  startPrice: number
  incrementMode: IncrementMode
  fixedIncrement: number
  buyoutPrice: number | null
  durationSec: DurationSec
  extendSec: ExtendSec
  payWindowSec: number
}

export interface AuctionSession {
  id: string
  productId: string
  status: AuctionStatus
  isExplaining: boolean
  rule: AuctionRule
  currentPrice: number
  bidCount: number
  viewerCount: number
  leaderUserId: string | null
  leaderName: string | null
  startedAt: number | null
  endAt: number | null
  endedAt: number | null
  endReason: EndReason
  extendedCount: number
  version: number
  proxyBidCount?: number
}

export interface BidRecord {
  id: string
  auctionId: string
  userId: string
  userName: string
  amount: number
  isBuyout: boolean
  triggeredExtend: boolean
  createdAt: number
  isAutoBid?: boolean
}

export type OrderStatus = 'PENDING_PAY' | 'PAID' | 'CANCELLED'

export interface OrderItem {
  id: string
  auctionId: string
  productId: string
  productTitle: string
  winnerUserId: string
  winnerName: string
  finalPrice: number
  status: OrderStatus
  payDeadlineAt: number
  paidAt: number | null
  createdAt: number
  address: string
}

export interface RuleTemplate {
  id: string
  name: string
  description: string
  rule: AuctionRule
}

export interface DemoUser {
  id: string
  name: string
  avatarBg: string
  avatarText: string
}

export type FeedEventType = 'BID' | 'EXTEND' | 'START' | 'SOLD' | 'UNSOLD' | 'SYSTEM'

export interface LiveFeedEvent {
  id: string
  auctionId: string | null
  type: FeedEventType
  text: string
  highlight?: string
  createdAt: number
}

export type WsConnectionState = 'connected' | 'reconnecting' | 'disconnected'

export interface AuctionSnapshot {
  products: Product[]
  auctions: AuctionSession[]
  bids: BidRecord[]
  orders: OrderItem[]
  templates: RuleTemplate[]
  feed: LiveFeedEvent[]
}

export interface CreateProductInput {
  title: string
  subtitle: string
  category: string
  origin: string
  spec: string
  motif: ProductVisual['motif']
  serviceTags: string[]
  imageUrl?: string
}

export interface LaunchAuctionInput {
  productId: string
  rule: AuctionRule
}

export interface PlaceBidInput {
  auctionId: string
  userId?: string
  userName?: string
  amount: number
  requestId: string
}

export interface PlaceBidResult {
  accepted: boolean
  reason?: string
  bid?: BidRecord
  auction?: AuctionSession
  order?: OrderItem
  outbidUserId?: string | null
  outbidAmount?: number
  autoBid?: BidRecord
}

export type ProxyBidStatus = 'ACTIVE' | 'EXHAUSTED' | 'CANCELLED' | 'ENDED'

export interface ProxyBidItem {
  id: string
  auctionId: string
  userId: string
  userName: string
  maxPrice: number
  status: ProxyBidStatus
  autoBidCount: number
  createdAt: number
  updatedAt: number
}

export interface SetProxyBidResult {
  ok: boolean
  reason?: string
  proxyBid?: ProxyBidItem
  auction?: AuctionSession
  bids?: BidRecord[]
  order?: OrderItem
  tieLost?: boolean
}

export interface CancelProxyBidResult {
  ok: boolean
  reason?: string
  auction?: AuctionSession
}

export type WsEvent =
  | { type: 'SNAPSHOT_SYNC'; snapshot: AuctionSnapshot }
  | { type: 'PRODUCTS_UPDATED' }
  | { type: 'TEMPLATES_UPDATED' }
  | { type: 'DEMO_RESET' }
  | {
      type: 'BID_ACCEPTED'
      bid: BidRecord
      auction: AuctionSession
      outbidUserId: string | null
    }
  | { type: 'AUCTION_STARTED'; auction: AuctionSession }
  | { type: 'AUCTION_UPDATED'; auction: AuctionSession }
  | { type: 'AUCTION_ENDED'; auction: AuctionSession; order?: OrderItem }
  | { type: 'ORDER_PAID'; order: OrderItem }
  | { type: 'ORDER_CANCELLED'; orderIds: string[] }
  | { type: 'BOT_STATUS'; botStatus: BotStatus }
  | { type: 'SKY_LAMP_EXHAUSTED'; auctionId: string; userIds: string[]; currentPrice: number }

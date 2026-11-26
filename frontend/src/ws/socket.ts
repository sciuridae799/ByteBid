import type { WsConnectionState, WsEvent } from '@/types/auction'

export type WsEventHandler = (event: WsEvent) => void
export type WsStateHandler = (state: WsConnectionState) => void

export interface AuctionSocket {
  connect(): void
  disconnect(): void
  subscribe(handler: WsEventHandler): () => void
  onStateChange(handler: WsStateHandler): () => void
  simulateReconnect?(): void
}

const CHANNEL_NAME = 'bytebid-live-sync-v1'

/**
 * 纯前端演示期实时同步总线：利用浏览器原生 BroadcastChannel 实现
 * 「商家中控台 Tab ↔ 多个买家直播间 Tab」毫秒级跨窗口实时同步。
 */
export class LocalBroadcastSocket implements AuctionSocket {
  private channel: BroadcastChannel | null = null
  private handlers = new Set<WsEventHandler>()
  private stateHandlers = new Set<WsStateHandler>()
  private state: WsConnectionState = 'disconnected'

  connect(): void {
    if (this.channel) return
    if (typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(CHANNEL_NAME)
      this.channel.onmessage = (ev: MessageEvent<WsEvent>) => {
        if (ev.data) this.emit(ev.data)
      }
    }
    this.setState('connected')
  }

  disconnect(): void {
    this.channel?.close()
    this.channel = null
    this.setState('disconnected')
  }

  broadcast(event: WsEvent): void {
    this.channel?.postMessage(event)
  }

  subscribe(handler: WsEventHandler): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  onStateChange(handler: WsStateHandler): () => void {
    this.stateHandlers.add(handler)
    handler(this.state)
    return () => this.stateHandlers.delete(handler)
  }

  simulateReconnect(): void {
    this.setState('reconnecting')
    window.setTimeout(() => {
      this.setState('connected')
    }, 900)
  }

  private emit(event: WsEvent): void {
    this.handlers.forEach((h) => h(event))
  }

  private setState(next: WsConnectionState): void {
    this.state = next
    this.stateHandlers.forEach((h) => h(next))
  }
}

/**
 * 生产模式原生 WebSocket 客户端（对接 Go Hertz + gorilla/websocket）：
 * 支持心跳保活、指数退避自动重连，后期切 VITE_DATA_MODE=live 无缝启用。
 */
export class NativeAuctionSocket implements AuctionSocket {
  private ws: WebSocket | null = null
  private handlers = new Set<WsEventHandler>()
  private stateHandlers = new Set<WsStateHandler>()
  private state: WsConnectionState = 'disconnected'
  private reconnectTimer: number | null = null
  private heartbeatTimer: number | null = null
  private retryCount = 0
  private closedManually = false
  private readonly url: string

  constructor(url: string) {
    this.url = url
  }

  connect(): void {
    this.closedManually = false
    this.open()
  }

  disconnect(): void {
    this.closedManually = true
    this.clearTimers()
    this.ws?.close()
    this.ws = null
    this.setState('disconnected')
  }

  subscribe(handler: WsEventHandler): () => void {
    this.handlers.add(handler)
    return () => this.handlers.delete(handler)
  }

  onStateChange(handler: WsStateHandler): () => void {
    this.stateHandlers.add(handler)
    handler(this.state)
    return () => this.stateHandlers.delete(handler)
  }

  private open(): void {
    try {
      this.ws = new WebSocket(this.url)
      this.ws.onopen = () => {
        this.retryCount = 0
        this.setState('connected')
        this.startHeartbeat()
      }
      this.ws.onmessage = (ev: MessageEvent<string>) => {
        try {
          const parsed = JSON.parse(ev.data) as WsEvent
          this.handlers.forEach((h) => h(parsed))
        } catch {
          // Ignore malformed frames
        }
      }
      this.ws.onclose = () => {
        this.clearTimers()
        if (!this.closedManually) this.scheduleReconnect()
      }
      this.ws.onerror = () => {
        this.ws?.close()
      }
    } catch {
      this.scheduleReconnect()
    }
  }

  private startHeartbeat(): void {
    this.heartbeatTimer = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'PING', ts: Date.now() }))
      }
    }, 25_000)
  }

  private scheduleReconnect(): void {
    this.setState('reconnecting')
    const delay = Math.min(1000 * 2 ** this.retryCount, 10_000)
    this.retryCount += 1
    this.reconnectTimer = window.setTimeout(() => this.open(), delay)
  }

  private clearTimers(): void {
    if (this.heartbeatTimer !== null) window.clearInterval(this.heartbeatTimer)
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer)
    this.heartbeatTimer = null
    this.reconnectTimer = null
  }

  private setState(next: WsConnectionState): void {
    this.state = next
    this.stateHandlers.forEach((h) => h(next))
  }
}

export const localBroadcastSocket = new LocalBroadcastSocket()

export function createAuctionSocket(): AuctionSocket {
  if (import.meta.env.VITE_DATA_MODE === 'live') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    return new NativeAuctionSocket(`${proto}//${window.location.host}/ws`)
  }
  return localBroadcastSocket
}

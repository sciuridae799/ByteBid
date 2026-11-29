import type { BotStatus } from '@/types/auction'

export type LabScenario = 'read_snapshot' | 'hot_bid' | 'mixed_live'

export interface LabRunSummary {
  totalReqs: number
  rps: number
  failedRate: number
  avgMs: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  maxMs: number
  dataReceivedKB: number
  checksPassRate: number
}

export interface LabRunRecord {
  id: string
  scenario: LabScenario | string
  label: string
  tag: string
  vus: number
  durationSec: number
  startedAt: number
  finishedAt: number
  status: 'running' | 'completed' | 'stopped' | 'failed'
  summary?: LabRunSummary
  error?: string
}

export interface LabStatusResp {
  running: boolean
  current: LabRunRecord | null
  elapsedSec: number
  logs: string[]
  history: LabRunRecord[]
}

export interface AccountStats {
  realCount: number
  loadtestCount: number
}

export interface CleanupLoadAccountsResp {
  deletedUsers: number
  deletedBids: number
  deletedOrders: number
}

export interface LabMetricsResp {
  ts: number
  metrics: {
    appCpuPct: number
    appMemPct: number
    appMemTotalGB: number
    appMemUsedGB: number
    monCpuPct: number
    monMemPct: number
    httpQps: number
    httpP95Ms: number
    httpP99Ms: number
    http5xxRate: number
    luaP99Ms: number
    bidRatePerSec: number
    wsConnections: number
    streamPending: number
    mysqlConns: number
    mysqlQps: number
    redisOpsPerSec: number
    redisMemMB: number
    targetsUp: number
    targetsTotal: number
  }
}

async function reqJSON<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  })
  const text = await res.text()
  let parsed: unknown = null
  if (text) {
    try {
      parsed = JSON.parse(text)
    } catch {
      parsed = null
    }
  }
  if (!res.ok) {
    const errObj = parsed as { error?: string } | null
    throw new Error(errObj?.error || text || `HTTP ${res.status}`)
  }
  return parsed as T
}

export const labApi = {
  getStatus: () => reqJSON<LabStatusResp>('/api/v1/lab/status'),
  startRun: (input: { scenario: LabScenario; vus: number; durationSec: number; tag?: string }) =>
    reqJSON<LabRunRecord>('/api/v1/lab/run', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  stopRun: () =>
    reqJSON<{ ok: boolean; message: string }>('/api/v1/lab/stop', {
      method: 'POST',
    }),
  getMetrics: () => reqJSON<LabMetricsResp>('/api/v1/lab/metrics'),
  getBotStatus: () => reqJSON<BotStatus>('/api/v1/lab/bot/status'),
  startBot: (intervalMs = 1200, maxBids = 25) =>
    reqJSON<BotStatus>('/api/v1/lab/bot/start', {
      method: 'POST',
      body: JSON.stringify({ intervalMs, maxBids }),
    }),
  stopBot: () =>
    reqJSON<BotStatus>('/api/v1/lab/bot/stop', {
      method: 'POST',
    }),
  getAccountStats: () => reqJSON<AccountStats>('/api/v1/lab/accounts/stats'),
  seedLoadAccounts: (count: number) =>
    reqJSON<{ count: number }>('/api/v1/lab/accounts/seed', {
      method: 'POST',
      body: JSON.stringify({ count }),
    }),
  cleanupLoadAccounts: () =>
    reqJSON<CleanupLoadAccountsResp>('/api/v1/lab/accounts/cleanup', {
      method: 'POST',
    }),
  resetDemo: () =>
    reqJSON<unknown>('/api/v1/lab/demo/reset', {
      method: 'POST',
    }),
}

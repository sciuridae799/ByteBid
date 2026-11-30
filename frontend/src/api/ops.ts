export interface OpsPoint {
  ts: number
  val: number | null
}

export interface OpsSeries {
  name: string
  color?: string
  dashed?: boolean
  current: number
  avg: number
  max: number
  min: number
  points: OpsPoint[]
}

export interface OpsHighlightArea {
  startMs: number
  endMs: number
  label?: string
}

export interface OpsChartData {
  unit: string
  sloLine?: number | null
  highlights?: OpsHighlightArea[]
  series: OpsSeries[]
}

export interface OpsAnomaly {
  id: string
  severity: 'critical' | 'warning' | 'info'
  category: string
  title: string
  summary: string
  metric: string
  value: number
  threshold: number
  startMs: number
  endMs: number
}

export interface OpsSLIItem {
  name: string
  target: string
  current: string
  status: 'ok' | 'breach' | 'alerting' | 'unconfigured'
  detail: string
}

export interface OpsEvent {
  id: string
  type: 'apollo' | 'restart' | 'alert'
  tag: string
  title: string
  desc: string
  cluster: string
  operator: string
  ts: number
}

export interface OpsAlertItem {
  name: string
  severity: string
  state: string
  summary: string
  startsAt: string
  labels: Record<string, string>
}

export interface OpsOverviewResp {
  meta: {
    env: 'prod' | 'boe'
    job: string
    fromMs: number
    toMs: number
    stepSec: number
    methods: string[]
    targetsUp: number
    targetsTotal: number
    breakdownMode: 'errors' | 'top_routes'
  }
  alerts: {
    firingCount: number
    items: OpsAlertItem[]
  }
  slis: {
    budgetBreached: number
    alerting: number
    healthy: number
    items: OpsSLIItem[]
  }
  events: {
    apolloCount: number
    restartCount: number
    alertCount: number
    total: number
    items: OpsEvent[]
  }
  anomalies: OpsAnomaly[]
  golden: {
    availability: OpsChartData
    qps: OpsChartData
    latency: OpsChartData
    downstreamErrors: OpsChartData
  }
  system: {
    errorLogs: OpsChartData
    cpu: OpsChartData
    memory: OpsChartData
    panicRestart: OpsChartData
  }
}

export interface OpsEndpointRow {
  method: string
  path: string
  qps: number
  availability: number
  p50Ms: number
  p95Ms: number
  p99Ms: number
  err4xxQps: number
  err5xxQps: number
}

export interface OpsEndpointsResp {
  env: string
  job: string
  items: OpsEndpointRow[]
}

export interface OpsStorageResp {
  env: string
  summary: {
    mysqlQps: number
    mysqlConns: number
    slowQueries: number
    redisOps: number
    redisMemMb: number
    redisClients: number
    luaP99Ms: number
    streamPending: number
  }
  charts: {
    mysqlQps: OpsChartData
    mysqlConns: OpsChartData
    redisOps: OpsChartData
    redisMem: OpsChartData
    luaP99: OpsChartData
    streamLag: OpsChartData
  }
}

export interface OpsRuntimeResp {
  env: string
  job: string
  summary: {
    goroutines: number
    heapMb: number
    rssMb: number
    gcMs: number
    wsConns: number
    openFds: number
    uptimeSec: number
  }
  charts: {
    goroutines: OpsChartData
    heapMb: OpsChartData
    gcMs: OpsChartData
    wsConns: OpsChartData
    rssMb: OpsChartData
    openFds: OpsChartData
  }
}

export interface OpsNodeSummary {
  instance: string
  name: string
  role: string
  ip: string
  spec: string
  up: boolean
  cpuPct: number
  memUsedGb: number
  memTotalGb: number
  memPct: number
  diskUsedPct: number
  load1: number
  uptimeSec: number
  components: string[]
}

export interface OpsTargetRow {
  job: string
  instance: string
  env: string
  health: string
  scrapeDurationMs: number
  lastScrape: string
}

export interface OpsNodesResp {
  nodes: OpsNodeSummary[]
  charts: {
    cpu: OpsChartData
    memory: OpsChartData
    load1: OpsChartData
    network: OpsChartData
  }
  targets: OpsTargetRow[]
}

export interface OpsConfigResp {
  env: string
  appId: string
  portalUrl: string
  namespaces: {
    namespace: string
    releaseKey: string
    itemCount: number
    items: { key: string; value: string }[]
  }[]
  releases: {
    id: number
    namespace: string
    cluster: string
    name: string
    comment: string
    operator: string
    ts: number
    keys: string[]
  }[]
}

export interface OpsLogEntry {
  ts: number
  job: string
  level: 'error' | 'warn' | 'info'
  line: string
  env?: string
}

export interface OpsLogsResp {
  env: string
  query: string
  items: OpsLogEntry[]
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url)
  if (!res.ok) {
    const text = (await res.text()).trim()
    throw new Error(text || `HTTP ${res.status}`)
  }
  return (await res.json()) as T
}


export interface ReconcileCheck {
  key: string
  name: string
  passed: boolean
  detail: string
}

export interface ReconcileReport {
  passed: boolean
  checkedAt: number
  durationMs: number
  streamPending: number
  streamLag: number
  checkedAuctions: number
  totalBids: number
  totalOrders: number
  checks: ReconcileCheck[]
}

export interface LoadtestSummary {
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
  server5xxRate?: number
  slaPass?: boolean
  droppedIterations?: number
  slaReasons?: string[]
}

export interface LoadtestMetricsResp {
  env: string
  range: number
  step: number
  qpsSeries: OpsSeries[]
  latencySeries: OpsSeries[]
}

export interface LoadtestRunRecord {
  id: string
  env: string
  targetBase: string
  scenario: string
  mode?: 'constant' | 'ramp'
  label: string
  tag?: string
  vus: number
  targetRps?: number
  durationSec: number
  startedAt: number
  finishedAt?: number
  status: 'running' | 'completed' | 'stopped' | 'failed'
  summary?: LoadtestSummary
  reconcile?: ReconcileReport | null
  error?: string
}

export interface LoadtestStatusResp {
  current: LoadtestRunRecord | null
  logs: string[]
  history: LoadtestRunRecord[]
}

export const opsApi = {
  getOverview: (params: {
    env: 'prod' | 'boe'
    range: string
    step: string
    method?: string
    status?: string
    latency: 'p50' | 'p95' | 'p99'
    cpuMode: 'avg' | 'max' | 'process'
    compare: 'none' | '1h' | '1d'
  }) => {
    const qs = new URLSearchParams({
      env: params.env,
      range: params.range,
      step: params.step,
      latency: params.latency,
      cpuMode: params.cpuMode,
      compare: params.compare,
    })
    if (params.method) qs.set('method', params.method)
    if (params.status) qs.set('status', params.status)
    return fetchJson<OpsOverviewResp>(`/api/v1/ops/overview?${qs.toString()}`)
  },

  getEndpoints: (env: 'prod' | 'boe', range: string) =>
    fetchJson<OpsEndpointsResp>(`/api/v1/ops/endpoints?env=${env}&range=${range}`),

  getStorage: (env: 'prod' | 'boe', range: string, step: string) =>
    fetchJson<OpsStorageResp>(`/api/v1/ops/storage?env=${env}&range=${range}&step=${step}`),

  getRuntime: (env: 'prod' | 'boe', range: string, step: string) =>
    fetchJson<OpsRuntimeResp>(`/api/v1/ops/runtime?env=${env}&range=${range}&step=${step}`),

  getNodes: (range: string, step: string) =>
    fetchJson<OpsNodesResp>(`/api/v1/ops/nodes?range=${range}&step=${step}`),

  getConfig: (env: 'prod' | 'boe') =>
    fetchJson<OpsConfigResp>(`/api/v1/ops/config?env=${env}`),

  getLogs: (params: { env: 'prod' | 'boe'; range: string; job?: string; level?: string; q?: string }) => {
    const qs = new URLSearchParams({ env: params.env, range: params.range })
    if (params.job && params.job !== 'all') qs.set('job', params.job)
    if (params.level && params.level !== 'all') qs.set('level', params.level)
    if (params.q?.trim()) qs.set('q', params.q.trim())
    return fetchJson<OpsLogsResp>(`/api/v1/ops/logs?${qs.toString()}`)
  },

  getLoadtestStatus: () => fetchJson<LoadtestStatusResp>('/api/v1/ops/loadtest/status'),

  getLoadtestMetrics: (range: '5m' | '10m' | '15m' | '30m' = '10m') =>
    fetchJson<LoadtestMetricsResp>(`/api/v1/ops/loadtest/metrics?range=${range}`),

  runLoadtest: async (payload: {
    env: 'boe'
    scenario: string
    mode?: 'constant' | 'ramp'
    vus?: number
    targetRps: number
    durationSec: number
    tag?: string
  }) => {
    const res = await fetch('/api/v1/ops/loadtest/run', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `启动压测失败 (${res.status})`)
    return data as LoadtestRunRecord
  },

  stopLoadtest: async () => {
    const res = await fetch('/api/v1/ops/loadtest/stop', { method: 'POST' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `停止压测失败 (${res.status})`)
    return data
  },

  reconcileBOE: () => fetchJson<ReconcileReport>('/api/v1/demo/reconcile'),

  clearLoadtestHistory: async () => {
    const res = await fetch('/api/v1/ops/loadtest/history', { method: 'DELETE' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `清空压测历史失败 (${res.status})`)
    return data
  },
}

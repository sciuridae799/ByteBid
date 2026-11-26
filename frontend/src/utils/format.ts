export function formatYuan(amount: number): string {
  return `¥${amount.toLocaleString('zh-CN')}`
}

/** 还原抖音竞拍出价记录脱敏风格：林晓微 -> 林晓** */
export function maskUserName(name: string): string {
  const trimmed = name.trim()
  if (trimmed.length <= 1) return `${trimmed}**`
  if (trimmed.length === 2) return `${trimmed[0]}**`
  return `${trimmed.slice(0, 2)}**`
}

export function formatCountdown(remainingMs: number): string {
  const clamped = Math.max(0, Math.ceil(remainingMs / 1000))
  const hours = Math.floor(clamped / 3600)
  const mins = Math.floor((clamped % 3600) / 60)
  const secs = clamped % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`
}

export function formatShortDuration(sec: number): string {
  if (sec < 60) return `${sec}秒`
  return `${Math.floor(sec / 60)}分钟`
}

export function formatTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function formatDateTime(ts: number): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

export function makeId(prefix: string): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`
}

// ui/app/composables/labs.ts: the controller's answers, and how the page reads them.
export type Status = 'running' | 'stopped' | 'starting' | 'stopping' | 'partial' | 'failed' | 'unknown'
export interface Operation {
  id: number; lab: string; action: 'up' | 'down'; state: 'running' | 'succeeded' | 'failed' | 'timed-out'
  startedAt: number; durationMs: number; exitCode: number | null; lines?: string[]
}
export type Tool = 'terraform' | 'vault' | 'ansible' | 'ibm'

export interface Lab {
  id: string; name: string; description: string; prefix: string; prefixSource: 'lab' | 'portal'
  urls: string[]; readme: string | null; tools: Tool[]; status: Status; observed: Status; stale: boolean
  counts: { running: number; other: number; unhealthy: number }; observedAt: number | null; lastOperation: Operation | null
  lastUpAt: number | null; dormant: boolean
}
export interface Machine { memTotal: number | null; memFree: number | null; diskTotal: number | null; diskUsed: number | null }
export interface LabsAnswer {
  labs: Lab[]; excluded: { id: string; reason: string }[]; operation: Operation | null; refreshS: number; observedAt: number | null
  dormantDays?: number; machine?: Machine | null
}

// Partial, failed, stale, dormant and unknown need a look; unknown never counts as stopped.
export const needsAttention = (l: Lab) => l.stale || l.dormant || ['partial', 'failed', 'unknown'].includes(l.status)

// Busy first, then what needs a look, then running, then stopped; by name within each.
const rank = (l: Lab) => (['starting', 'stopping'].includes(l.status) ? 0 : needsAttention(l) ? 1 : l.status === 'running' ? 2 : 3)
export const byUrgency = (a: Lab, b: Lab) => rank(a) - rank(b) || a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })

export const STATUS: Record<Status, { word: string; tone: string }> = {
  running: { word: 'Running', tone: 'healthy' },
  stopped: { word: 'Stopped', tone: 'neutral' },
  starting: { word: 'Starting', tone: 'busy' },
  stopping: { word: 'Stopping', tone: 'busy' },
  partial: { word: 'Partial', tone: 'warn' },
  failed: { word: 'Failed', tone: 'critical' },
  unknown: { word: 'Unknown', tone: 'dim' },
}

export function ago(ms: number | null, now: number) {
  if (ms === null) return 'never'
  const s = Math.max(0, Math.round((now - ms) / 1000))
  if (s < 60) return `${s} s ago`
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 48) return `${h} h ago`
  return `${Math.round(h / 24)} days ago`
}

export const days = (ms: number) => Math.floor(ms / 86_400_000)
export const gb = (bytes: number) => `${(bytes / 1e9).toFixed(bytes < 10e9 ? 1 : 0)} GB`

export const seconds = (ms: number) => (ms < 60_000 ? `${Math.round(ms / 1000)} s` : `${Math.floor(ms / 60_000)} min ${Math.round((ms % 60_000) / 1000)} s`)

export async function callApi<T>(path: string, method: 'GET' | 'POST' = 'GET'): Promise<{ status: number; body: T & { error?: string; message?: string } }> {
  const r = await fetch(`/api/${path}`, {
    method,
    headers: method === 'POST' ? { 'content-type': 'application/json' } : {},
    body: method === 'POST' ? '{}' : undefined,
    cache: 'no-store',
  })
  return { status: r.status, body: await r.json().catch(() => ({ error: 'bad-gateway', message: 'unreadable answer' })) }
}

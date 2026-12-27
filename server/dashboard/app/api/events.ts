import { api, ApiError, watchers } from './http'

/** The server's events (`GET /api/events`): one socket, opened with the first listener and again whenever it drops. */
type Handler = (payload: any) => void
const listeners = new Map<string, Set<Handler>>()

export function emit(event: string, payload: unknown) {
  if (event === 'pty://data') terminals.add((payload as { id: string }).id)
  if (event === 'pty://exit') terminals.delete((payload as { id: string }).id)
  listeners.get(event)?.forEach(fn => fn(payload))
}

/** Terminals that have said something and not ended: after a gap in the connection, the ones to ask about. */
const terminals = new Set<string>()

let socket: WebSocket | null = null
let ready: Promise<void> | null = null
let simulated = false
let again: ReturnType<typeof setTimeout> | undefined
let tries = 0

export const simulateEvents = () => { simulated = true }

function open(): Promise<void> {
  if (simulated) return Promise.resolve()
  return ready ??= new Promise((resolve, reject) => {
    const url = new URL('/api/events', location.href)
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
    const s = new WebSocket(url)
    socket = s
    s.onopen = () => {
      const gap = tries > 0
      tries = 0
      resolve()
      if (gap) void settle()
    }
    s.onmessage = (m) => {
      try {
        const { event, payload } = JSON.parse(m.data as string)
        emit(event, payload)
      } catch { /* not an event */ }
    }
    s.onclose = () => {
      if (socket !== s) return
      socket = null
      ready = null
      reject(new ApiError(0, 'unreachable', ''))
      retry()
    }
  })
}

function retry() {
  clearTimeout(again)
  if (!listeners.size || closed) return
  tries++
  // A refused socket does not say why: an ordinary request does (signed out, or not there).
  api('GET', '/api/server', undefined, { quiet: true, timeout: 8000 }).catch((e) => { if (e instanceof ApiError && e.status === 0) watchers.unreachable() })
  again = setTimeout(() => { open().catch(() => {}) }, Math.min(1000 * 2 ** Math.min(tries, 4), 15_000))
}

/** What ended while nobody could tell us never says so again: a terminal that is gone has ended. */
async function settle() {
  for (const id of [...terminals]) {
    try {
      await api('POST', '/api/call/pty_write', { id, data: '' })
    } catch (e) {
      if (e instanceof ApiError && e.status !== 0 && e.status !== 401) emit('pty://exit', { id, code: null })
    }
  }
}

let closed = false
/** Signed out: nothing more to hear until someone listens again. */
export function closeEvents() {
  closed = true
  clearTimeout(again)
  terminals.clear()
  const s = socket
  socket = null
  ready = null
  s?.close()
}

/** Resolves once events arrive, so nothing said right after is missed. */
export async function on(event: string, handler: Handler): Promise<() => void> {
  if (!listeners.has(event)) listeners.set(event, new Set())
  listeners.get(event)!.add(handler)
  closed = false
  await open().catch(() => {})
  return () => { listeners.get(event)?.delete(handler) }
}

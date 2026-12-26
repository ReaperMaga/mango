/** What the server said no to, or that it did not answer at all (`status` 0). */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly body: unknown = null) {
    super(message)
    this.name = 'ApiError'
  }
}

export type Send = (method: string, path: string, body: unknown, signal?: AbortSignal) => Promise<{ status: number; body: unknown }>

/** Over the network. The preview's simulated server takes this place (`mock/server.ts`). */
const overHttp: Send = async (method, path, body, signal) => {
  const res = await fetch(path, {
    method,
    signal,
    credentials: 'same-origin',
    cache: 'no-store',
    headers: body === undefined ? undefined : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  let parsed: unknown = null
  try { parsed = text ? JSON.parse(text) : null } catch { /* not ours: a proxy's page */ }
  return { status: res.status, body: parsed }
}

let send: Send = overHttp
export const setSend = (s: Send) => { send = s }

/** Told about every answer: whether the server is there, and whether it still knows who is asking. */
export const watchers = {
  unreachable: () => {},
  signedOut: () => {},
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'

/** One request. Throws an `ApiError` whose message can be shown. `quiet`: a question about the connection itself. */
export async function api<T>(method: Method, path: string, body?: unknown, opts: { quiet?: boolean; timeout?: number } = {}): Promise<T> {
  let answer: { status: number; body: unknown }
  const abort = opts.timeout ? AbortSignal.timeout(opts.timeout) : undefined
  try {
    // POST without anything to say still says so: the server reads JSON.
    answer = await send(method, path, body === undefined && method !== 'GET' && method !== 'DELETE' ? {} : body, abort)
  } catch {
    if (!opts.quiet) watchers.unreachable()
    throw new ApiError(0, 'unreachable', '')
  }
  if (answer.status >= 200 && answer.status < 300) return answer.body as T
  const error = (answer.body as { error?: { code?: string; message?: string } } | null)?.error
  // A proxy in front answers for a server that is not running.
  if (!error && answer.status >= 502 && answer.status <= 504) {
    if (!opts.quiet) watchers.unreachable()
    throw new ApiError(0, 'unreachable', '')
  }
  if (answer.status === 401 && path !== '/api/login') watchers.signedOut()
  throw new ApiError(answer.status, error?.code ?? 'failed', error?.message ?? '', answer.body)
}

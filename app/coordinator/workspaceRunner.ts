/**
 * The coordinator's workspace operations (`workspace.ts`) off its event loop. Each operation runs in a worker thread of
 * its own while the coordinator keeps reading the control file and the inbox, touching `.alive` and saving its heartbeat.
 *
 * - The request and the answer keep their shape (`WorkspaceRequest`, `WorkspaceResult`); the desktop's `--workspace`
 *   entrypoint is unchanged.
 * - `authorize` stays in the coordinator's thread. Right before a mutation the worker asks for it and blocks on a shared
 *   flag until the coordinator answered (`Atomics.wait`): the check runs while nothing in the worker moves, exactly as it
 *   did in-process. A refusal rejects with the coordinator's own error (an `IntegrationDeferred` stays one).
 * - One operation at a time: checkout mutations stay serialized whatever calls the driver. `open` and `integrate` are
 *   refused without an authorization, as on the desktop (`git.runWorkspace`).
 * - A worker that ends without an answer (a crash, an uncaught error) rejects; the workspace records carry what it did.
 * - Provider keys never reach the worker: they stay in the coordinator's memory (`providers.ts`), not in `process.env`.
 *
 * No `node:` imports here, so tests drive it with simulated workers (`tests/coordinatorWorkspace.test.ts`); `main.ts`
 * starts the real ones.
 */
import type { WorkspaceDriver, WorkspaceRequest, WorkspaceResult } from '../utils/workerWorktrees.ts'

/** What a worker is started with (its `workerData`). */
export interface WorkspaceWorkerData {
  mangoWorkspace: 1
  dir: string
  request: WorkspaceRequest
  /** Whether the operation comes with an authorization (`open`, `integrate`). */
  authorize: boolean
  /** One Int32: 0 while the worker waits for an authorization, 1 allowed, 2 refused. */
  signal: SharedArrayBuffer
}

/** What the runner needs of a worker thread (`node:worker_threads` `Worker`). */
export interface WorkspaceWorker {
  on(event: 'message', listener: (message: unknown) => void): unknown
  on(event: 'error', listener: (error: unknown) => void): unknown
  on(event: 'exit', listener: (code: number) => void): unknown
}

export type StartWorkspaceWorker = (data: WorkspaceWorkerData) => WorkspaceWorker

const ASKING = 0
const ALLOWED = 1
const REFUSED = 2
/** How long a worker waits for an answer before it gives up the mutation. The coordinator answers at once. */
export const AUTHORIZE_WAIT_MS = 60_000

const words = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300)

export function workspaceRunner(dir: string, start: StartWorkspaceWorker): WorkspaceDriver {
  let queue: Promise<unknown> = Promise.resolve()
  return (request, authorize) => {
    // As the desktop's driver (`git.runWorkspace`): a change to a folder never runs without its authorization.
    if ((request.op === 'open' || request.op === 'integrate') && !authorize) return Promise.reject(new Error('A workspace change needs its authorization.'))
    const next = queue.then(() => runOnce(dir, request, authorize, start))
    queue = next.then(() => {}, () => {})
    return next
  }
}

function runOnce(dir: string, request: WorkspaceRequest, authorize: (() => void) | undefined, start: StartWorkspaceWorker): Promise<WorkspaceResult> {
  return new Promise((resolve, reject) => {
    const signal = new SharedArrayBuffer(4)
    const flag = new Int32Array(signal)
    let refusal: unknown
    let settled = false
    const settle = (fn: () => void) => {
      if (settled) return
      settled = true
      fn()
    }
    let worker: WorkspaceWorker
    try {
      worker = start({ mangoWorkspace: 1, dir, request, authorize: !!authorize, signal })
    } catch (e) {
      reject(new Error(`Could not start the workspace operation: ${words(e)}`))
      return
    }
    worker.on('message', (m) => {
      const message = m as { authorize?: true; result?: WorkspaceResult; error?: string } | null
      if (message?.authorize) {
        let answer = REFUSED
        try {
          if (!authorize) throw new Error('A workspace change needs its authorization.')
          authorize()
          answer = ALLOWED
        } catch (e) {
          refusal = e
        }
        Atomics.store(flag, 0, answer)
        Atomics.notify(flag, 0)
      } else if (message && 'result' in message) {
        settle(() => resolve(message.result ?? {}))
      } else if (message && typeof message.error === 'string') {
        // Refused here: the coordinator's own error, so a deferral stays a deferral.
        settle(() => reject(refusal ?? new Error(message.error)))
      }
    })
    worker.on('error', e => settle(() => reject(refusal ?? new Error(`The workspace operation failed: ${words(e)}`))))
    worker.on('exit', () => settle(() => reject(refusal ?? new Error('The workspace operation stopped before it answered. Inspect the worktree before continuing.'))))
  })
}

/** What a worker thread needs: its data, a way to answer, and how to wait. */
export interface WorkspaceWorkerSide {
  data: WorkspaceWorkerData
  post(message: unknown): void
  operation(dir: string, request: WorkspaceRequest, authorize?: () => void): WorkspaceResult
}

/** The worker thread's side: runs the operation, asking the coordinator's thread before each mutation. */
export function workspaceWorker({ data, post, operation }: WorkspaceWorkerSide) {
  const flag = new Int32Array(data.signal)
  const authorize = () => {
    Atomics.store(flag, 0, ASKING)
    post({ authorize: true })
    Atomics.wait(flag, 0, ASKING, AUTHORIZE_WAIT_MS)
    if (Atomics.load(flag, 0) !== ALLOWED) throw new Error('The coordinator refused the workspace change.')
  }
  try {
    post({ result: operation(data.dir, data.request, data.authorize ? authorize : undefined) })
  } catch (e) {
    post({ error: words(e) || 'Workspace operation failed.' })
  }
}

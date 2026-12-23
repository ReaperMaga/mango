import { call } from '~/composables/useBackend'
import type { Thread } from '~/types/chat'
import { createSaves, saveDelay, type SaveSource } from '~/utils/chatSaves'
import { createChatLoad, withDescendants, type Lineage, type LoadedRow } from '~/utils/chatLoad'
import { noteSaved } from '~/utils/remoteChats'

/**
 * Saving chats to the chat history database (`chats_index`, `chats_read`, `chats_save`: a SQLite
 * file in the app data folder). Saves are debounced and incremental: only chats marked changed are
 * serialised, and only the ones whose JSON actually differs from the last save are sent
 * (`chatSaves.ts` keeps a fingerprint of each, not a copy). A marked chat that is gone is deleted.
 * A sweep (no id given) compares every chat and deletes the rows of chats gone: it serialises the
 * whole history, so it is only for when the chats cannot be named.
 * Remote projects' chats saved here also go to their environment (`remoteChats.ts`).
 *
 * With several windows (`utils/windows.ts`) each one knows only the chats it holds: it loads those
 * (`keep`), and a sweep deletes only rows it loaded or saved itself, never another window's chats.
 * Chats it hands to another window are forgotten (`forgetHistory`), not deleted. Only a window
 * given a `layout` saves one (the main window).
 */

/** Which saved chats this window takes (`all`, every chat read, is given to find a chat's parents). */
export type Keep = (t: Thread, all: readonly Lineage[]) => boolean

const saves = createSaves()
let source: SaveSource | null = null
let timer: ReturnType<typeof setTimeout> | null = null
let firstChangeAt = 0
/** Something other than an agent's streamed output is pending: it saves soon. */
let urgent = false
let queue: Promise<boolean> = Promise.resolve(true)
let reported = false

/**
 * Take these rows as this window's (`keep`): from now on they are compared, saved and deleted here.
 * One held already stays as it is.
 */
function remember(rows: LoadedRow[], lineage: readonly Lineage[], keep: Keep): Thread[] {
  const out: Thread[] = []
  for (const { t, json, changed } of rows) {
    if (saves.has(t.id) || !keep(t, lineage)) continue
    saves.remember(t, json, changed)
    out.push(t)
  }
  settleSoon()
  return out
}

const readChats = (ids: string[]) => call('chats_read', { ids })

let settling = false
/** Fingerprint the rows just loaded a little at a time, so their JSON can go and loading is not held up. */
function settleSoon() {
  if (settling) return
  settling = true
  const step = () => {
    if (saves.settle(12)) setTimeout(step, 30)
    else settling = false
  }
  setTimeout(step, 1000)
}

/**
 * Open the saved history: the layout, and its chats to be read (`utils/chatLoad.ts`), some of them `first` and then
 * the `rest`. Chats come back normalized; the ones that changed by it are saved once saving starts. Which chats are
 * this window's (`keep`) is decided when they have been read: another window may have opened meanwhile.
 */
export async function openHistory(normalize: (t: Thread) => Thread) {
  const index = await call('chats_index', {})
  const load = createChatLoad(index.chats, readChats, normalize)
  saves.setLayout(index.ui)
  let layout: unknown = null
  try { layout = index.ui ? JSON.parse(index.ui) : null } catch { /* default layout */ }
  return {
    layout,
    empty: !index.chats.length,
    async first(ids: readonly string[], keep: Keep): Promise<Thread[]> {
      const rows = await load.first(ids)
      return remember(rows, load.lineage(), keep)
    },
    /**
     * Every other chat. `removed`: the ones deleted while they were read. What was under those goes too: `orphans`,
     * whose rows are deleted by marking them changed. `failed`: how many chats could not be read (they stay on disk).
     */
    async rest(keep: Keep, removed: ReadonlySet<string>): Promise<{ threads: Thread[]; orphans: string[]; failed: number }> {
      const rows = await load.rest()
      const gone = withDescendants(load.lineage(), removed)
      const held = remember(rows, load.lineage(), keep)
      return { threads: held.filter(t => !gone.has(t.id)), orphans: held.filter(t => gone.has(t.id)).map(t => t.id), failed: load.failed() }
    },
    order: load.order,
  }
}

/**
 * Saved chats this window does not hold yet and now takes (`keep`), normalized: another window closed or
 * gave them up. Read after that window saved them.
 */
export async function loadMoreHistory(keep: Keep, normalize: (t: Thread) => Thread): Promise<Thread[]> {
  const { chats } = await call('chats_index', {})
  const load = createChatLoad(chats.filter(c => !saves.has(c.id)), readChats, normalize)
  const rows = await load.rest()
  return remember(rows, load.lineage(), keep)
}

/** These chats now belong to another window: stop comparing and saving them here (they are not deleted). */
export function forgetHistory(ids: Iterable<string>) {
  saves.forget(ids)
}

/** Start saving. Nothing is saved before this, so a save can never overwrite what was not loaded yet. */
export function attachHistory(s: SaveSource) {
  source = s
  if (typeof window !== 'undefined') {
    // Closing or reloading: send what is pending (the backend finishes it even if the page goes).
    window.addEventListener('beforeunload', () => { void flushHistory() })
    document.addEventListener('visibilitychange', () => { if (document.hidden) void flushHistory() })
  }
}

/**
 * Something changed: these chats (a deleted one included), or, none given, every chat (which also
 * drops deleted ones); and the layout. `streaming`: an agent's output as it comes, which saves less
 * often (see `STREAM_MAX_WAIT_MS`); anything else pending saves at the usual pace.
 */
export function markChanged(ids?: string | string[], streaming = false) {
  saves.mark(ids)
  if (!source) return
  const now = Date.now()
  if (!timer) { firstChangeAt = now; urgent = false }
  else clearTimeout(timer)
  if (!streaming) urgent = true
  timer = setTimeout(() => { void flushHistory() }, saveDelay(now, firstChangeAt, urgent))
}

/** Save what is pending now. Resolves true when everything up to now is on disk. */
export function flushHistory(): Promise<boolean> {
  if (timer) { clearTimeout(timer); timer = null }
  if (!source) return queue
  const batch = saves.collect(source)
  if (batch) {
    if (batch.changed.length || batch.remove.length) noteSaved(batch.changed, batch.remove)
    const { upsert, ui } = batch
    queue = queue.then(() => call('chats_save', { upsert, remove: batch.remove.map(r => r.id), ui }).then(
      () => true,
      (e) => {
        // Make the next save send all of it again rather than lose it.
        saves.failed(batch)
        if (!reported) { reported = true; console.error('Mango could not save the chat history:', e) }
        return false
      },
    ))
  }
  return queue
}

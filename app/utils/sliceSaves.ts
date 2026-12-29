import type { ChatRow } from '~/types/ipc'
import type { SliceRun } from '~/types/slices'
import { Lost } from '../slices/contract.ts'

/**
 * Writes the Orchestrator's runs to this computer's table (`orchestrations_save`), for `stores/slices.ts`: a moment after
 * they changed, only the ones that did, and only those this window may write. Plain, with everything it touches passed in:
 * `tests/slicesStore.test.ts` runs it with a disk that refuses.
 *
 * What holds: one write at a time, so that an older text never lands after a newer one. What a write could not save stays
 * due and is tried again by itself, so a full disk pauses nothing. Whoever needs to know waits with `checkpoint`.
 */

/** The same record changes many times a second while agents work. */
const SAVE_MS = 400
/** Between tries while the disk refuses; the last one again and again. */
const AGAIN_MS = [1000, 2000, 5000, 15_000]

export interface SaveDeps {
  /** The run as it is to be written (never with what the person did on top that its coordinator has not taken yet). */
  run(id: string): SliceRun | undefined
  /** This window saves the project's runs. */
  owns(run: SliceRun): boolean
  /** A coordinator has it: only a copy read from there is written, exactly as it was read. */
  held(id: string): boolean
  write(upsert: ChatRow[], remove: string[]): Promise<unknown>
  /** What this window changed is on the disk now, or gone from it: a remote project's goes to its environment. */
  saved(changed: SliceRun[], removed: string[]): void
  /** Why a run cannot be saved at the moment; null: it is saved again. */
  trouble(id: string, detail: string | null): void
  /** Calls `work` after `ms`; the returned function takes that back. */
  later(ms: number, work: () => void): () => void
}

export interface Saves {
  /** The run changed: written soon. */
  mark(id: string): void
  /** The run is deleted: its row goes. */
  remove(id: string): void
  /** The run as the table has it already. */
  read(id: string, json: string): void
  /** The table has had the run, by what this window read or wrote. */
  known(id: string): boolean
  /** Another window deleted it. */
  forget(id: string): void
  /** The run is a copy read from its environment: written, and not sent back there. */
  imported(id: string): void
  /** Resolves once the run as it is now, or newer, is written. Rejects only with `Lost`: this window may not write it. */
  checkpoint(id: string): Promise<void>
  /** Writes what is due now (the window closes). */
  flush(): Promise<void>
  /** A run deleted here stays deleted, whatever an older copy says. */
  removed(id: string): boolean
  /** Its environment did not delete it: it may come back from there. */
  back(id: string): void
}

interface Waiter { resolve(): void; reject(e: unknown): void }

export function createSaves(deps: SaveDeps): Saves {
  const written = new Map<string, string>()
  const dirty = new Set<string>()
  const copies = new Map<string, string>()
  const gone = new Set<string>()
  /** Deleted, and still in the table. */
  const leaving = new Set<string>()
  const waiting = new Map<string, Waiter[]>()
  const refused = new Set<string>()
  let cancel: (() => void) | null = null
  let failures = 0
  let writing: Promise<void> | null = null

  const wait = (id: string, more: Waiter[]) => waiting.set(id, [...waiting.get(id) ?? [], ...more])

  function schedule(ms: number): void {
    cancel?.()
    cancel = deps.later(ms, () => { cancel = null; void flush() })
  }
  /** While the disk refuses, a change does not bring the next try closer or push it away. */
  const soon = () => { if (!failures || !cancel) schedule(SAVE_MS) }

  /** What is due, or null when nothing is. Runs this window may not write are settled here. */
  function collect() {
    const upsert: ChatRow[] = []
    const changed: SliceRun[] = []
    const waiters = new Map<string, Waiter[]>()
    for (const id of dirty) {
      const mine = waiting.get(id) ?? []
      waiting.delete(id)
      const run = gone.has(id) ? undefined : deps.run(id)
      const data = run && JSON.stringify(run)
      const copy = copies.get(id)
      copies.delete(id)
      const isCopy = data !== undefined && data === copy
      if (!run || !data || !deps.owns(run) || (deps.held(id) && !isCopy)) {
        if (refused.delete(id)) deps.trouble(id, null)
        for (const w of mine) w.reject(new Lost('This window does not save the run any more.'))
        continue
      }
      if (written.get(id) === data) {
        for (const w of mine) w.resolve()
        continue
      }
      waiters.set(id, mine)
      upsert.push({ id, projectPath: run.projectPath, updatedAt: run.updatedAt, data })
      // Its text may change again before the write is through; what is sent on is read then.
      if (!isCopy) changed.push(run)
    }
    dirty.clear()
    const remove = [...leaving]
    leaving.clear()
    return upsert.length || remove.length ? { upsert, remove, changed, waiters } : null
  }

  async function writeDue(): Promise<void> {
    const due = collect()
    if (!due) return
    const { upsert, remove, changed, waiters } = due
    try {
      await deps.write(upsert, remove)
    } catch (e) {
      failures++
      const detail = e instanceof Error ? e.message : String(e)
      const own = new Set(changed.map(r => r.id))
      for (const row of upsert) {
        if (!own.has(row.id) && !copies.has(row.id)) copies.set(row.id, row.data)
        dirty.add(row.id)
        wait(row.id, waiters.get(row.id) ?? [])
        refused.add(row.id)
        deps.trouble(row.id, detail)
      }
      for (const id of remove) leaving.add(id)
      schedule(AGAIN_MS[Math.min(failures, AGAIN_MS.length) - 1]!)
      return
    }
    failures = 0
    for (const row of upsert) {
      written.set(row.id, row.data)
      if (refused.delete(row.id)) deps.trouble(row.id, null)
    }
    if (changed.length || remove.length) deps.saved(changed.filter(r => !gone.has(r.id)), remove)
    for (const list of waiters.values()) for (const w of list) w.resolve()
  }

  /** Starts at once when nothing is being written: a window that closes gets no second moment. */
  function flush(): Promise<void> {
    if (writing) return writing.then(() => (dirty.size && !failures ? flush() : undefined))
    cancel?.()
    cancel = null
    writing = writeDue().finally(() => { writing = null })
    return writing
  }

  return {
    mark(id) { dirty.add(id); soon() },
    remove(id) {
      gone.add(id)
      leaving.add(id)
      written.delete(id)
      dirty.add(id)
      soon()
    },
    read(id, json) { written.set(id, json) },
    known: id => written.has(id),
    forget(id) {
      written.delete(id)
      copies.delete(id)
    },
    imported(id) {
      const run = deps.run(id)
      if (!run) return
      copies.set(id, JSON.stringify(run))
      dirty.add(id)
      soon()
    },
    checkpoint(id) {
      return new Promise<void>((resolve, reject) => {
        wait(id, [{ resolve, reject }])
        dirty.add(id)
        // One try at once, also while the disk refuses: it may have been the last one that failed.
        void flush()
      })
    },
    flush,
    removed: id => gone.has(id),
    back: (id) => { gone.delete(id) },
  }
}

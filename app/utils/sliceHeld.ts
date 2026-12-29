import type { RunAction, SliceRun } from '~/types/slices'
import { act } from '../slices/apply.ts'

/**
 * Runs a coordinator in their environment has: this computer only reads them (`stores/slices.ts`). What the person does goes
 * to the coordinator and comes back with its next copy, which takes a moment. Until then the page shows the last copy
 * with the action applied on top of it.
 *
 * What holds: the copy as it was read (`copy`) is never changed, and it alone is saved or compared with the environment.
 * What is on top is only shown, and gone as soon as the coordinator's copy is as new, or does not come.
 */

/** What was sent and does not show in the coordinator's copy after this long did not fit there. */
const TAKEN_MS = 30_000

export interface Held {
  /** The run as last read. Undefined: no coordinator has it. */
  copy(id: string): SliceRun | undefined
  /** A copy read from the environment, or the one just handed over. What is to be shown for it. */
  take(run: SliceRun, now: number): SliceRun
  /** Puts an action on top. Null: it does not fit the run. */
  add(id: string, action: RunAction, now: number): { shown: SliceRun; key: number } | null
  /** It is with the coordinator. What is to be shown now: its copy may have come back before the word that it arrived. */
  sent(id: string, key: number, now: number): SliceRun | undefined
  /** It could not be sent: what is to be shown without it. */
  drop(id: string, key: number): SliceRun | undefined
  /** No coordinator has the run any more. What stands now: `last`, the copy just read, or else the one read before it. */
  release(id: string, last?: SliceRun): SliceRun | undefined
}

interface Entry { copy: SliceRun; shown: SliceRun; top: { key: number; action: RunAction; at: number; seq: number; sentAt?: number }[] }

const clone = (run: SliceRun): SliceRun => JSON.parse(JSON.stringify(run)) as SliceRun

export function createHeld(): Held {
  const all = new Map<string, Entry>()
  let keys = 0

  function show(e: Entry): SliceRun {
    if (!e.top.length) return (e.shown = e.copy)
    const shown = clone(e.copy)
    // One that does not fit any more is not shown, but may still be on its way.
    for (const t of e.top) act(shown, t.action, t.at)
    return (e.shown = shown)
  }

  return {
    copy: id => all.get(id)?.copy,
    take(run, now) {
      const e = all.get(run.id)
      if (!e) {
        all.set(run.id, { copy: run, shown: run, top: [] })
        return run
      }
      e.copy = run
      if (run.seq >= e.shown.seq) e.top = e.top.filter(t => t.sentAt === undefined)
      else e.top = e.top.filter(t => t.sentAt === undefined || now - t.sentAt < TAKEN_MS)
      return show(e)
    },
    add(id, action, now) {
      const e = all.get(id)
      if (!e || !act(clone(e.shown), action, now)) return null
      const key = ++keys
      const top = { key, action, at: now, seq: 0 }
      e.top.push(top)
      const shown = show(e)
      top.seq = shown.seq
      return { shown, key }
    },
    sent(id, key, now) {
      const e = all.get(id)
      const t = e?.top.find(x => x.key === key)
      if (!e || !t) return e?.shown
      t.sentAt = now
      if (e.copy.seq >= t.seq) e.top = e.top.filter(x => x !== t)
      return show(e)
    },
    drop(id, key) {
      const e = all.get(id)
      if (!e) return undefined
      e.top = e.top.filter(t => t.key !== key)
      return show(e)
    },
    release(id, last) {
      const stands = last ?? all.get(id)?.copy
      all.delete(id)
      return stands
    },
  }
}

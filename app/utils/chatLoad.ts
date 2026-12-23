import type { Thread } from '~/types/chat'
import type { ChatEntry } from '~/types/ipc'

/**
 * Reading the chat history in batches (`chatHistory.ts`), kept free of the backend so plain Node can test it.
 *
 * A history grows to hundreds of MB. One reply holding all of it stops working at the engine's longest string
 * (about 512 MB), and holds up the window long before that. So the backend lists the chats (`chats_index`), and they
 * are read by id: the ones on screen first (`first`), the others behind them (`rest`), `BATCH_BYTES` at a time, so
 * the window stays usable in between.
 */

/** How much one read asks for. A larger chat is read alone. */
export const BATCH_BYTES = 8 * 1024 * 1024
/** Sub-agents nest at most this deep (as `rootIds` in `windows.ts` follows them). */
const MAX_DEPTH = 32

/** A chat and the one it is under: enough to find a sub-agent's top-level chat. */
export type Lineage = Pick<Thread, 'id' | 'parentId'>

export interface LoadedRow {
  /** The chat as this build keeps it (`normalize`). */
  t: Thread
  /** Its JSON as on disk. */
  json: string
  /** Normalizing changed it: it has to be saved. */
  changed: boolean
}

/** The chats in reads of at most `max` bytes each, in order. */
export function planBatches(entries: readonly ChatEntry[], max = BATCH_BYTES): string[][] {
  const out: string[][] = []
  let size = 0
  for (const e of entries) {
    if (!out.length || size + e.size > max) { out.push([]); size = 0 }
    out.at(-1)!.push(e.id)
    size += e.size
  }
  return out
}

/** `ids` and every chat under them, however deep. */
export function withDescendants(lineage: readonly Lineage[], ids: Iterable<string>): Set<string> {
  const out = new Set(ids)
  if (!out.size) return out
  const parent = new Map(lineage.map(t => [t.id, t.parentId]))
  for (const { id } of lineage) {
    const path = [id]
    for (let up = parent.get(id); up && path.length <= MAX_DEPTH && !out.has(path.at(-1)!); up = parent.get(up)) path.push(up)
    const at = path.findIndex(x => out.has(x))
    for (const x of path.slice(0, Math.max(at, 0))) out.add(x)
  }
  return out
}

export function createChatLoad(entries: readonly ChatEntry[], read: (ids: string[]) => Promise<string[]>, normalize: (t: Thread) => Thread) {
  const place = new Map(entries.map((e, i) => [e.id, i]))
  /** Not read yet. */
  const left = new Map(entries.map(e => [e.id, e]))
  const lineage: Lineage[] = []
  /** Chats that could not be read (not damaged ones, which are skipped as always). */
  let failed = 0

  function parse(json: string): LoadedRow | null {
    try {
      const raw = JSON.parse(json) as Thread
      if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.messages)) return null
      lineage.push({ id: raw.id, parentId: raw.parentId })
      const t = normalize(raw)
      return { t, json, changed: JSON.stringify(t) !== json }
    } catch {
      return null // a damaged row is skipped, not fatal
    }
  }

  async function take(ids: string[]): Promise<LoadedRow[]> {
    const due = ids.map(id => left.get(id)).filter((e): e is ChatEntry => !!e)
    const out: LoadedRow[] = []
    for (const batch of planBatches(due)) {
      let rows: string[] = []
      try {
        rows = await read(batch)
      } catch {
        // One chat must not take the others of its batch with it.
        for (const id of batch) {
          try { rows.push(...await read([id])) } catch { failed++ }
        }
      }
      for (const id of batch) left.delete(id)
      for (const json of rows) {
        const row = parse(json)
        if (row) out.push(row)
      }
    }
    return out
  }

  return {
    /** These chats, with the chats they are under (a sub-agent works in its top-level chat's folder). */
    async first(ids: readonly string[]): Promise<LoadedRow[]> {
      const out: LoadedRow[] = []
      let want = [...new Set(ids)]
      for (let depth = 0; want.length && depth <= MAX_DEPTH; depth++) {
        const rows = await take(want)
        out.push(...rows)
        want = [...new Set(rows.map(r => r.t.parentId).filter((x): x is string => !!x && left.has(x)))]
      }
      return out
    },
    /** Every chat not read yet. */
    rest: (): Promise<LoadedRow[]> => take([...left.keys()]),
    /** Every chat read so far and the one it is under. */
    lineage: (): readonly Lineage[] => lineage,
    /** Chats in the order they are saved in; ones made since come last. */
    order<T extends { id: string }>(threads: readonly T[]): T[] {
      const at = (t: T) => place.get(t.id) ?? place.size
      return [...threads].sort((a, b) => at(a) - at(b))
    },
    failed: () => failed,
  }
}

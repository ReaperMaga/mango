/**
 * Changes for a planner server that it does not have yet, kept on this computer (`mango.data`): closing Mango while the
 * server cannot be reached loses nothing. They are sent when it can, under the id they had, so one that did arrive
 * before is not made twice.
 *
 * A change can be larger than one document of `mango.data` may be, so its JSON is kept in parts.
 */

import type { PluginDataApi } from '../host.ts'
import { isObject } from '../patch.ts'
import type { SourceOp } from './source.ts'

export interface Waiting {
  /** The mutation id. */
  readonly id: string
  /** The space and person it is for (`SourcePlace.key`). */
  readonly key: string
  /** The window that made it: while that one is open, no other sends it. */
  readonly by: string
  readonly at: number
  /** Its place among all of them, whichever window made them. */
  readonly number: number
  readonly deferred: boolean
  /** All of them in the server's space: a collection made here is nowhere else yet. */
  readonly ops: readonly SourceOp[]
  /** What is taken away on this computer once the server has them: something was moved there. */
  readonly then?: readonly SourceOp[]
}

export const OUTBOX = 'outbox'
/** Characters, at most three bytes each, and JSON inside of JSON doubles the quotes: well under 1 MB. */
const PART = 200_000

interface Part { of: string; part: number; parts: number; text: string }

function split(text: string): string[] {
  const out: string[] = []
  for (let at = 0; at < text.length;) {
    let end = Math.min(text.length, at + PART)
    // Not between the halves of a character.
    if (end < text.length && /[\uD800-\uDBFF]/.test(text[end - 1]!)) end--
    out.push(text.slice(at, end))
    at = end
  }
  return out
}

function isWaiting(v: unknown): v is Waiting {
  return isObject(v) && typeof v.id === 'string' && typeof v.key === 'string' && typeof v.by === 'string' && typeof v.at === 'number'
    && typeof v.number === 'number' && Array.isArray(v.ops) && (v.then === undefined || Array.isArray(v.then))
}

export class Outbox {
  private readonly data: PluginDataApi
  private readonly failed: (e: unknown) => void
  /** How many parts each has, to take them all away. */
  private readonly parts = new Map<string, number>()
  private last: Promise<unknown> = Promise.resolve()

  constructor(data: PluginDataApi, failed: (e: unknown) => void) {
    this.data = data
    this.failed = failed
  }

  private run<T>(work: () => Promise<T>, otherwise: T): Promise<T> {
    const job = this.last.then(work).catch((e: unknown) => {
      this.failed(e)
      return otherwise
    })
    this.last = job
    return job
  }

  /** Whether it is on the disk now. `instead`: the id it was there under, which goes in the same write. */
  put(w: Waiting, instead: string | null = null): Promise<boolean> {
    return this.run(async () => {
      const texts = split(JSON.stringify(w))
      const gone = (id: string, from = 0) => Array.from({ length: Math.max(0, (this.parts.get(id) ?? 0) - from) }, (_, i) => ({ op: 'delete' as const, collection: OUTBOX, id: `${id}.${from + i}` }))
      await this.data.write([
        ...texts.map((text, part) => ({ op: 'put' as const, collection: OUTBOX, id: `${w.id}.${part}`, data: { of: w.id, part, parts: texts.length, text } satisfies Part })),
        ...gone(w.id, texts.length),
        ...(instead && instead !== w.id ? gone(instead) : []),
      ])
      this.parts.set(w.id, texts.length)
      if (instead && instead !== w.id) this.parts.delete(instead)
      return true
    }, false)
  }

  remove(id: string): Promise<void> {
    return this.run(async () => {
      const n = this.parts.get(id)
      if (!n) return
      await this.data.write(Array.from({ length: n }, (_, i) => ({ op: 'delete' as const, collection: OUTBOX, id: `${id}.${i}` })))
      this.parts.delete(id)
    }, undefined)
  }

  /** What waits for this space, in the order it was made. */
  list(key: string): Promise<Waiting[]> {
    return this.run(async () => {
      const found = new Map<string, Part[]>()
      for (const doc of await this.data.list<Part>(OUTBOX)) {
        const p = doc.data
        if (!isObject(p) || typeof p.of !== 'string' || typeof p.part !== 'number' || typeof p.text !== 'string') continue
        found.set(p.of, [...found.get(p.of) ?? [], p as unknown as Part])
      }
      const out: Waiting[] = []
      for (const [id, parts] of found) {
        if (parts.length !== parts[0]!.parts) continue
        let w: unknown
        try {
          w = JSON.parse(parts.sort((a, b) => a.part - b.part).map(p => p.text).join(''))
        } catch {
          continue
        }
        if (!isWaiting(w) || w.key !== key) continue
        this.parts.set(id, parts.length)
        out.push(w)
      }
      return out.sort((a, b) => a.number - b.number)
    }, [])
  }

  /** Until everything asked for so far is on the disk. */
  async settled(): Promise<void> {
    await this.last
  }
}

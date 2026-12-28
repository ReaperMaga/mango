/**
 * The unpacked bytes of a gzip file, one after another. The file is asked for a piece at a time and nothing is kept, so its size does
 * not matter; the window gets a turn every few milliseconds.
 */

import { cancelled } from '../data/shape.ts'
import { SourceError } from '../data/source.ts'
import { strings } from './strings.ts'

/** Where a package is read from: a file of the browser, of this computer, or of a collection (`store.content.pieces`). */
export interface PackageInput {
  /** The same for the same content; missing where nobody can say. */
  readonly id?: string
  readonly name: string
  readonly size: number
  slice(at: number, length: number, signal?: AbortSignal): Promise<Blob>
  /** Fetches what has to be here first. */
  prepare?(t: { signal?: AbortSignal; progress?: (done: number, total: number) => void }): Promise<void>
}

const FETCH = 4 * 1024 * 1024
/** Small, as the browser unpacks one of these without a pause. */
const FEED = 64 * 1024
/** How long the window waits at most. */
const TURN = 8

export const damaged = () => new SourceError('invalid', strings.damaged)

function pause(): Promise<void> {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => { port1.close(); done() }
    port2.postMessage(0)
  })
}

export interface GunzipOptions {
  signal?: AbortSignal
  /** How much of the file was read. */
  progress?: (done: number, total: number) => void
  /** Unpacked bytes it may have. */
  most?: number
}

export class Gunzip {
  /** Unpacked bytes handed out. */
  at = 0
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>
  private readonly signal?: AbortSignal
  private readonly most: number
  private rest: Uint8Array = new Uint8Array(0)
  private total = 0
  private turn = performance.now()
  /** Why the file itself could not be read. */
  private unread: unknown = null

  constructor(input: PackageInput, options: GunzipOptions = {}) {
    if (typeof DecompressionStream === 'undefined') throw new SourceError('invalid', strings.noUnpacking)
    const { signal, progress } = options
    this.signal = signal
    this.most = options.most ?? Infinity
    let at = 0
    let piece: Uint8Array<ArrayBuffer> = new Uint8Array(0)
    let used = 0
    const packed = new ReadableStream<Uint8Array<ArrayBuffer>>({
      pull: async (to) => {
        try {
          if (used === piece.length) {
            const length = Math.min(FETCH, input.size - at)
            if (!length) return to.close()
            piece = new Uint8Array(await (await input.slice(at, length, signal)).arrayBuffer())
            if (piece.length !== length) throw new SourceError('invalid', strings.changed)
            at += length
            used = 0
          }
          to.enqueue(piece.subarray(used, used += Math.min(FEED, piece.length - used)))
          progress?.(at - piece.length + used, input.size)
        } catch (e) {
          this.unread = e
          to.error(e)
        }
      },
    }, { highWaterMark: 1 })
    this.reader = packed.pipeThrough(new DecompressionStream('gzip')).getReader()
  }

  /** The next bytes, at most `most` of them; null at the end, whatever some tools put behind it. Good until the next call. */
  async some(most: number): Promise<Uint8Array | null> {
    while (!this.rest.length) {
      if (this.signal?.aborted) throw cancelled()
      if (performance.now() - this.turn > TURN) {
        await pause()
        this.turn = performance.now()
      }
      let next: ReadableStreamReadResult<Uint8Array>
      try {
        next = await this.reader.read()
      } catch (e) {
        if (this.signal?.aborted) throw cancelled()
        // Only what each browser says tells this from damage.
        if (e instanceof Error && /junk|trailing|extra bytes/i.test(e.message)) return null
        throw this.unread ?? damaged()
      }
      if (next.done) return null
      this.rest = next.value
      this.total += next.value.length
      if (this.total > this.most) throw new SourceError('invalid', strings.tooLarge)
    }
    const out = this.rest.subarray(0, most)
    this.rest = this.rest.subarray(out.length)
    this.at += out.length
    return out
  }

  /** Exactly `length` bytes, only for what is small; null at the end, and an error when it ends in between. */
  async take(length: number): Promise<Uint8Array<ArrayBuffer> | null> {
    const out = new Uint8Array(length)
    let at = 0
    while (at < length) {
      const next = await this.some(length - at)
      if (!next) {
        if (at) throw damaged()
        return null
      }
      out.set(next, at)
      at += next.length
    }
    return out
  }

  async skip(length: number): Promise<void> {
    for (let left = length; left > 0;) {
      const next = await this.some(left)
      if (!next) throw damaged()
      left -= next.length
    }
  }

  /** To its end, where gzip says whether all of it was right. */
  async finish(): Promise<void> {
    while (await this.some(Infinity)) { /* nothing in there is wanted */ }
  }

  close() { void this.reader.cancel().catch(() => {}) }
}

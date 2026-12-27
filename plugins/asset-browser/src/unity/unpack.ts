/**
 * Hands out the content of files in a package while it is unpacked once from its start to its end. They are asked for in the order
 * they are in (`UploadFile.inTurn`), so little has to be kept: what is asked for later than its turn, or again after a failure, is
 * found by another pass.
 */

import { cancelled } from '../data/shape.ts'
import { SourceError } from '../data/source.ts'
import { Gunzip, type PackageInput } from './gunzip.ts'
import { mostBytes, type Part } from './package.ts'
import { strings } from './strings.ts'
import { Tar } from './tar.ts'

/** Up to here a file is kept as a whole when it comes by; larger ones only while they are taken away. */
const WHOLE = 8 * 1024 * 1024
const KEPT = 64 * 1024 * 1024
/** How long a large file whose turn it is waits to be asked for, while others already wait for what is behind it. */
const PATIENCE = 3000

interface Ask {
  at: number
  length: number
  done(blob: Blob): void
  fail(e: unknown): void
}
interface Wanted {
  readonly part: Part
  /** Somebody may still ask for it. */
  open: boolean
  asks: Ask[]
  whole: Blob | null
  /** What was handed out last: a connection that broke asks for it again. */
  last: { at: number; blob: Blob } | null
}

export interface UnpackOptions {
  whole?: number
  kept?: number
  patience?: number
}

export class Unpacker {
  private readonly input: PackageInput
  private readonly wanted: Map<number, Wanted>
  /** Those someone waits for, and how many may still be asked for. */
  private readonly asked = new Set<Wanted>()
  private open: number
  private readonly whole: number
  private readonly most: number
  private readonly patience: number
  private readonly abort = new AbortController()
  private tar: Tar | null = null
  private running = false
  private kept = 0
  /** The package is not what it was when it was listed: no pass will find the rest. */
  private broken: SourceError | null = null
  /** Called when something was asked for or let go. */
  private wake: (() => void) | null = null
  /** How often the package was begun: for the tests. */
  passes = 0

  constructor(input: PackageInput, parts: Iterable<Part>, options: UnpackOptions = {}) {
    this.input = input
    this.wanted = new Map(Array.from(parts, part => [part.index, { part, open: true, asks: [], whole: null, last: null }]))
    this.open = this.wanted.size
    this.whole = options.whole ?? WHOLE
    this.most = options.kept ?? KEPT
    this.patience = options.patience ?? PATIENCE
  }

  /** Whoever begins with a file takes it to its end or lets it go: until then nothing behind a large one is reached. */
  read(part: Part, at: number, length: number): Promise<Blob> {
    const w = this.wanted.get(part.index)
    if (this.abort.signal.aborted || !w) return Promise.reject(cancelled())
    if (this.broken) return Promise.reject(this.broken)
    const wanted = Math.max(0, Math.min(length, part.size - at))
    if (!wanted) return Promise.resolve(new Blob([]))
    if (!w.open) this.open++
    w.open = true
    if (w.whole) return Promise.resolve(w.whole.slice(at, at + wanted))
    if (w.last && at >= w.last.at && at + wanted <= w.last.at + w.last.blob.size) return Promise.resolve(w.last.blob.slice(at - w.last.at, at - w.last.at + wanted))
    return new Promise((done, fail) => {
      w.asks.push({ at, length: wanted, done, fail })
      this.asked.add(w)
      this.nudge()
      if (!this.running) void this.run()
    })
  }

  /** Nobody needs this one for now. The package is closed once that is so for all of them. */
  release(part: Part) {
    const w = this.wanted.get(part.index)
    if (!w?.open) return
    w.open = false
    this.open--
    if (w.whole) this.kept -= w.whole.size
    w.whole = w.last = null
    this.refuse(w, cancelled())
    this.nudge()
    if (!this.open) this.rewind()
  }

  close() {
    this.abort.abort()
    for (const w of this.asked) this.refuse(w, cancelled())
    this.nudge()
    this.rewind()
  }

  private refuse(w: Wanted, why: unknown) {
    this.asked.delete(w)
    for (const a of w.asks.splice(0)) a.fail(why)
  }

  private rewind() {
    this.tar?.close()
    this.tar = null
  }

  private nudge() {
    const wake = this.wake
    this.wake = null
    wake?.()
  }

  /** Until something was asked for or let go, or some time is over. */
  private news(ms?: number): Promise<void> {
    return new Promise((done) => {
      const timer = ms === undefined ? undefined : setTimeout(done, ms)
      this.wake = () => { clearTimeout(timer); done() }
    })
  }

  /** Goes on for as long as someone waits. */
  private async run() {
    this.running = true
    try {
      while (this.asked.size) {
        const here = this.tar?.current ?? -1
        if (!this.tar || ![...this.asked].some(w => w.part.index > here)) this.begin()
        const tar = this.tar!
        try {
          await this.step(tar)
        } catch (e) {
          // Closed meanwhile, as nobody waited: whoever does now begins anew.
          if (this.tar === tar) throw e
        }
      }
    } catch (e) {
      this.rewind()
      if (e instanceof SourceError && e.kind === 'invalid') this.broken = e
      const why = this.abort.signal.aborted ? cancelled() : e
      for (const w of [...this.asked]) this.refuse(w, why)
    } finally {
      this.running = false
    }
  }

  private begin() {
    this.rewind()
    this.passes++
    this.tar = new Tar(new Gunzip(this.input, { signal: this.abort.signal, most: mostBytes(this.input.size) }))
  }

  private async step(tar: Tar) {
    const m = await tar.next()
    if (this.tar !== tar) return
    // It was all there when it was listed.
    if (!m) throw new SourceError('invalid', strings.changed)
    const w = this.wanted.get(m.index)
    if (!w?.open || w.whole) return
    if (m.size !== w.part.size) throw new SourceError('invalid', strings.changed)
    if (m.size <= this.whole && this.kept + m.size <= this.most) {
      const blob = new Blob([await tar.rest()])
      if (!w.open) return
      w.whole = blob
      this.kept += blob.size
      this.asked.delete(w)
      for (const a of w.asks.splice(0)) a.done(blob.slice(a.at, a.at + a.length))
      return
    }
    for (const end = Date.now() + this.patience; w.open && !w.asks.length && Date.now() < end;) await this.news(end - Date.now())
    await this.pass(tar, w)
  }

  /** A file that is taken away piece by piece. Asked for something that went by already, it waits for the next pass. */
  private async pass(tar: Tar, w: Wanted) {
    for (let at = 0; at < w.part.size;) {
      const ask = w.asks[0]
      if (!w.open || !ask || ask.at < at || this.tar !== tar) return
      await tar.skip(ask.at - at)
      const blob = new Blob([await tar.take(ask.length)])
      at = ask.at + blob.size
      if (!w.asks.includes(ask)) return
      w.asks.splice(w.asks.indexOf(ask), 1)
      if (!w.asks.length) this.asked.delete(w)
      w.last = { at: ask.at, blob }
      ask.done(blob)
      while (at < w.part.size && w.open && !w.asks.length && this.tar === tar) await this.news()
    }
  }
}

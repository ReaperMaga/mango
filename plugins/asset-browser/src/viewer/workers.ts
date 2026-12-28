/** Gives jobs to `model.worker.ts`, and does them here when there is no worker. */
import { decodePicture } from './decode.ts'
import { abortError, LIMITS, throwIfAborted, ViewerError, type ModelFormat } from './formats.ts'
import { unpackModel } from './pack.ts'
import { parseModel, type Ask, type Parsed } from './parse.ts'
import { shrink } from './pixels.ts'
import type { Decoded, Encoded, FromWorker, Job, PictureWish, ToWorker } from './protocol.ts'
import type { ViewerHost } from './types.ts'

/** The worker could not do it for a reason that is not the file's. */
class NoWorker extends Error {}

/** Workers kept at once: one for what the person opened, one for thumbnails, one for a picture beside them. */
const MAX = 3
const IDLE = 15_000

export class Workers {
  private readonly host: ViewerHost
  private idle: { worker: Worker; timer: ReturnType<typeof setTimeout> }[] = []
  private busy = 0
  private readonly waiting: (() => void)[] = []
  /** Starting one failed: nothing here will make the next one start. */
  private none = false
  private gone = false

  constructor(host: ViewerHost) {
    this.host = host
  }

  async model(format: ModelFormat, name: string, blob: Blob, ask: Ask, signal?: AbortSignal): Promise<Parsed> {
    try {
      const reply = await this.run({ kind: 'model', format, name, blob }, ask, signal)
      if ('model' in reply) return unpackModel(reply.model)
      throw new NoWorker()
    } catch (error) {
      if (!(error instanceof NoWorker)) throw error
      const buffer = await blob.arrayBuffer()
      throwIfAborted(signal)
      return parseModel(format, name, buffer, ask)
    }
  }

  async picture(ext: string, blob: Blob, wish: PictureWish, signal?: AbortSignal): Promise<Decoded | Encoded> {
    try {
      const reply = await this.run({ kind: 'picture', ext, blob, ...wish }, async () => null, signal)
      if ('decoded' in reply) return reply.decoded
      throw new NoWorker()
    } catch (error) {
      if (!(error instanceof NoWorker)) throw error
      const buffer = await blob.arrayBuffer()
      throwIfAborted(signal)
      const decoded = decodePicture(ext, buffer)
      return 'blocks' in decoded ? decoded : shrink(decoded, wish.side)
    }
  }

  private async take(): Promise<Worker> {
    while (this.busy >= MAX) await new Promise<void>(resolve => this.waiting.push(resolve))
    if (this.none || this.gone) throw new NoWorker()
    this.busy++
    const kept = this.idle.pop()
    if (kept) {
      clearTimeout(kept.timer)
      return kept.worker
    }
    const worker = await this.host.worker().catch(() => null)
    if (worker) return worker
    this.none = true
    this.free()
    throw new NoWorker()
  }

  private free(): void {
    this.busy--
    this.waiting.shift()?.()
  }

  private async run(job: Job, ask: Ask, signal?: AbortSignal): Promise<Extract<FromWorker, { model: unknown } | { decoded: unknown }>> {
    throwIfAborted(signal)
    const worker = await this.take()
    let started = false
    let whole = false
    let stop = () => {}
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await new Promise((resolve, reject) => {
        stop = () => reject(abortError())
        if (signal?.aborted) return stop()
        signal?.addEventListener('abort', stop, { once: true })
        const send = (message: ToWorker) => worker.postMessage(message)
        // A script that never loads says nothing at all in some webviews.
        timer = setTimeout(() => {
          this.none = true
          reject(new NoWorker())
        }, 15_000)
        worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
          if ('started' in data) {
            started = true
            clearTimeout(timer)
            timer = setTimeout(() => reject(new ViewerError('This file took too long to read.')), LIMITS.time)
          } else if ('want' in data) {
            const { ask: n } = data
            ask(data.want).then(found => send({ found, ask: n }), () => send({ found: null, ask: n }))
          } else if ('failed' in data) {
            whole = !data.own
            reject(data.own ? new NoWorker() : new ViewerError(data.failed, data.lacks))
          } else {
            whole = true
            resolve(data)
          }
        }
        worker.onmessageerror = () => reject(new NoWorker())
        worker.onerror = event => {
          event.preventDefault()
          if (!started) this.none = true
          // It died over the file: here it would take the window with it.
          reject(started ? new ViewerError('This file is too large to show, or damaged.') : new NoWorker())
        }
        send({ job })
      })
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      worker.onmessage = worker.onerror = worker.onmessageerror = null
      if (whole && !this.gone) this.keep(worker)
      else worker.terminate()
      this.free()
    }
  }

  private keep(worker: Worker): void {
    const entry = {
      worker,
      timer: setTimeout(() => {
        this.idle = this.idle.filter(e => e !== entry)
        worker.terminate()
      }, IDLE),
    }
    this.idle.push(entry)
  }

  dispose(): void {
    this.gone = true
    for (const { worker, timer } of this.idle) {
      clearTimeout(timer)
      worker.terminate()
    }
    this.idle = []
  }
}

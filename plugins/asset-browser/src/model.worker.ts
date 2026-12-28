/** Reads models and pictures away from the window, which stays free to draw. */
import { decodePicture } from './viewer/decode.ts'
import { opaque, shrink } from './viewer/pixels.ts'
import { sentence } from './viewer/formats.ts'
import { packModel } from './viewer/pack.ts'
import { parseModel } from './viewer/parse.ts'
import type { Decoded, Encoded, FromWorker, Job, ToWorker } from './viewer/protocol.ts'

interface Scope {
  onmessage: ((event: MessageEvent<ToWorker>) => void) | null
  postMessage(message: FromWorker, transfer?: Transferable[]): void
}
const scope = self as unknown as Scope

let answer: ((blob: Blob | null) => void) | null = null

scope.onmessage = event => {
  if ('job' in event.data) void work(event.data.job)
  else answer?.(event.data.found)
}

const ask = (path: string) => new Promise<Blob | null>(resolve => {
  answer = resolve
  scope.postMessage({ want: path })
})

async function work(job: Job) {
  scope.postMessage({ started: true })
  try {
    const buffer = await job.blob.arrayBuffer()
    if (job.kind === 'model') {
      const { model, transfer } = packModel(await parseModel(job.format, job.name, buffer, ask))
      scope.postMessage({ model }, transfer)
    } else {
      const full = decodePicture(job.ext, buffer)
      const decoded = 'blocks' in full ? full : shrink(full, job.side)
      const encoded = job.encode ? await encode(decoded).catch(() => null) : null
      if (encoded) scope.postMessage({ decoded: encoded })
      else scope.postMessage({ decoded }, ['blocks' in decoded ? decoded.blocks.buffer : decoded.data.buffer])
    }
  } catch (error) {
    scope.postMessage({ failed: sentence(error), own: error instanceof ReferenceError || (error instanceof DOMException && error.name === 'DataCloneError') })
  }
}

async function encode(decoded: Decoded): Promise<Encoded | null> {
  if ('blocks' in decoded || typeof OffscreenCanvas === 'undefined') return null
  const { width, height, data } = decoded
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  if (!context) return null
  context.putImageData(new ImageData(data, width, height), 0, 0)
  const blob = await canvas.convertToBlob({ type: 'image/png' })
  return { width, height, alpha: !opaque(data), blob }
}

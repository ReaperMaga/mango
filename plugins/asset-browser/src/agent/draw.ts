/** Pictures as a model gets them: small enough to send, large enough to see what is on them. */

import type { Picture } from '../viewer/types.ts'

/** What `previews.ts` needs drawn; the tests have their own. */
export interface Draw {
  picture(p: Picture): Promise<{ image: Blob; note: string }>
  waveform(peaks: ArrayLike<number>, duration: number | undefined): Promise<Blob>
}

/** More pixels than this models scale down themselves. */
export const SIDE = 1024
/** Smaller ones are drawn larger, pixel by pixel: nobody sees anything on an icon of 16. */
const SMALL = 256

/** What a picture is drawn at; `times`: how many pixels each of its own becomes, 1 when it was not made larger. */
export function sizeFor(width: number, height: number): { width: number; height: number; times: number } {
  const longest = Math.max(width, height)
  const times = longest <= SMALL ? Math.max(1, Math.floor((SIDE / 2) / longest)) : 1
  const by = longest > SIDE ? SIDE / longest : times
  return { width: Math.max(1, Math.round(width * by)), height: Math.max(1, Math.round(height * by)), times }
}

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('There is no memory left to draw it.')
  return { canvas, context }
}

/** Whether anything in these pixels is not solid. */
export function seeThrough(pixels: ArrayLike<number>): boolean {
  for (let i = 3; i < pixels.length; i += 4) if (pixels[i]! < 250) return true
  return false
}

async function written(canvas: HTMLCanvasElement, type: string): Promise<Blob> {
  const blob = await new Promise<Blob | null>(done => canvas.toBlob(done, type, 0.88))
  canvas.width = canvas.height = 0
  if (!blob) throw new Error('The picture could not be made.')
  return blob
}

async function loaded(blob: Blob): Promise<{ image: HTMLImageElement; close(): void }> {
  const url = URL.createObjectURL(blob)
  // As an image nothing in an SVG runs or is fetched.
  const image = new Image()
  image.src = url
  try {
    await image.decode()
  } catch {
    URL.revokeObjectURL(url)
    throw new Error('It is damaged, or not what its name says.')
  }
  return { image, close: () => URL.revokeObjectURL(url) }
}

export const draw: Draw = {
  async picture(p) {
    const { width, height, times } = sizeFor(p.width, p.height)
    const { image, close } = await loaded(p.blob)
    try {
      const { canvas, context } = surface(width, height)
      context.imageSmoothingEnabled = times === 1
      context.imageSmoothingQuality = 'high'
      context.drawImage(image, 0, 0, width, height)
      // Many pictures could be transparent and are not anywhere.
      const clear = p.alpha && seeThrough(context.getImageData(0, 0, width, height).data)
      if (clear) {
        context.globalCompositeOperation = 'destination-over'
        const square = 16
        for (let y = 0; y < height; y += square) {
          for (let x = 0; x < width; x += square) {
            context.fillStyle = (x + y) / square % 2 ? '#c4c4c4' : '#ffffff'
            context.fillRect(x, y, square, square)
          }
        }
      }
      const note = [
        width < p.width ? `shown at ${width} x ${height}` : times > 1 ? `shown ${times} times its size` : '',
        clear ? 'the checkerboard is transparency, not in the file' : '',
      ].filter(Boolean).join('; ')
      // JPEG would blur the edges of single pixels.
      return { image: await written(canvas, times > 1 ? 'image/png' : 'image/jpeg'), note }
    } finally {
      close()
    }
  },

  async waveform(peaks, duration) {
    const [width, height, foot] = [900, 200, 24]
    const { canvas, context } = surface(width, height)
    context.fillStyle = '#ffffff'
    context.fillRect(0, 0, width, height)
    const middle = (height - foot) / 2
    context.fillStyle = '#2f6fb5'
    for (let x = 0; x < width; x++) {
      // Every part of the sound under this column: a short click is not lost.
      let top = 0
      const to = Math.max(Math.floor((x * peaks.length) / width) + 1, Math.floor(((x + 1) * peaks.length) / width))
      for (let i = Math.floor((x * peaks.length) / width); i < to && i < peaks.length; i++) top = Math.max(top, peaks[i]!)
      const half = Math.max(0.5, Math.min(1, top) * (middle - 4))
      context.fillRect(x, middle - half, 1, half * 2)
    }
    if (duration) {
      context.fillStyle = '#333333'
      context.font = '13px sans-serif'
      const step = stepFor(duration)
      for (let i = 0; i * step <= duration; i++) {
        const x = (i * step / duration) * width
        context.fillRect(Math.min(x, width - 1), height - foot, 1, 5)
        const label = `${Number((i * step).toPrecision(6))} s`
        context.fillText(label, Math.min(x + 3, width - context.measureText(label).width - 2), height - 6)
      }
    }
    return written(canvas, 'image/png')
  },
}

/** Seconds between two marks: a round number, and at most ten of them. */
export function stepFor(duration: number): number {
  const rough = duration / 10
  const ten = 10 ** Math.floor(Math.log10(rough))
  return ([1, 2, 5, 10].find(n => n * ten >= rough) ?? 10) * ten
}

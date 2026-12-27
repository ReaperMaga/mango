/** Any picture as something the browser shows, and as a thumbnail. */
import type { Pixels } from './blend.ts'
import type { Decoders } from './decoders.ts'
import { checkSize, damaged, extOf, isDecoded, isNative, isPicture, LIMITS, mimeOf, throwIfAborted, tooLarge } from './formats.ts'
import type { Offscreen } from './offscreen.ts'
import { opaque, shrink } from './pixels.ts'
import type { Encoded, PictureWish } from './protocol.ts'
import { formatOf, HEAD, pictureSize, type Size } from './sniff.ts'
import type { Picture } from './types.ts'
import type { Workers } from './workers.ts'

export interface PictureTools { workers: Workers; offscreen: Offscreen; decoders: Decoders }

/** For the formats browsers do not know: pixels, or a PNG when one was wished for and could be made on the way. */
export async function decodeAny(ext: string, blob: Blob, wish: PictureWish, tools: PictureTools, signal?: AbortSignal): Promise<Pixels | Encoded> {
  if (blob.size > LIMITS.pictureBytes) throw tooLarge()
  if (ext === 'ktx2') {
    const buffer = await blob.arrayBuffer()
    throwIfAborted(signal)
    return tools.offscreen.use(async ({ renderer }) => {
      const texture = await tools.decoders.texture(renderer, buffer)
      return shrink(await tools.offscreen.texture(texture), wish.side)
    })
  }
  const decoded = await tools.workers.picture(ext, blob, wish, signal)
  throwIfAborted(signal)
  return 'blocks' in decoded ? shrink(await tools.offscreen.blocks(decoded), wish.side) : decoded
}

const headOf = async (blob: Blob) => new Uint8Array(await blob.slice(0, HEAD).arrayBuffer())

/** What a file really is: its first bytes win over its name. */
export function formatFor(name: string, head: Uint8Array): string {
  const ext = extOf(name)
  return formatOf(head, isPicture(ext) ? ext : '')
}

/** The size a picture is shown at; decodes it only when its header does not say. */
async function measure(blob: Blob, head: Uint8Array): Promise<Size> {
  const known = pictureSize(head)
  if (known?.width && known.height) return known
  const image = await loadImage(blob)
  // An SVG without a size of its own fills what it is given.
  return { width: image.naturalWidth || 512, height: image.naturalHeight || 512, alpha: true }
}

export async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  try {
    const image = new Image()
    image.src = url
    await image.decode().catch(() => { throw damaged() })
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

/** With the type its bytes say: an `<img>` shows an SVG only when it is named as one. */
const typed = (blob: Blob, ext: string) => (blob.type === mimeOf(ext) ? blob : blob.slice(0, blob.size, mimeOf(ext)))

export async function openPicture(name: string, blob: Blob, tools: PictureTools, signal?: AbortSignal): Promise<Picture> {
  throwIfAborted(signal)
  const head = await headOf(blob)
  const ext = formatFor(name, head)
  if (isNative(ext)) {
    const shown = typed(blob, ext)
    const size = await measure(shown, head)
    throwIfAborted(signal)
    return { blob: shown, ...size }
  }
  if (!isDecoded(ext)) throw damaged()
  const decoded = await decodeAny(ext, blob, { encode: true, side: 8192 }, tools, signal)
  if ('blob' in decoded) return decoded
  const { canvas, context } = surface(decoded.width, decoded.height)
  context.putImageData(new ImageData(decoded.data, decoded.width, decoded.height), 0, 0)
  const png = await toBlob(canvas, 'image/png')
  canvas.width = canvas.height = 0
  throwIfAborted(signal)
  if (!png) throw tooLarge()
  return { blob: png, width: decoded.width, height: decoded.height, alpha: !opaque(decoded.data) }
}

export const THUMB = 320
const MOST = 256 * 1024

function surface(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const context = canvas.getContext('2d')
  if (!context) throw tooLarge()
  context.imageSmoothingQuality = 'high'
  return { canvas, context }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, quality))

/** `source` scaled into 320 × 320, never larger than it is; under 256 KB in whatever this browser can write. */
export async function thumbnail(source: CanvasImageSource, width: number, height: number, alpha: boolean): Promise<Blob | null> {
  for (let side = THUMB; side >= 80; side = Math.round(side * 0.7)) {
    const by = Math.min(1, side / Math.max(width, height))
    const { canvas, context } = surface(Math.max(1, Math.round(width * by)), Math.max(1, Math.round(height * by)))
    context.drawImage(source, 0, 0, canvas.width, canvas.height)
    let blob = await toBlob(canvas, 'image/webp', 0.86)
    // WebKit writes no WebP and gives a PNG instead.
    if (blob?.type !== 'image/webp' && !alpha) blob = await toBlob(canvas, 'image/jpeg', 0.86)
    canvas.width = canvas.height = 0
    if (blob && blob.size < MOST) return blob
  }
  return null
}

/** A thumbnail and the picture's real size. */
export async function lookAtPicture(name: string, blob: Blob, tools: PictureTools, signal?: AbortSignal): Promise<Size & { thumb: Blob | null }> {
  const head = await headOf(blob)
  const ext = formatFor(name, head)
  if (isNative(ext)) {
    const shown = typed(blob, ext)
    const size = await measure(shown, head)
    checkSize(size.width, size.height)
    throwIfAborted(signal)
    const by = Math.min(1, (THUMB * 2) / Math.max(size.width, size.height))
    // Scaled while it is decoded, away from this thread; twice the size, so that the last step stays sharp.
    const resize = by < 1 && ext !== 'svg'
      ? { resizeWidth: Math.max(1, Math.round(size.width * by)), resizeHeight: Math.max(1, Math.round(size.height * by)), resizeQuality: 'medium' as const }
      : undefined
    const image = ext === 'svg'
      ? await loadImage(shown)
      : await createImageBitmap(shown, resize).catch(() => loadImage(shown))
    throwIfAborted(signal)
    try {
      return { ...size, thumb: await thumbnail(image, size.width, size.height, size.alpha) }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'SecurityError') return { ...size, thumb: null }
      throw error
    } finally {
      if ('close' in image) image.close()
    }
  }
  if (!isDecoded(ext)) throw damaged()
  // The size the thumbnail does not show is the one `info` tells: the smaller picture knows nothing of it.
  const decoded = await decodeAny(ext, blob, { encode: false, side: LIMITS.side }, tools, signal)
  if ('blob' in decoded) throw damaged()
  const { width, height } = decoded
  const alpha = !opaque(decoded.data)
  const small = shrink(decoded, THUMB * 2)
  return { width, height, alpha, thumb: await pixelsThumbnail(small, alpha) }
}

export async function pixelsThumbnail(pixels: Pixels, alpha: boolean): Promise<Blob | null> {
  const { canvas, context } = surface(pixels.width, pixels.height)
  context.putImageData(new ImageData(pixels.data, pixels.width, pixels.height), 0, 0)
  const thumb = await thumbnail(canvas, pixels.width, pixels.height, alpha)
  canvas.width = canvas.height = 0
  return thumb
}

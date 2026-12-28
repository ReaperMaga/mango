/** Small work on plain pixels. Pure. */
import type { Pixels } from './blend.ts'

export function opaque(data: Uint8ClampedArray): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false
  return true
}

/** At most `side` along either edge, each pixel the average of those it stands for; alpha counts as weight. */
export function shrink(from: Pixels, side: number): Pixels {
  const by = Math.ceil(Math.max(from.width, from.height) / side)
  if (by <= 1) return from
  const width = Math.max(1, Math.floor(from.width / by))
  const height = Math.max(1, Math.floor(from.height / by))
  const data = new Uint8ClampedArray(width * height * 4)
  const spanX = Math.min(by, from.width), spanY = Math.min(by, from.height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let r = 0, g = 0, b = 0, a = 0
      for (let v = 0; v < spanY; v++) {
        let p = ((y * by + v) * from.width + x * by) * 4
        for (let u = 0; u < spanX; u++, p += 4) {
          const w = from.data[p + 3]!
          r += from.data[p]! * w; g += from.data[p + 1]! * w; b += from.data[p + 2]! * w; a += w
        }
      }
      const o = (y * width + x) * 4
      if (a) { data[o] = r / a; data[o + 1] = g / a; data[o + 2] = b / a }
      data[o + 3] = a / (spanX * spanY)
    }
  }
  return { width, height, data }
}

/** The top left part. */
export function crop(from: Pixels, width: number, height: number): Pixels {
  if (width >= from.width && height >= from.height) return from
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) data.set(from.data.subarray(y * from.width * 4, (y * from.width + width) * 4), y * width * 4)
  return { width, height, data }
}

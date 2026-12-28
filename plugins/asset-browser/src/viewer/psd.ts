/**
 * Photoshop files: the flattened picture at their end, which Photoshop writes unless told not to. Layers are skipped.
 * 8 and 16 bits; greyscale, indexed, RGB and CMYK; stored raw or run-length encoded; PSB, the large variant, too.
 */
import type { Pixels } from './blend.ts'
import { checkSize, damaged, ViewerError } from './formats.ts'

const GREY = 1, INDEXED = 2, RGB = 3, CMYK = 4, DUOTONE = 8

export function decodePsd(buffer: ArrayBuffer): Pixels {
  const view = new DataView(buffer)
  const bytes = new Uint8Array(buffer)
  if (buffer.byteLength < 40 || view.getUint32(0) !== 0x38425053) throw damaged()
  const large = view.getUint16(4) === 2
  const channels = view.getUint16(12)
  const height = view.getUint32(14)
  const width = view.getUint32(18)
  const depth = view.getUint16(22)
  const mode = view.getUint16(24)
  checkSize(width, height)
  if (channels < 1 || channels > 56) throw damaged()
  if (depth !== 8 && depth !== 16) throw new ViewerError(`Photoshop files with ${depth} bits per channel can't be shown.`)
  const inks = mode === GREY || mode === DUOTONE || mode === INDEXED ? 1 : mode === RGB ? 3 : mode === CMYK ? 4 : 0
  if (!inks || channels < inks) throw new ViewerError("This Photoshop file's colour mode can't be shown.")

  const palette = bytes.subarray(30, 30 + view.getUint32(26))
  let at = 30 + view.getUint32(26)
  at += 4 + view.getUint32(at)
  const wide = (p: number) => (large ? Number(view.getBigUint64(p)) : view.getUint32(p))
  const word = large ? 8 : 4
  const layers = wide(at)
  // A negative number of layers says that the first extra channel is the picture's transparency, not a saved selection.
  const clear = channels > inks && layers >= word + 2 && wide(at + word) >= 2 && view.getInt16(at + word * 2) < 0
  at += word + layers
  const packing = view.getUint16(at)
  at += 2
  if (packing > 1) throw new ViewerError("This Photoshop file's compression can't be read.")

  const step = depth / 8
  const row = width * step
  const planes: Uint8Array[] = []
  const used = inks + (clear ? 1 : 0)
  let sizes = 0
  if (packing === 1) {
    sizes = at
    at += channels * height * (large ? 4 : 2)
  }
  const line = new Uint8Array(row)
  for (let c = 0; c < used; c++) {
    const plane = new Uint8Array(width * height)
    for (let y = 0; y < height; y++) {
      if (packing === 0) {
        const from = at + (c * height + y) * row
        if (from + row > bytes.length) throw damaged()
        for (let x = 0; x < width; x++) plane[y * width + x] = bytes[from + x * step]!
        continue
      }
      const entry = c * height + y
      const length = large ? view.getUint32(sizes + entry * 4) : view.getUint16(sizes + entry * 2)
      if (at + length > bytes.length) throw damaged()
      unpackBits(bytes, at, at + length, line)
      at += length
      if (step === 1) plane.set(line, y * width)
      else for (let x = 0; x < width; x++) plane[y * width + x] = line[x * 2]!
    }
    planes.push(plane)
  }

  const data = new Uint8ClampedArray(width * height * 4)
  const [a, b, c, d] = planes as [Uint8Array, Uint8Array, Uint8Array, Uint8Array]
  const alpha = clear ? planes[inks]! : null
  for (let i = 0, o = 0; i < a.length; i++, o += 4) {
    const v = a[i]!
    if (mode === RGB) {
      data[o] = v; data[o + 1] = b[i]!; data[o + 2] = c[i]!
    } else if (mode === CMYK) { // stored inverted: 255 is no ink
      const k = d[i]! / 255
      data[o] = v * k; data[o + 1] = b[i]! * k; data[o + 2] = c[i]! * k
    } else if (mode === INDEXED) {
      data[o] = palette[v] ?? 0; data[o + 1] = palette[256 + v] ?? 0; data[o + 2] = palette[512 + v] ?? 0
    } else {
      data[o] = data[o + 1] = data[o + 2] = v
    }
    const see = alpha ? alpha[i]! : 255
    data[o + 3] = see
    // Photoshop lays the flattened picture on white; without this, soft edges keep a white rim.
    if (see > 0 && see < 255) for (let k = o; k < o + 3; k++) data[k] = ((data[k]! - 255 + see) * 255) / see
  }
  return { width, height, data }
}

/** Fills `out`; what the data leaves open stays 0. */
export function unpackBits(from: Uint8Array, at: number, end: number, out: Uint8Array): void {
  let o = 0
  out.fill(0)
  while (at < end && o < out.length) {
    const n = from[at++]!
    if (n < 128) {
      const count = Math.min(n + 1, out.length - o, end - at)
      for (let i = 0; i < count; i++) out[o + i] = from[at + i]!
      o += count
      at += n + 1
    } else if (n > 128) {
      const count = Math.min(257 - n, out.length - o)
      out.fill(from[at++] ?? 0, o, o + count)
      o += count
    }
  }
}

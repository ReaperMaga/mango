/**
 * DDS textures: the largest picture in the file. BC1 to BC5 and the uncompressed layouts become pixels here, so they
 * need no graphics card; BC6H and BC7 are handed on as they are, for the card to read.
 */
import type { Pixels } from './blend.ts'
import { checkSize, damaged, ViewerError } from './formats.ts'

export interface Blocks { width: number; height: number; blocks: Uint8Array<ArrayBuffer>; format: 'bc6u' | 'bc6s' | 'bc7' }

type Code = 'bc1' | 'bc2' | 'bc3' | 'bc4' | 'bc5' | 'bc6u' | 'bc6s' | 'bc7'

const FOURCC: Record<string, Code> = {
  DXT1: 'bc1', DXT2: 'bc2', DXT3: 'bc2', DXT4: 'bc3', DXT5: 'bc3', ATI1: 'bc4', BC4U: 'bc4', BC4S: 'bc4', ATI2: 'bc5', BC5U: 'bc5', BC5S: 'bc5',
}

/** DXGI_FORMAT numbers: from the first of a family (typeless) to its last. */
function dxgi(n: number): Code | Masks | null {
  if (n >= 70 && n <= 72) return 'bc1'
  if (n >= 73 && n <= 75) return 'bc2'
  if (n >= 76 && n <= 78) return 'bc3'
  if (n >= 79 && n <= 81) return 'bc4'
  if (n >= 82 && n <= 84) return 'bc5'
  if (n === 95) return 'bc6u'
  if (n === 96) return 'bc6s'
  if (n >= 97 && n <= 99) return 'bc7'
  if (n >= 27 && n <= 29) return { bits: 32, r: 0xff, g: 0xff00, b: 0xff0000, a: 0xff000000 }
  if (n === 87 || n === 90 || n === 91) return { bits: 32, r: 0xff0000, g: 0xff00, b: 0xff, a: 0xff000000 }
  if (n === 88 || n === 92 || n === 93) return { bits: 32, r: 0xff0000, g: 0xff00, b: 0xff, a: 0 }
  if (n === 61) return { bits: 8, r: 0xff, g: 0xff, b: 0xff, a: 0 }
  return null
}

interface Masks { bits: number; r: number; g: number; b: number; a: number }

export function decodeDds(buffer: ArrayBuffer): Pixels | Blocks {
  const view = new DataView(buffer)
  if (buffer.byteLength < 128 || view.getUint32(0, true) !== 0x20534444) throw damaged()
  const height = view.getUint32(12, true)
  const width = view.getUint32(16, true)
  checkSize(width, height)
  const flags = view.getUint32(80, true)
  const four = String.fromCharCode(...new Uint8Array(buffer, 84, 4))
  let at = view.getUint32(4, true) + 4
  let layout: Code | Masks | null
  if (flags & 4) {
    if (four === 'DX10') {
      layout = dxgi(view.getUint32(at, true))
      at += 20
    } else layout = FOURCC[four] ?? null
  } else {
    const [bits, r, g, b, a] = [88, 92, 96, 100, 104].map(p => view.getUint32(p, true)) as [number, number, number, number, number]
    layout = { bits, r, g, b, a: flags & 3 ? a : 0 }
    if (flags & 0x20000) { layout.g = r; layout.b = r } // luminance
    if (flags & 2) layout = { bits, r: 0, g: 0, b: 0, a: a || 0xff }
  }
  if (!layout) throw new ViewerError("This DDS file's format can't be shown.")
  if (typeof layout === 'object') return uncompressed(new Uint8Array(buffer, at), width, height, layout)

  const size = layout === 'bc1' || layout === 'bc4' ? 8 : 16
  const length = Math.ceil(width / 4) * Math.ceil(height / 4) * size
  if (at + length > buffer.byteLength) throw damaged()
  const blocks = new Uint8Array(buffer, at, length)
  if (layout === 'bc6u' || layout === 'bc6s' || layout === 'bc7') return { width, height, blocks: blocks.slice(), format: layout }
  return { width, height, data: unblock(blocks, width, height, layout) }
}

function uncompressed(from: Uint8Array, width: number, height: number, m: Masks): Pixels {
  const size = m.bits / 8
  if (![1, 2, 3, 4].includes(size)) throw new ViewerError("This DDS file's format can't be shown.")
  if (width * height * size > from.length) throw damaged()
  const channel = (mask: number) => {
    const shift = mask ? 31 - Math.clz32(mask & -mask) : 0
    return { shift, max: mask ? (mask >>> shift) : 0 }
  }
  const parts = [m.r, m.g, m.b, m.a].map(channel)
  const data = new Uint8ClampedArray(width * height * 4)
  for (let i = 0, p = 0; i < data.length; i += 4, p += size) {
    let v = 0
    for (let k = 0; k < size; k++) v |= from[p + k]! << (8 * k)
    for (let c = 0; c < 4; c++) {
      const { shift, max } = parts[c]!
      data[i + c] = max ? (((v >>> shift) & max) >>> 0) * 255 / max : c === 3 ? 255 : 0
    }
  }
  return { width, height, data }
}

const wide = (v: number, bits: number) => Math.round((v * 255) / ((1 << bits) - 1))

/** The two colours of a block and the ones between them, as 16 bytes RGBA. */
function colours(b: Uint8Array, p: number, out: Uint8Array, cutout: boolean): void {
  const c0 = b[p]! | (b[p + 1]! << 8)
  const c1 = b[p + 2]! | (b[p + 3]! << 8)
  for (const [i, c] of [c0, c1].entries()) {
    out[i * 4] = wide(c >> 11, 5); out[i * 4 + 1] = wide((c >> 5) & 63, 6); out[i * 4 + 2] = wide(c & 31, 5); out[i * 4 + 3] = 255
  }
  const four = !cutout || c0 > c1
  for (let k = 0; k < 3; k++) {
    const x = out[k]!, y = out[4 + k]!
    out[8 + k] = four ? (2 * x + y) / 3 : (x + y) / 2
    out[12 + k] = four ? (x + 2 * y) / 3 : 0
  }
  out[11] = 255
  out[15] = four ? 255 : 0
}

/** One channel of a block (BC3's alpha, BC4, BC5): two values and those between them. */
function ramp(b: Uint8Array, p: number, out: Uint8Array): void {
  const a = b[p]!, z = b[p + 1]!
  const steps = [a, z]
  if (a > z) for (let i = 1; i < 7; i++) steps.push(((7 - i) * a + i * z) / 7)
  else { for (let i = 1; i < 5; i++) steps.push(((5 - i) * a + i * z) / 5); steps.push(0, 255) }
  const low = b[p + 2]! | (b[p + 3]! << 8) | (b[p + 4]! << 16)
  const high = b[p + 5]! | (b[p + 6]! << 8) | (b[p + 7]! << 16)
  for (let i = 0; i < 16; i++) out[i] = steps[((i < 8 ? low : high) >> (3 * (i & 7))) & 7]!
}

function unblock(b: Uint8Array, width: number, height: number, code: Code): Uint8ClampedArray<ArrayBuffer> {
  const data = new Uint8ClampedArray(width * height * 4)
  const size = code === 'bc1' || code === 'bc4' ? 8 : 16
  const colour = new Uint8Array(16)
  const one = new Uint8Array(16).fill(255)
  const two = new Uint8Array(16)
  let p = 0
  for (let by = 0; by < height; by += 4) {
    for (let bx = 0; bx < width; bx += 4, p += size) {
      let bits = 0
      if (code === 'bc4') ramp(b, p, one)
      else if (code === 'bc5') { ramp(b, p, one); ramp(b, p + 8, two) }
      else {
        const at = p + size - 8
        colours(b, at, colour, code === 'bc1')
        bits = b[at + 4]! | (b[at + 5]! << 8) | (b[at + 6]! << 16) | (b[at + 7]! << 24)
        if (code === 'bc3') ramp(b, p, one)
        else if (code === 'bc2') for (let i = 0; i < 16; i++) one[i] = ((b[p + (i >> 1)]! >> (4 * (i & 1))) & 15) * 17
      }
      for (let i = 0; i < 16; i++) {
        const x = bx + (i & 3), y = by + (i >> 2)
        if (x >= width || y >= height) continue
        const o = (y * width + x) * 4
        if (code === 'bc4') {
          data[o] = data[o + 1] = data[o + 2] = one[i]!
          data[o + 3] = 255
        } else if (code === 'bc5') { // a normal map: the third direction follows from the two kept
          const nx = one[i]! / 127.5 - 1, ny = two[i]! / 127.5 - 1
          data[o] = one[i]!; data[o + 1] = two[i]!
          data[o + 2] = (Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny)) + 1) * 127.5
          data[o + 3] = 255
        } else {
          const c = ((bits >>> (2 * i)) & 3) * 4
          data[o] = colour[c]!; data[o + 1] = colour[c + 1]!; data[o + 2] = colour[c + 2]!
          data[o + 3] = code === 'bc1' ? colour[c + 3]! : one[i]!
        }
      }
    }
  }
  return data
}

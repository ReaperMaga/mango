/** What the first bytes of a picture or a sound say of it, without decoding it. Pure. */

export interface Size { width: number; height: number; alpha: boolean }

/** Bytes worth reading for it: a JPEG keeps its size behind a photo's own preview. */
export const HEAD = 256 * 1024

const text = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n))

/** Null when the format does not say, or it is not one of PNG, JPEG, GIF, WebP and BMP. */
export function pictureSize(b: Uint8Array): Size | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    if (v.getUint32(0) === 0x89504e47) {
      const type = b[25]!
      let alpha = type === 4 || type === 6
      // tRNS comes before the pixels.
      for (let at = 33; !alpha && at + 8 <= b.length;) {
        const name = text(b, at + 4, 4)
        if (name === 'IDAT') break
        alpha = name === 'tRNS'
        at += 12 + v.getUint32(at)
      }
      return { width: v.getUint32(16), height: v.getUint32(20), alpha }
    }
    if (text(b, 0, 4) === 'GIF8') return { width: v.getUint16(6, true), height: v.getUint16(8, true), alpha: true }
    if (text(b, 0, 2) === 'BM' && v.getUint32(14, true) >= 40) {
      return { width: Math.abs(v.getInt32(18, true)), height: Math.abs(v.getInt32(22, true)), alpha: v.getUint16(28, true) === 32 }
    }
    if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WEBP') {
      const kind = text(b, 12, 4)
      if (kind === 'VP8X') {
        const three = (p: number) => 1 + (b[p]! | (b[p + 1]! << 8) | (b[p + 2]! << 16))
        return { width: three(24), height: three(27), alpha: (b[20]! & 16) !== 0 }
      }
      if (kind === 'VP8 ') return { width: v.getUint16(26, true) & 0x3fff, height: v.getUint16(28, true) & 0x3fff, alpha: false }
      if (kind === 'VP8L') {
        const n = v.getUint32(21, true)
        return { width: (n & 0x3fff) + 1, height: ((n >>> 14) & 0x3fff) + 1, alpha: ((n >>> 28) & 1) === 1 }
      }
    }
    if (v.getUint16(0) === 0xffd8) return jpeg(b, v)
  } catch { /* cut off */ }
  return null
}

/** What a picture is by its first bytes, as an extension; textures inside models often come without a name, or with a wrong one. */
export function formatOf(b: Uint8Array, otherwise: string): string {
  const is = (at: number, what: string) => text(b, at, what.length) === what
  if (is(0, '\x89PNG')) return 'png'
  if (b[0] === 0xff && b[1] === 0xd8) return 'jpg'
  if (is(0, 'GIF8')) return 'gif'
  if (is(0, 'RIFF') && is(8, 'WEBP')) return 'webp'
  if (is(4, 'ftypavi')) return 'avif'
  if (is(0, '8BPS')) return 'psd'
  if (is(0, 'DDS ')) return 'dds'
  if (is(0, '\xabKTX 20')) return 'ktx2'
  if (is(0, 'v/1\x01')) return 'exr'
  if (is(0, '#?')) return 'hdr'
  if (is(0, 'II*\0') || is(0, 'MM\0*')) return 'tif'
  if (is(0, 'BM')) return 'bmp'
  return otherwise
}

function jpeg(b: Uint8Array, v: DataView): Size | null {
  let turned = false
  for (let at = 2; at + 9 < b.length;) {
    if (b[at] !== 0xff) return null
    const mark = b[at + 1]!
    if (mark === 0xff) { at++; continue }
    const length = v.getUint16(at + 2)
    if (mark === 0xe1 && text(b, at + 4, 4) === 'Exif') turned = orientation(v, at + 10) >= 5
    if (mark >= 0xc0 && mark <= 0xcf && mark !== 0xc4 && mark !== 0xc8 && mark !== 0xcc) {
      const height = v.getUint16(at + 5), width = v.getUint16(at + 7)
      return turned ? { width: height, height: width, alpha: false } : { width, height, alpha: false }
    }
    at += 2 + length
  }
  return null
}

function orientation(v: DataView, tiff: number): number {
  try {
    const little = v.getUint16(tiff) === 0x4949
    const dir = tiff + v.getUint32(tiff + 4, little)
    const count = Math.min(v.getUint16(dir, little), 64)
    for (let i = 0; i < count; i++) if (v.getUint16(dir + 2 + i * 12, little) === 0x0112) return v.getUint16(dir + 10 + i * 12, little)
  } catch { /* none */ }
  return 1
}

/** Width and height as the header of a format that is decoded here says them, checked before anything is made that big. */
export function declaredSize(ext: string, buffer: ArrayBuffer): { width: number; height: number } | null {
  const v = new DataView(buffer)
  const b = new Uint8Array(buffer)
  try {
    if (ext === 'tga') return { width: v.getUint16(12, true), height: v.getUint16(14, true) }
    if (ext === 'ktx2') return { width: v.getUint32(20, true), height: Math.max(1, v.getUint32(24, true)) }
    if (ext === 'hdr') {
      const m = /[-+]Y\s+(\d+)\s+[-+]X\s+(\d+)/.exec(text(b, 0, Math.min(b.length, 4096)))
      return m ? { width: Number(m[2]), height: Number(m[1]) } : null
    }
    if (ext === 'exr') {
      const at = text(b, 0, Math.min(b.length, 8192)).indexOf('dataWindow\0box2i\0')
      if (at < 0) return null
      const [x0, y0, x1, y1] = [21, 25, 29, 33].map(p => v.getInt32(at + p, true)) as [number, number, number, number]
      return { width: x1 - x0 + 1, height: y1 - y0 + 1 }
    }
    if (ext === 'tif' || ext === 'tiff') {
      const little = v.getUint16(0) === 0x4949
      const dir = v.getUint32(4, little)
      const out = { width: 0, height: 0 }
      for (let i = 0, n = v.getUint16(dir, little); i < n; i++) {
        const at = dir + 2 + i * 12
        const tag = v.getUint16(at, little)
        const value = v.getUint16(at + 2, little) === 3 ? v.getUint16(at + 8, little) : v.getUint32(at + 8, little)
        if (tag === 256) out.width = value
        if (tag === 257) out.height = value
      }
      return out.width && out.height ? out : null
    }
  } catch { /* cut off */ }
  return null
}

export interface Sound { sampleRate?: number; channels?: number; duration?: number }

/** From WAV, FLAC, Ogg and MP3 headers. `total`: the whole file's size; `b` may be only its start. */
export function soundHead(b: Uint8Array, total: number): Sound {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  try {
    if (text(b, 0, 4) === 'RIFF' && text(b, 8, 4) === 'WAVE') {
      const out: Sound = {}
      let rate = 0
      for (let at = 12; at + 8 <= b.length;) {
        const name = text(b, at, 4)
        const size = v.getUint32(at + 4, true)
        if (name === 'fmt ') {
          out.channels = v.getUint16(at + 10, true)
          out.sampleRate = v.getUint32(at + 12, true)
          rate = v.getUint32(at + 16, true)
        } else if (name === 'data') {
          if (rate) out.duration = Math.min(size, total - at - 8) / rate
          break
        }
        at += 8 + size + (size & 1)
      }
      return out
    }
    let at = 0
    if (text(b, 0, 3) === 'ID3') at = 10 + ((b[6]! << 21) | (b[7]! << 14) | (b[8]! << 7) | b[9]!)
    if (text(b, at, 4) === 'fLaC') {
      const n = v.getUint32(at + 18)
      const sampleRate = n >>> 12
      const samples = (v.getUint8(at + 21) & 15) * 2 ** 32 + v.getUint32(at + 22)
      return { sampleRate, channels: ((n >>> 9) & 7) + 1, ...(samples && sampleRate ? { duration: samples / sampleRate } : {}) }
    }
    if (text(b, 0, 4) === 'OggS') {
      const body = 27 + b[26]!
      if (text(b, body + 1, 6) === 'vorbis') return { channels: b[body + 11]!, sampleRate: v.getUint32(body + 12, true) }
      if (text(b, body, 8) === 'OpusHead') return { channels: b[body + 9]!, sampleRate: 48000 }
      return {}
    }
    for (const end = Math.min(b.length - 4, at + 65536); at < end; at++) {
      if (b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) continue
      const version = (b[at + 1]! >> 3) & 3
      const layer = (b[at + 1]! >> 1) & 3
      const rate = (b[at + 2]! >> 2) & 3
      if (version === 1 || layer !== 1 || rate === 3 || b[at + 2]! >> 4 === 15) continue
      return { sampleRate: [44100, 48000, 32000][rate]! / (version === 3 ? 1 : version === 2 ? 2 : 4), channels: b[at + 3]! >> 6 === 3 ? 1 : 2 }
    }
  } catch { /* cut off */ }
  return {}
}

/** Bytes a zip's entries unpack to, as its directory says; the unpacker trusts the same numbers. */
export function zipTotal(buffer: ArrayBuffer): number {
  const v = new DataView(buffer)
  const last = Math.max(0, buffer.byteLength - 65557)
  for (let end = buffer.byteLength - 22; end >= last; end--) {
    if (v.getUint32(end, true) !== 0x06054b50) continue
    let total = 0
    let at = v.getUint32(end + 16, true)
    for (let i = v.getUint16(end + 10, true); i > 0 && at + 46 <= buffer.byteLength && v.getUint32(at, true) === 0x02014b50; i--) {
      total += v.getUint32(at + 24, true)
      at += 46 + v.getUint16(at + 28, true) + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
    }
    return total
  }
  return 0
}

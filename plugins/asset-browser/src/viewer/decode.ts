/** Pictures browsers cannot show, as plain pixels. Needs no DOM: it runs in the worker, and here when there is none. */
import { FloatType } from 'three'
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js'
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js'
import { TGALoader } from 'three/examples/jsm/loaders/TGALoader.js'
import { TIFFLoader } from 'three/examples/jsm/loaders/TIFFLoader.js'
import type { Pixels } from './blend.ts'
import { decodeDds, type Blocks } from './dds.ts'
import { checkSize, damaged } from './formats.ts'
import { decodePsd } from './psd.ts'
import { declaredSize } from './sniff.ts'

/** Top row first. */
export function decodePicture(ext: string, buffer: ArrayBuffer): Pixels | Blocks {
  const size = declaredSize(ext, buffer)
  if (size) checkSize(size.width, size.height)
  switch (ext) {
    case 'psd':
    case 'psb': return decodePsd(buffer)
    case 'dds': return decodeDds(buffer)
    case 'tga': return plain(new TGALoader().parse(buffer))
    case 'tif':
    case 'tiff': {
      if (!size) throw damaged()
      return plain(new TIFFLoader().parse(buffer))
    }
    case 'exr': return tone(new EXRLoader().setDataType(FloatType).parse(buffer))
    case 'hdr': return tone(new HDRLoader().setDataType(FloatType).parse(buffer) as Raw)
  }
  throw damaged()
}

interface Raw { width?: number; height?: number; data?: ArrayLike<number>; flipY?: boolean }

function plain(raw: Raw | undefined): Pixels {
  const { width, height, data } = raw ?? {}
  if (!width || !height || !data || data.length < width * height * 4) throw damaged()
  return { width, height, data: new Uint8ClampedArray(data) }
}

const SRGB = Uint8Array.from({ length: 4097 }, (_, i) => {
  const v = i / 4096
  return Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055))
})

/** Light as it was measured, as colours of a screen: Khronos' neutral curve, the same the model view uses. */
export function tone(raw: Raw | undefined): Pixels {
  const { width, height, data } = raw ?? {}
  if (!width || !height || !data) throw damaged()
  const channels = data.length / (width * height)
  if (channels !== 4 && channels !== 1) throw damaged()
  const out = new Uint8ClampedArray(width * height * 4)
  const at = (v: number | undefined) => (v! > 0 ? Math.min(v!, 65504) : 0) // also NaN
  const byte = (v: number) => SRGB[Math.min(4096, Math.max(0, Math.round(v * 4096)))]!
  for (let y = 0; y < height; y++) {
    // OpenEXR's loader gives the bottom row first and says so.
    let p = (raw!.flipY ? y : height - 1 - y) * width * channels
    let o = y * width * 4
    for (let x = 0; x < width; x++, p += channels, o += 4) {
      let r = at(data[p])
      let g = channels === 1 ? r : at(data[p + 1])
      let b = channels === 1 ? r : at(data[p + 2])
      const low = Math.min(r, g, b)
      const offset = low < 0.08 ? low - 6.25 * low * low : 0.04
      r -= offset; g -= offset; b -= offset
      const peak = Math.max(r, g, b)
      if (peak > 0.76) {
        const d = 0.24
        const next = 1 - (d * d) / (peak + d - 0.76)
        const k = next / peak
        const mix = 1 - 1 / (0.15 * (peak - next) + 1)
        r = r * k * (1 - mix) + next * mix; g = g * k * (1 - mix) + next * mix; b = b * k * (1 - mix) + next * mix
      }
      out[o] = byte(r); out[o + 1] = byte(g); out[o + 2] = byte(b)
      out[o + 3] = channels === 1 ? 255 : Math.round(Math.min(1, at(data[p + 3])) * 255)
    }
  }
  return { width, height, data: out }
}

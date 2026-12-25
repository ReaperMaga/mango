/**
 * OKLCH to sRGB for `scripts/schemes.ts`: Oklab from polar, linear sRGB through the published matrices,
 * then the transfer curve. An opaque colour outside sRGB is clipped channel by channel, because that is what the
 * browser engines the desktop runs in do (not the chroma reduction of CSS Color 4), so both show the same. A
 * translucent one they blend first and clip after: `translucent`.
 */

export interface Oklch { l: number; c: number; h: number }
export type Rgb = [number, number, number]

export type Lab = [number, number, number]

const polar = ({ l, c, h }: Oklch): Lab => [l, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)]

function oklabToLinear([l, a, b]: Lab): Rgb {
  const l_ = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3
  const m_ = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3
  const s_ = (l - 0.0894841775 * a - 1.291485548 * b) ** 3
  return [
    4.0767416621 * l_ - 3.3077115913 * m_ + 0.2309699292 * s_,
    -1.2684380046 * l_ + 2.6097574011 * m_ - 0.3413193965 * s_,
    -0.0041960863 * l_ - 0.7034186147 * m_ + 1.707614701 * s_,
  ]
}

function linearToOklab([r, g, b]: Rgb): Lab {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v))
const encode = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055)
const bytes = (srgb: number[]) => srgb.map(v => Math.round(clamp01(v) * 255)) as Rgb
/** sRGB channels from 0 to 1, and past them where the colour is one sRGB cannot show. */
const srgbOf = (color: Oklch) => oklabToLinear(polar(color)).map(encode) as Rgb

/** The colour as 0 to 255 sRGB channels, each clipped to what sRGB can show. */
export const oklchToRgb = (color: Oklch): Rgb => bytes(srgbOf(color))

/**
 * A translucent colour as channels and alpha. A browser blends it with what is under it before it clips, so a red of
 * 1.13 at 78% adds more red than a full red does. `rgba()` cannot hold that 1.13: it gets the alpha at which the full
 * channel comes out the same on `ground`, and the other channels are lowered to match. That is exact on `ground`, and
 * within a step or two on the other grounds of its theme, which are close to it.
 */
export function translucent(color: Oklch, alpha: number, ground: Rgb): { rgb: Rgb; alpha: number } {
  const src = srgbOf(color)
  if (src.every(v => v < 1 + 0.5 / 255)) return { rgb: bytes(src), alpha }
  const under = ground.map(v => v / 255)
  const over = src.map((v, i) => clamp01(v * alpha + under[i]! * (1 - alpha)))
  const more = Math.max(alpha, ...src.map((v, i) => (v > 1 && under[i]! < 1 ? (over[i]! - under[i]!) / (1 - under[i]!) : 0)))
  return { rgb: bytes(over.map((v, i) => (v - under[i]! * (1 - more)) / more)), alpha: more }
}

/** 0 to 255 sRGB channels as OKLCH, so hex and rgb() colours can be mixed like the others. */
export function rgbToOklch(rgb: Rgb): Oklch {
  const lin = rgb.map((v) => {
    const c = v / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }) as Rgb
  return fromLab(linearToOklab(lin))
}

/** Oklab as OKLCH and back. */
export const fromLab = ([l, a, b]: Lab): Oklch => ({ l, c: Math.hypot(a, b), h: ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360 })
export const toLab = (c: Oklch): Lab => polar(c)

/** `color-mix(in oklab, a w, b)`, and a point of a gradient painted in oklab: `a` by weight `w`, the rest `b`. */
export function mixOklab(a: Oklch, b: Oklch, w: number): Oklch {
  const x = toLab(a)
  const y = toLab(b)
  return fromLab([0, 1, 2].map(i => x[i]! * w + y[i]! * (1 - w)) as Lab)
}

export const hex = (rgb: Rgb) => `#${rgb.map(v => v.toString(16).padStart(2, '0')).join('')}`

/** `color-mix(in oklch, a w, b)`: lightness, chroma and hue (the shorter way round) mixed by the weight of `a`. */
export function mixOklch(a: Oklch, b: Oklch, w: number): Oklch {
  // A colourless side has no hue of its own: it takes the other's.
  const hueA = a.c < 1e-4 ? b.h : a.h
  const hueB = b.c < 1e-4 ? a.h : b.h
  let d = hueB - hueA
  if (d > 180) d -= 360
  else if (d < -180) d += 360
  return {
    l: a.l * w + b.l * (1 - w),
    c: a.c * w + b.c * (1 - w),
    h: (((hueA + d * (1 - w)) % 360) + 360) % 360,
  }
}

/**
 * Builds the phone's colour schemes from the desktop's `app/assets/css/tokens.css`:
 *
 *   node scripts/schemes.ts          writes src/theme/schemes.generated.ts
 *   node scripts/schemes.ts --check  exits 1 when that file is out of date
 *
 * A scheme in tokens.css is a few custom properties (`--hue-ground`, `--ground-tint`, the accent
 * family) that the theme blocks turn into colours. This reads those blocks the way a browser does
 * for the root element (matching rules, the cascade by specificity then source order, aliases through
 * `var()`, `calc()`), resolves hex, `rgb()`, `oklch()` and `color-mix()` to sRGB (`oklch.ts`), and adds a
 * few washes the phone needs as colours. Anything it does not know stops it with the token's name.
 * Plain TypeScript (runs in Node, no dependencies).
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { hex, mixOklab, mixOklch, oklchToRgb, rgbToOklch, translucent, type Oklch, type Rgb } from './oklch.ts'

const CSS = fileURLToPath(new URL('../../app/assets/css/tokens.css', import.meta.url))
const OUT = fileURLToPath(new URL('../src/theme/schemes.generated.ts', import.meta.url))

/** The desktop's schemes in the order its settings show them (`SettingsAppearance.vue`): solid ones, then gradients. */
export const SCHEMES = [
  'mango', 'slate', 'blue', 'teal', 'green', 'purple', 'pink', 'red', 'uchiha', 'ink', 'cocoa', 'neon', 'solar',
  'dusk', 'fjord', 'midnight', 'iris', 'ember', 'fern', 'ripen', 'blush', 'grove',
] as const
export type Scheme = typeof SCHEMES[number]
export type Theme = 'dark' | 'light'

/* ---------- reading the stylesheet ---------- */

interface Rule { selector: string; decls: Array<[string, string]>; order: number }

function parseRules(css: string): Rule[] {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Rule[] = []
  const re = /([^{}]+)\{([^{}]*)\}/g
  for (let m = re.exec(body), order = 0; m; m = re.exec(body), order++) {
    const decls: Array<[string, string]> = []
    for (const d of m[2]!.split(';')) {
      const i = d.indexOf(':')
      if (i > 0 && d.trim().startsWith('--')) decls.push([d.slice(0, i).trim(), d.slice(i + 1).trim()])
    }
    if (decls.length) rules.push({ selector: m[1]!.trim(), decls, order })
  }
  return rules
}

/** Specificity of a compound selector the way the cascade counts it here: each attribute test and `:root`. */
const specificity = (s: string) => (s.match(/\[/g)?.length ?? 0) + (s.match(/:root/g)?.length ?? 0)

/** The root element carries `data-theme` and `data-scheme`; descendant selectors are for previews and never match it. */
function matches(selector: string, theme: Theme, scheme: Scheme): number | null {
  let best: number | null = null
  for (const sel of selector.split(',').map(s => s.trim())) {
    if (/\s/.test(sel)) continue
    // Text size, corners, motion and fonts have attributes of their own; the phone scales those itself (`look.ts`).
    if (/\[data-(?!theme\b|scheme\b)/.test(sel)) continue
    const t = /\[data-theme='([\w-]+)'\]/.exec(sel)
    const s = /\[data-scheme='([\w-]+)'\]/.exec(sel)
    if (t && t[1] !== theme) continue
    if (s && s[1] !== scheme) continue
    best = Math.max(best ?? 0, specificity(sel))
  }
  return best
}

/** Every custom property of the root for a theme and scheme, after the cascade. */
function cascade(rules: Rule[], theme: Theme, scheme: Scheme): Map<string, string> {
  const hits: Array<{ spec: number; order: number; decls: Array<[string, string]> }> = []
  for (const r of rules) {
    const spec = matches(r.selector, theme, scheme)
    if (spec !== null) hits.push({ spec, order: r.order, decls: r.decls })
  }
  hits.sort((a, b) => a.spec - b.spec || a.order - b.order)
  const vars = new Map<string, string>()
  for (const h of hits) for (const [k, v] of h.decls) vars.set(k, v)
  return vars
}

/* ---------- evaluating values ---------- */

type Vars = Map<string, string>

/** Splits on a separator that is not inside parentheses. */
function split(value: string, sep: ',' | ' ' | '/'): string[] {
  const out: string[] = []
  let depth = 0
  let cur = ''
  for (const ch of value) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === sep && depth === 0) { out.push(cur.trim()); cur = '' } else cur += ch
  }
  out.push(cur.trim())
  return out.filter(Boolean)
}

/** Every `var(--x)` replaced by what it stands for: aliases, hues and scales, however deep. */
function resolve(value: string, vars: Vars, seen: string[] = []): string {
  return value.replace(/var\(\s*(--[\w-]+)\s*\)/g, (_, name: string) => {
    if (seen.includes(name)) throw new Error(`${name} refers to itself`)
    const v = vars.get(name)
    if (v === undefined) throw new Error(`${name} is not set`)
    return resolve(v, vars, [...seen, name])
  }).replace(/\s+/g, ' ').trim()
}

function num(s: string): number {
  const calc = /^calc\((.*)\)$/.exec(s)
  if (calc) return calc[1]!.split('*').reduce((p, f) => p * num(f.trim()), 1)
  const n = s.endsWith('%') ? Number(s.slice(0, -1)) / 100 : Number(s)
  if (!s || Number.isNaN(n)) throw new Error(`not a number: "${s}"`)
  return n
}

interface Color { color: Oklch; alpha: number }

/** A colour with no `var()` left in it: hex, `rgb(r g b / a)`, `oklch(l c h / a)`, `transparent`, or a `color-mix()` of two. */
function parseColor(value: string): Color {
  const h = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value)
  if (h) return { color: rgbToOklch([1, 2, 3].map(i => parseInt(h[i]!, 16)) as Rgb), alpha: 1 }
  if (value === 'transparent') return { color: { l: 0, c: 0, h: 0 }, alpha: 0 }
  const fn = /^(oklch|rgb|color-mix)\((.*)\)$/.exec(value)
  if (!fn) throw new Error(`not a colour: "${value}"`)
  if (fn[1] === 'color-mix') return parseMix(fn[2]!)
  const [channels, alpha, more] = split(fn[2]!, '/')
  const c = split(channels ?? '', ' ').map(num)
  if (c.length !== 3 || more !== undefined) throw new Error(`not a colour: "${value}"`)
  return {
    color: fn[1] === 'rgb' ? rgbToOklch(c as Rgb) : { l: c[0]!, c: c[1]!, h: c[2]! },
    alpha: alpha === undefined ? 1 : num(alpha),
  }
}

function parseMix(args: string): Color {
  const [space, ...sides] = split(args, ',')
  const mix = space === 'in oklab' ? mixOklab : space === 'in oklch' ? mixOklch : null
  if (!mix || sides.length !== 2) throw new Error(`not a color-mix() this script knows: "${args}"`)
  const [a, b] = sides.map((side) => {
    const m = /^(.*?)(?:\s+([\d.]+)%)?$/.exec(side)!
    return { ...parseColor(m[1]!), pct: m[2] === undefined ? null : Number(m[2]) / 100 }
  }) as [Color & { pct: number | null }, Color & { pct: number | null }]
  const w = a.pct ?? (b.pct === null ? 0.5 : 1 - b.pct)
  if (a.pct !== null && b.pct !== null && Math.abs(a.pct + b.pct - 1) > 1e-6) throw new Error(`the shares of a color-mix() must add up to 100%: "${args}"`)
  // Mixed with nothing, a colour only gets more transparent.
  if (b.alpha === 0) return { color: a.color, alpha: a.alpha * w }
  if (a.alpha === 0) return { color: b.color, alpha: b.alpha * (1 - w) }
  if (a.alpha !== 1 || b.alpha !== 1) throw new Error(`a color-mix() of translucent colours: "${args}"`)
  return { color: mix(a.color, b.color, w), alpha: 1 }
}

const alphaText = (a: number) => String(Math.round(a * 1000) / 1000)
const rgba = (rgb: number[], a: number) => `rgba(${rgb.join(', ')}, ${alphaText(a)})`

/** A colour as the string React Native takes: `#rrggbb`, or `rgba()` when translucent (as it comes out on `ground`). */
function text({ color, alpha }: Color, ground: Rgb): string {
  if (alpha >= 1) return hex(oklchToRgb(color))
  const seen = translucent(color, alpha, ground)
  return rgba(seen.rgb, seen.alpha)
}

/**
 * `linear-gradient(<angle> in oklab, <colour> <n>%, …)` for React Native's `backgroundImage`, which blends in sRGB:
 * where that would drift from oklab by more than a step, stops in between hold the colour.
 */
function gradient(value: string): string {
  const m = /^linear-gradient\((.*)\)$/.exec(value)
  const [head, ...rest] = m ? split(m[1]!, ',') : []
  const angle = /^(\d+deg) in oklab$/.exec(head ?? '')?.[1]
  if (!angle || rest.length < 2) throw new Error(`not a gradient this script knows: "${value}"`)
  const stops = rest.map((s) => {
    const at = /^(.*) ([\d.]+)%$/.exec(s)
    if (!at) throw new Error(`a gradient stop without a place: "${s}"`)
    const c = parseColor(at[1]!)
    if (c.alpha !== 1) throw new Error(`a translucent gradient stop: "${s}"`)
    return { color: c.color, at: Number(at[2]) }
  })
  type Stop = typeof stops[number]
  const between = (a: Stop, b: Stop, depth: number): Stop[] => {
    const mid: Stop = { color: mixOklab(a.color, b.color, 0.5), at: (a.at + b.at) / 2 }
    const [x, y, z] = [a, b, mid].map(s => oklchToRgb(s.color)) as [Rgb, Rgb, Rgb]
    if (depth === 0 || z.every((v, i) => Math.abs(v - (x[i]! + y[i]!) / 2) <= 1)) return []
    return [...between(a, mid, depth - 1), mid, ...between(mid, b, depth - 1)]
  }
  const all = stops.flatMap((s, i) => (i === 0 ? [s] : [...between(stops[i - 1]!, s, 3), s]))
  return `linear-gradient(${angle}, ${all.map(s => `${hex(oklchToRgb(s.color))} ${s.at}%`).join(', ')})`
}

/** A box-shadow, each layer as `x y blur spread colour` (React Native's `boxShadow`). */
function shadow(value: string, ground: Rgb): string {
  return split(value, ',').map((layer) => {
    const words = split(layer, ' ')
    const lengths = words.slice(0, -1).map(v => (v === '0' ? '0px' : v))
    if (lengths.length < 3 || lengths.length > 4 || lengths.some(v => !/^-?[\d.]+px$/.test(v))) throw new Error(`not a shadow: "${layer}"`)
    if (lengths.length === 3) lengths.push('0px')
    return `${lengths.join(' ')} ${text(parseColor(words.at(-1)!), ground)}`
  }).join(', ')
}

/* ---------- the palette ---------- */

const camel = (name: string) => name.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())

export const COLOR_TOKENS = [
  'bg-app', 'bg-canvas', 'bg-panel', 'bg-raised', 'bg-inset', 'bg-quote', 'bg-code', 'bg-hover', 'bg-active',
  'line', 'line-soft', 'line-strong',
  'fg', 'fg-muted', 'fg-subtle', 'fg-faint',
  'accent', 'accent-strong', 'accent-fg', 'accent-ink', 'accent-soft', 'accent-line',
  'leaf', 'ripe-idle', 'ripe-queued', 'ripe-running', 'ripe-waiting', 'ripe-done', 'ripe-error',
  'ripe-queued-fg', 'ripe-running-fg', 'ripe-waiting-fg', 'ripe-done-fg', 'ripe-error-fg',
  'diff-add-bg', 'diff-add-fg', 'diff-del-bg', 'diff-del-fg',
  'scrim', 'selection', 'focus-ring', 'brand-claude',
  'file-blue', 'file-yellow', 'file-orange', 'file-green', 'file-purple', 'file-red',
  'term-bg', 'term-fg', 'term-black', 'term-red', 'term-green', 'term-yellow', 'term-blue', 'term-magenta', 'term-cyan',
  'term-white', 'term-bright-black',
] as const

/** The painted surfaces: the paint's name here and its token. */
export const PAINT_TOKENS = {
  app: 'paint-app',
  ground: 'paint-ground',
  sheet: 'paint-sheet',
  accent: 'paint-accent',
  accentHover: 'paint-accent-hover',
  swatchApp: 'swatch-app',
  swatchSheet: 'swatch-sheet',
} as const

export type Palette = Record<string, string>

export function palette(rules: Rule[], theme: Theme, scheme: Scheme) {
  const vars = cascade(rules, theme, scheme)
  /** Reads a token with `parse`; whatever is wrong with it is told with its name. */
  const read = <T>(name: string, parse: (value: string) => T): T => {
    try {
      const v = vars.get(`--${name}`)
      if (v === undefined) throw new Error('not set')
      return parse(resolve(v, vars, [`--${name}`]))
    } catch (e) {
      throw new Error(`--${name} (${scheme}, ${theme}): ${(e as Error).message}`)
    }
  }
  const col = (name: string) => read(name, parseColor)
  /** The sheet: where the washes, the selection and the focus ring are seen. */
  const sheet = oklchToRgb(col('bg-canvas').color)

  const colors: Palette = {}
  for (const name of COLOR_TOKENS) colors[camel(name)] = text(col(name), sheet)

  // Washes and tinted lines the phone's components need as colours of their own.
  const mix = (a: string, share: number, b: string) => text({ color: mixOklch(col(a).color, col(b).color, share), alpha: 1 }, sheet)
  const withAlpha = (name: string, alpha: number) => text({ color: col(name).color, alpha }, sheet)
  colors.waitingWash = mix('ripe-waiting', 0.07, 'bg-panel')
  colors.waitingLine = withAlpha('ripe-waiting', 0.55)
  colors.accentWash = mix('accent', 0.09, 'bg-panel')
  // The app mark's lighter half: the accent lighter and turned towards gold.
  const accent = col('accent').color
  colors.markLight = text({ color: { l: Math.min(1, accent.l + 0.07), c: accent.c * 0.85, h: (accent.h + 20) % 360 }, alpha: 1 }, sheet)
  // A filled danger button while it is pressed (`UiButton.vue`).
  colors.ripeErrorStrong = text({ color: mixOklab(col('ripe-error').color, col('fg').color, 0.88), alpha: 1 }, sheet)
  colors.errorWash = withAlpha('ripe-error', 0.12)
  colors.errorLine = withAlpha('ripe-error', 0.4)
  colors.errorLineStrong = withAlpha('ripe-error', 0.6)
  colors.chipAccent = withAlpha('accent-ink', 0.14)
  colors.chipAdd = withAlpha('diff-add-fg', 0.14)
  colors.chipDel = withAlpha('diff-del-fg', 0.14)
  colors.chipQueued = withAlpha('ripe-queued-fg', 0.14)
  colors.chipError = withAlpha('ripe-error-fg', 0.14)
  // A warning line in a GitHub Actions log.
  colors.termYellowWash = withAlpha('term-yellow', 0.09)

  // A solid scheme's paints are its flat grounds: it has none here, and its swatch is painted with the same grounds.
  const paint: Palette = {}
  if (read('paint-app', v => v.startsWith('linear-gradient'))) {
    for (const [key, name] of Object.entries(PAINT_TOKENS)) paint[key] = read(name, gradient)
  } else {
    for (const name of ['paint-app', 'paint-ground', 'paint-sheet', 'paint-accent', 'paint-accent-hover']) col(name)
  }
  return { colors, paint, shadow: { pop: read('shadow-pop', v => shadow(v, sheet)), soft: read('shadow-soft', v => shadow(v, sheet)) } }
}

export function build(css: string) {
  const rules = parseRules(css)
  const named = new Set([...css.matchAll(/\[data-scheme='([\w-]+)'\]/g)].map(m => m[1]!))
  const off = [...[...named].filter(n => !(SCHEMES as readonly string[]).includes(n)), ...SCHEMES.filter(n => !named.has(n))]
  if (off.length) throw new Error(`SCHEMES and tokens.css name different colour schemes: ${off.join(', ')}`)
  const out: Record<string, Record<string, ReturnType<typeof palette>>> = {}
  for (const s of SCHEMES) {
    out[s] = {}
    for (const t of ['dark', 'light'] as const) out[s]![t] = palette(rules, t, s)
  }
  return out
}

function render(): string {
  const all = build(readFileSync(CSS, 'utf8'))
  const lines = [
    '/**',
    ' * Generated by `node scripts/schemes.ts` from the desktop\'s `app/assets/css/tokens.css`: every colour scheme,',
    ' * dark and light, resolved to sRGB. Do not edit; change tokens.css and run the script again.',
    ' */',
    '',
    `export const SCHEME_NAMES = ${JSON.stringify(SCHEMES)} as const`,
    '',
    'export type SchemeId = typeof SCHEME_NAMES[number]',
    '',
    'export const generated = ' + JSON.stringify(all, null, 2) + ' as const',
    '',
  ]
  return lines.join('\n')
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const text = render()
  if (process.argv.includes('--check')) {
    let current = ''
    try { current = readFileSync(OUT, 'utf8') } catch { /* missing */ }
    if (current !== text) {
      console.error('src/theme/schemes.generated.ts is out of date: run `node scripts/schemes.ts`.')
      process.exit(1)
    }
  } else {
    writeFileSync(OUT, text)
    console.log(`wrote ${OUT}`)
  }
}

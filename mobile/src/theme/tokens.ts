/**
 * Mango's design tokens for the phone: `app/assets/css/tokens.css` (the desktop's only source of
 * colour, type, space, radius and motion) translated for React Native. Names follow the CSS ones
 * in camelCase (`--accent-ink` is `accentInk`, `--ripe-waiting-fg` is `ripeWaitingFg`), so a rule
 * in DESIGN.md reads the same here.
 *
 * Colours are every colour scheme of tokens.css (Mango, Slate, … Grove), dark and light, resolved to
 * sRGB by `scripts/schemes.ts` into `schemes.generated.ts`, because React Native takes hex/rgba only.
 * Translucent tokens keep their alpha as rgba(). A few washes and tinted borders (the waiting card's, a
 * selected option's) are resolved there too, under their own names, so components still read tokens
 * only. Change tokens.css, then run `pnpm schemes` (CI runs `pnpm schemes:check`).
 */

import type { FontFace, Fonts } from './fonts'
import { RADIUS_SCALE, TEXT_SCALE, type ColorScheme, type Corners, type TextSize } from './look'
import { generated } from './schemes.generated'

/** Light or dark. (The palettes, Mango to Grove, are `ColorScheme` in `look.ts`.) */
export type SchemeName = 'dark' | 'light'

export interface Colors {
  /** Grounds: app (the window) < canvas (the sheet; panel is the same) < raised (what floats). Inset is cut into any of them. */
  bgApp: string
  bgCanvas: string
  bgPanel: string
  bgRaised: string
  bgInset: string
  /** On the sheet: your own messages, and code inside a sentence. */
  bgQuote: string
  bgCode: string
  /** Translucent, for any ground: under the finger, and selected. */
  bgHover: string
  bgActive: string

  line: string
  lineSoft: string
  lineStrong: string

  /** Ink in three grades (faint is subtle under its older name); all clear 4.5:1 on every ground. */
  fg: string
  fgMuted: string
  fgSubtle: string
  fgFaint: string

  /** The Fill-or-Ink Rule: `accent` is a fill (with `accentFg` on it), `accentInk` is accent text and icons. */
  accent: string
  accentStrong: string
  accentFg: string
  accentInk: string
  accentSoft: string
  accentLine: string

  /** The green of a leaf: the ripeness dot's and the app mark's. No status. */
  leaf: string

  /** The Two-Grade Rule: `ripe*` for marks, borders and washes; `ripe*Fg` for words. */
  ripeIdle: string
  ripeQueued: string
  ripeRunning: string
  ripeWaiting: string
  ripeDone: string
  ripeError: string
  ripeQueuedFg: string
  ripeRunningFg: string
  ripeWaitingFg: string
  ripeDoneFg: string
  ripeErrorFg: string

  diffAddBg: string
  diffAddFg: string
  diffDelBg: string
  diffDelFg: string

  scrim: string
  selection: string
  focusRing: string

  /* Washes and tinted lines (see the header). */
  /** `color-mix(in oklch, ripe-waiting 7%, bg-panel)`: a pending approval or question card. */
  waitingWash: string
  /** `ripe-waiting` at 55%: that card's border. */
  waitingLine: string
  /** `color-mix(in oklch, accent 9%, bg-panel)`: a picked option. */
  accentWash: string
  /** The app mark's lighter half: the accent lighter and turned towards gold (`ui/MangoMark.vue`). */
  markLight: string
  /** `color-mix(in oklab, ripe-error 88%, fg)`: a filled danger button while it is pressed. */
  ripeErrorStrong: string
  /** `ripe-error` at 12%, 40% and 60%: error banner wash, danger button border, field error border. */
  errorWash: string
  errorLine: string
  errorLineStrong: string
  /** Git file-kind chips: the kind's text grade at 14%. */
  chipAccent: string
  chipAdd: string
  chipDel: string
  chipQueued: string
  chipError: string

  /** Claude's brand orange: only the agent logo uses it, as on the desktop (`--brand-claude`). */
  brandClaude: string

  /** `--file-*`: file-type marks, also the categories of a context window's breakdown. */
  fileBlue: string
  fileYellow: string
  fileOrange: string
  fileGreen: string
  filePurple: string
  fileRed: string

  /** The terminal's palette (`--term-*`): the terminal, and colours in a GitHub Actions log. */
  termBg: string
  termFg: string
  termBlack: string
  termRed: string
  termGreen: string
  termYellow: string
  termBlue: string
  termMagenta: string
  termCyan: string
  termWhite: string
  termBrightBlack: string
  /** `color-mix(in oklch, term-yellow 9%, transparent)`: a warning line in a log. */
  termYellowWash: string
}

/**
 * Shadows, as CSS box-shadow strings (React Native's `boxShadow` style, New Architecture).
 * The Floating Shadow Rule: only for layers that float (sheets) and the composer.
 */
export interface Shadows {
  /** `--shadow-pop`: sheets and anything else lifted off the canvas. */
  pop: string
  /** `--shadow-soft`: the composer and the pending approval card. */
  soft: string
}

/**
 * What a gradient scheme paints its surfaces with (`--paint-*`), as background images over the flat colours.
 * Solid schemes have none. `ground` is behind everything, `sheet` the work on it; the swatches are the
 * same wash drawn stronger, for a small preview (`--swatch-app`, `--swatch-sheet`).
 */
export type Paint = Partial<Record<'app' | 'ground' | 'sheet' | 'accent' | 'accentHover' | 'swatchApp' | 'swatchSheet', string>>

export function paletteFor(scheme: ColorScheme, mode: SchemeName): { colors: Colors; shadow: Shadows; paint: Paint } {
  return generated[scheme][mode]
}

/** `#rrggbb` at an alpha: the CSS `color-mix(in oklch, X p%, transparent)` the desktop uses for tinted borders and washes. */
export function withAlpha(hex: string, alpha: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return hex
  return `rgba(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)}, ${alpha})`
}

/** `#rrggbb` with each channel scaled down by `amount` (0 to 1): the same colour, deeper. Anything else is returned as it is. */
export function darken(hex: string, amount: number): string {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex)
  if (!m) return hex
  const k = 1 - Math.min(Math.max(amount, 0), 1)
  const ch = (h: string) => Math.round(parseInt(h, 16) * k).toString(16).padStart(2, '0')
  return `#${ch(m[1]!)}${ch(m[2]!)}${ch(m[3]!)}`
}

/* ---------- Type ----------
 * The desktop's hierarchy (DESIGN.md) at a phone's reading distance. Two weights: regular, and strong
 * (`fonts.ts`). Emphasis is a grade of ink before it is weight, and never size. No letter spacing.
 *
 *   DESIGN.md   desktop   phone    variants
 *   Title       20/28     22/28    headline (and display): a page's title, strong
 *   Reading     14/22     16/24    chat, body; title (strong): a sheet's title, a heading in prose
 *   Body        13/20     15/22    bodySm: rows, fields, buttons
 *   Name        13/20     15/22    label: what leads a row or a group, strong
 *   Second      12/16     13/18    caption, captionStrong: second lines, help, ages, headings in a panel
 *   Code        12.5/20   14/21    code; mono 13/20 (and monoSm): code, paths, branches
 *   (2xs)       11/16     11/16    micro: only a count on an icon
 */

const BASE_TYPE = {
  display: [22, 28],
  headline: [22, 28],
  title: [16, 24],
  body: [16, 24],
  bodySm: [15, 22],
  caption: [13, 18],
  micro: [11, 16],
  mono: [13, 20],
  monoSm: [13, 20],
  code: [14, 21],
} as const

export type FontSizes = { [K in keyof typeof BASE_TYPE]: number }

const scaled = (i: 0 | 1, textSize: TextSize): FontSizes =>
  Object.fromEntries(Object.entries(BASE_TYPE).map(([name, v]) => [name, Math.max(10, Math.round(v[i] * TEXT_SCALE[textSize]))])) as FontSizes

/** The sizes at Settings > Appearance > Text size (the desktop's `--text-scale`), whole points, never under 10. */
export const fontSizeFor = (textSize: TextSize): FontSizes => scaled(0, textSize)

export type TextStyleName =
  | 'display' | 'headline' | 'title' | 'body' | 'chat' | 'bodySm' | 'label' | 'caption' | 'captionStrong' | 'micro' | 'mono' | 'monoSm' | 'code'

export interface TextStyleSpec extends FontFace {
  fontSize: number
  lineHeight: number
}

/** Ready-made text styles for a font choice and text size (no colour: pair with a `Colors` ink). */
export function typeFor(fonts: Fonts, textSize: TextSize): Record<TextStyleName, TextStyleSpec> {
  const size = fontSizeFor(textSize)
  const line = scaled(1, textSize)
  const style = (face: FontFace, name: keyof FontSizes): TextStyleSpec => ({ ...face, fontSize: size[name], lineHeight: line[name] })
  return {
    display: style(fonts.strong, 'display'),
    headline: style(fonts.strong, 'headline'),
    title: style(fonts.strong, 'title'),
    body: style(fonts.regular, 'body'),
    chat: style(fonts.regular, 'body'),
    bodySm: style(fonts.regular, 'bodySm'),
    label: style(fonts.strong, 'bodySm'),
    caption: style(fonts.regular, 'caption'),
    captionStrong: style(fonts.strong, 'caption'),
    micro: style(fonts.regular, 'micro'),
    mono: style(fonts.mono, 'mono'),
    monoSm: style(fonts.mono, 'monoSm'),
    code: style(fonts.mono, 'code'),
  }
}

/* ---------- Space (4pt grid) ---------- */
export const space = { 1: 4, 2: 8, 3: 12, 4: 16, 5: 20, 6: 24, 8: 32, 10: 40, 12: 48 } as const

/* ---------- Shape: 4 inside another control, 6 for controls and rows, 10 for boxes and sheets ---------- */
const BASE_RADIUS = { xs: 4, sm: 6, md: 6, lg: 10 } as const
export type Radii = { xs: number; sm: number; md: number; lg: number; pill: number }

/** The radii at a corner choice (the desktop's `--radius-scale`); `md` is `sm`. `pill` is only for circles. */
export function radiusFor(corners: Corners): Radii {
  const k = RADIUS_SCALE[corners]
  const r = (v: number) => Math.round(v * k * 2) / 2
  return { xs: r(BASE_RADIUS.xs), sm: r(BASE_RADIUS.sm), md: r(BASE_RADIUS.md), lg: r(BASE_RADIUS.lg), pill: 999 }
}

/* ---------- Touch: the HIG's 44pt floor for rows and controls ---------- */
export const touch = {
  /** Every tappable thing is at least this, by size or hitSlop. */
  min: 44,
  /** A one-line list row. */
  row: 44,
  /** A two-line row (thread, project). */
  row2: 60,
} as const

/* ---------- Motion ---------- */
export const motion = {
  /** --ease-out, --ease-in-out as cubic-bezier control points (for `Easing.bezier`). */
  easeOut: [0.2, 0.8, 0.2, 1] as const,
  easeInOut: [0.65, 0, 0.35, 1] as const,
  /** State changes. */
  fast: 120,
  /** Panels, sheets, colour of a status change. */
  med: 160,
  /** Fill level of a ripening dot. */
  slow: 320,
} as const

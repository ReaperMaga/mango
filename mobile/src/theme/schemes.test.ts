import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { hex, oklchToRgb } from '../../scripts/oklch.ts'
import { build, COLOR_TOKENS, PAINT_TOKENS, SCHEMES as GENERATED } from '../../scripts/schemes.ts'
import { lookSummary, normalizeLook, SCHEMES } from './look'
import { paletteFor } from './tokens'
import { generated, SCHEME_NAMES } from './schemes.generated'
import { darkMango, lightMango } from './mango.fixture'

const css = readFileSync(new URL('../../../app/assets/css/tokens.css', import.meta.url), 'utf8')
const gradients = ['dusk', 'fjord', 'midnight', 'iris', 'ember', 'fern', 'ripen', 'blush', 'grove']
const themes = ['dark', 'light'] as const

/** `#rrggbb` or `rgba(r, g, b, a)` as numbers, so two spellings of a colour can be compared. */
const channels = (c: string): number[] => {
  const h = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c)
  if (h) return [1, 2, 3].map(i => parseInt(h[i]!, 16)).concat(1)
  const m = /^rgba\(([^)]+)\)$/.exec(c)
  if (!m) throw new Error(`not a colour: ${c}`)
  return m[1]!.split(',').map(Number)
}

/** tokens.css with one token's declarations changed. */
const withToken = (name: string, value: string) => css.replace(new RegExp(`(\\s${name}:)[^;]+;`, 'g'), `$1 ${value};`)

describe('the generated colour schemes', () => {
  it('are up to date with tokens.css', () => {
    expect(build(css)).toEqual(generated)
  })

  it('are the desktop\'s, and a chosen one is kept', () => {
    const store = readFileSync(new URL('../../../app/stores/workspace.ts', import.meta.url), 'utf8')
    const desktop = /COLOR_SCHEMES = \[([^\]]+)\]/.exec(store)![1]!.match(/[a-z]+/g)!
    expect([...SCHEME_NAMES].sort()).toEqual(desktop.sort())
    expect(SCHEME_NAMES).toEqual(GENERATED)
    expect(SCHEMES.filter(o => o.gradient).map(o => o.value)).toEqual(gradients)
    for (const { value, label } of SCHEMES) {
      const look = normalizeLook({ scheme: value })
      expect(look.scheme).toBe(value)
      expect(lookSummary(look)).toBe(label)
    }
  })

  for (const theme of themes) {
    it(`have the accents tokens.css writes for each scheme in ${theme}`, () => {
      for (const scheme of SCHEME_NAMES) {
        if (scheme === 'mango') continue
        const at = css.indexOf(theme === 'light' ? `:root[data-theme='light'][data-scheme='${scheme}']` : `:root[data-scheme='${scheme}'],`)
        const block = css.slice(at, css.indexOf('}', at))
        for (const [token, key] of [['--accent', 'accent'], ['--accent-fg', 'accentFg'], ['--accent-ink', 'accentInk']] as const) {
          const [l, c, h] = new RegExp(`\\s${token}: oklch\\(([^)]+)\\)`).exec(block)![1]!.split(' ').map(Number)
          expect(generated[scheme][theme].colors[key], `${scheme} ${token}`).toBe(hex(oklchToRgb({ l: l!, c: c!, h: h! })))
        }
      }
    })

    it(`show Mango in ${theme} as a browser does`, () => {
      const made: Record<string, string> = generated.mango[theme].colors
      const off: string[] = []
      for (const [key, want] of Object.entries(theme === 'dark' ? darkMango : lightMango)) {
        const a = channels(made[key]!)
        const b = channels(want)
        // One step in a channel is rounding.
        if (a.slice(0, 3).some((v, i) => Math.abs(v - b[i]!) > 1) || a[3] !== b[3]) off.push(`${key}: ${made[key]} vs ${want}`)
      }
      expect(off).toEqual([])
      expect(Object.keys(theme === 'dark' ? darkMango : lightMango)).toHaveLength(COLOR_TOKENS.length)
    })

    it(`paint ${theme} surfaces only in gradient schemes`, () => {
      for (const scheme of SCHEME_NAMES) {
        const { paint } = paletteFor(scheme, theme)
        if (!gradients.includes(scheme)) {
          expect(paint).toEqual({})
          continue
        }
        expect(Object.keys(paint)).toEqual(Object.keys(PAINT_TOKENS))
        for (const image of Object.values(paint)) {
          expect(image).toMatch(/^linear-gradient\(\d+deg(, #[a-f0-9]{6} [\d.]+%){2,}\)$/)
        }
        expect(paint.app).not.toBe(paletteFor(scheme, theme === 'light' ? 'dark' : 'light').paint.app)
      }
    })
  }
})

describe('reading tokens.css', () => {
  const mango = (sheet: string) => build(sheet).mango!.dark!

  it('follows aliases, through several names', () => {
    const { colors } = generated.mango.dark
    expect(colors.bgPanel).toBe(colors.bgCanvas)
    expect(colors.ripeQueued).toBe(colors.ripeIdle)
    expect(mango(withToken('--bg-canvas', 'var(--bg-app)')).colors.termBg).toBe(colors.bgApp)
  })

  it('keeps alpha of rgb(), oklch() and a mix with transparent', () => {
    const { colors } = generated.mango.dark
    expect(colors.accentSoft).toBe('rgba(255, 159, 67, 0.14)')
    expect(colors.bgHover).toBe('rgba(255, 255, 255, 0.05)')
    expect(colors.selection).toBe('rgba(255, 159, 67, 0.32)')
    expect(generated.blue.dark.colors.focusRing).toMatch(/^rgba\(\d+, \d+, \d+, 0\.75\)$/)
  })

  it('mixes two colours', () => {
    expect(mango(withToken('--selection', 'color-mix(in oklab, #ffffff, #000000)')).colors.selection).toBe('#636363')
    expect(mango(withToken('--selection', 'color-mix(in oklch, #ff9f43 100%, #000000)')).colors.selection).toBe('#ff9f43')
  })

  it('blends gradients as oklab does, with stops where sRGB would drift', () => {
    expect(generated.dusk.dark.paint.app).toBe('linear-gradient(160deg, #0d1816 0%, #0c1111 100%)')
    expect(generated.dusk.dark.paint.swatchSheet).toMatch(/ 0%, .+ 42\.5%, .+ 85%\)$/)
  })

  it('reads shadows', () => {
    expect(generated.mango.dark.shadow.soft).toBe('0px 4px 14px -6px rgba(0, 0, 0, 0.5)')
  })

  it.each([
    ['--fg', 'hsl(0 0% 50%)', /--fg \(mango, dark\): not a colour/],
    ['--fg', 'var(--nowhere)', /--fg \(mango, dark\): --nowhere is not set/],
    ['--fg-subtle', 'var(--fg-faint)', /--fg-\w+ \(mango, dark\): --fg-\w+ refers to itself/],
    ['--selection', 'color-mix(in hsl, #ffffff, #000000)', /--selection .*color-mix/],
    ['--shadow-pop', '0 1em red', /--shadow-pop .*not a shadow/],
    ['--swatch-sheet', 'radial-gradient(#ffffff, #000000)', /--swatch-sheet \(dusk, dark\): not a gradient/],
    ['--paint-sheet', 'url(x.png)', /--paint-sheet \(mango, dark\): not a colour/],
  ])('stops at %s: %s and names it', (name, value, message) => {
    expect(() => build(withToken(name, value))).toThrow(message)
  })

  it('stops when a token is gone, or tokens.css has a scheme the phone lacks', () => {
    expect(() => build(css.replace(/\s--bg-quote:[^;]+;/g, ''))).toThrow(/--bg-quote \(mango, dark\): not set/)
    expect(() => build(`${css}\n:root[data-scheme='plum'] { --accent: #ffffff; }`)).toThrow(/plum/)
  })
})

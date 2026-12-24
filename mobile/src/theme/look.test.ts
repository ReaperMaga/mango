import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/translate'
import type { Translate } from '@/i18n'
import { buildFonts, familiesFor } from './fonts'
import {
  CORNERS, DEFAULT_LOOK, labelOf, loadLook, lookSummary, MONO_FONTS, MOTIONS, normalizeLook, optionsOf, RADIUS_SCALE, savedLook, SCHEMES, TEXT_SCALE,
  TEXT_SIZES, UI_FONTS,
} from './look'
import { generated } from './schemes.generated'
import { darken, fontSizeFor, radiusFor, typeFor } from './tokens'

const inLanguage = (locale: 'en' | 'de' | 'ru'): Translate => (key, params, count) => translate(locale, key, params, count)
const [en, de, ru] = [inLanguage('en'), inLanguage('de'), inLanguage('ru')]

describe('normalizeLook', () => {
  it('is the default for nothing or junk', () => {
    expect(normalizeLook(null)).toEqual(DEFAULT_LOOK)
    expect(normalizeLook('x')).toEqual(DEFAULT_LOOK)
    expect(normalizeLook({ scheme: 'nope', fontUi: 'comic', textSize: 9 })).toEqual(DEFAULT_LOOK)
  })

  it('keeps valid choices and fills in the rest, so data from an older build loads', () => {
    expect(normalizeLook({ scheme: 'uchiha', corners: 'round' })).toEqual({ ...DEFAULT_LOOK, scheme: 'uchiha', corners: 'round' })
  })

  it('offers exactly the schemes that were generated', () => {
    expect(SCHEMES.map(s => s.value).sort()).toEqual(Object.keys(generated).sort())
  })
})

describe('loadLook', () => {
  /** What 0.7.1 wrote under `mango.look` when only the scheme was ever changed. */
  const old = { scheme: 'graphite', fontUi: 'inter', fontMono: 'jetbrains-mono', textSize: 'large', corners: 'round', motion: 'reduced' }

  it('moves a look saved by 0.7.1 to the new default fonts and gives Graphite its new name', () => {
    expect(loadLook(old)).toEqual({ scheme: 'mango', fontUi: 'geist', fontMono: 'geist-mono', textSize: 'large', corners: 'round', motion: 'reduced' })
  })

  it('keeps every other choice made in 0.7.1', () => {
    const chosen = { ...old, scheme: 'uchiha', fontUi: 'manrope', fontMono: 'fira-code' }
    expect(loadLook(chosen)).toEqual(chosen)
    for (const scheme of ['mango', 'blue', 'teal', 'green', 'purple', 'pink', 'red', 'slate', 'uchiha', 'dusk', 'fjord', 'midnight', 'iris', 'ember', 'fern', 'ripen', 'blush', 'grove']) {
      expect(loadLook({ ...old, scheme }).scheme).toBe(scheme)
    }
  })

  it('moves only once: Inter and JetBrains Mono chosen now stay', () => {
    const inter = { ...DEFAULT_LOOK, fontUi: 'inter' as const, fontMono: 'jetbrains-mono' as const }
    const stored: unknown = JSON.parse(JSON.stringify(savedLook(inter)))
    expect(loadLook(stored)).toEqual(inter)
    expect(loadLook(JSON.parse(JSON.stringify(savedLook(loadLook(stored)))))).toEqual(inter)
  })

  it('is the default for nothing or junk', () => {
    for (const v of [null, undefined, 'x', 4, []]) expect(loadLook(v)).toEqual(DEFAULT_LOOK)
  })
})

describe('scales', () => {
  it('follow the desktop', () => {
    expect(TEXT_SCALE).toEqual({ small: 0.92, default: 1, large: 1.08, xlarge: 1.16 })
    expect(RADIUS_SCALE).toEqual({ sharp: 0.4, default: 1, round: 1.5 })
  })

  it('size the text and the corners', () => {
    expect(fontSizeFor('default').body).toBe(16)
    expect(fontSizeFor('xlarge').body).toBeGreaterThan(fontSizeFor('large').body)
    expect(fontSizeFor('small').micro).toBeGreaterThanOrEqual(10)
    expect(radiusFor('default')).toEqual({ xs: 4, sm: 6, md: 6, lg: 10, pill: 999 })
    expect(radiusFor('sharp').lg).toBeLessThan(radiusFor('default').lg)
    expect(radiusFor('round').pill).toBe(999)
  })

  it('follow DESIGN.md: size, line and one of two weights', () => {
    const fonts = buildFonts('geist', 'geist-mono')
    const type = typeFor(fonts, 'default')
    const spec = (name: keyof typeof type) => [type[name].fontSize, type[name].lineHeight, type[name].fontFamily]
    expect(spec('headline')).toEqual([22, 28, 'Geist_500Medium'])
    expect(spec('chat')).toEqual([16, 24, 'Geist_400Regular'])
    expect(spec('body')).toEqual([16, 24, 'Geist_400Regular'])
    expect(spec('bodySm')).toEqual([15, 22, 'Geist_400Regular'])
    expect(spec('label')).toEqual([15, 22, 'Geist_500Medium'])
    expect(spec('caption')).toEqual([13, 18, 'Geist_400Regular'])
    expect(spec('captionStrong')).toEqual([13, 18, 'Geist_500Medium'])
    expect(spec('code')).toEqual([14, 21, 'GeistMono_400Regular'])
    expect(spec('mono')).toEqual([13, 20, 'GeistMono_400Regular'])
    for (const style of Object.values(type)) expect(style).not.toHaveProperty('letterSpacing')
  })

  it('keep line heights in step with the size', () => {
    const fonts = buildFonts('inter', 'jetbrains-mono')
    const big = typeFor(fonts, 'xlarge')
    expect(big.chat).toMatchObject({ fontSize: 19, lineHeight: 28 })
    for (const style of Object.values(big)) expect(style.lineHeight).toBeGreaterThan(style.fontSize)
  })
})

describe('fonts', () => {
  it('name a file per weight for a custom font, and a weight for the system font', () => {
    const f = buildFonts('geist', 'fira-code')
    expect(f.strong).toEqual({ fontFamily: 'Geist_500Medium' })
    expect(f.mono).toEqual({ fontFamily: 'FiraCode_400Regular' })
    const sys = buildFonts('system', 'system')
    expect(sys.strong).toEqual({ fontWeight: '500' })
    expect(sys.mono.fontFamily).toBeTruthy()
  })

  it('have two weights: the older names are the strong one', () => {
    for (const f of [buildFonts('inter', 'geist-mono'), buildFonts('system', 'system')]) {
      expect([f.medium, f.semibold, f.bold]).toEqual([f.strong, f.strong, f.strong])
      expect([f.monoMedium, f.monoSemibold]).toEqual([f.monoStrong, f.monoStrong])
    }
  })

  it('keep the regular face for a font without an italic', () => {
    expect(buildFonts('manrope', 'jetbrains-mono').italic).toEqual({ fontFamily: 'Manrope_400Regular', fontStyle: 'italic' })
    expect(buildFonts('inter', 'jetbrains-mono').italic).toEqual({ fontFamily: 'Inter_400Regular_Italic' })
  })

  it('load only what is chosen', () => {
    expect(familiesFor('system', 'system')).toEqual([])
    expect(familiesFor('inter', 'system')).toHaveLength(3)
    expect(familiesFor('manrope', 'geist-mono')).toEqual(['Manrope_400Regular', 'Manrope_500Medium', 'GeistMono_400Regular', 'GeistMono_500Medium'])
  })
})

describe('lookSummary', () => {
  it('names the scheme, and the text size when it is not the default', () => {
    expect(lookSummary(DEFAULT_LOOK, en)).toBe('Mango')
    expect(lookSummary({ ...DEFAULT_LOOK, scheme: 'blue', textSize: 'large' }, en)).toBe('Blue · Large text')
  })

  it('uses the desktop\'s names in German and Russian', () => {
    const look = { ...DEFAULT_LOOK, scheme: 'dusk', textSize: 'xlarge' } as const
    expect(lookSummary(look, de)).toBe('Dämmerung · Text: Sehr groß')
    expect(lookSummary(look, ru)).toBe('Закат · Текст: Очень крупный')
  })
})

describe('the choices', () => {
  it('have a name in every language, an unshortened one', () => {
    for (const tr of [en, de, ru]) {
      for (const choices of [SCHEMES, UI_FONTS, MONO_FONTS, TEXT_SIZES, CORNERS, MOTIONS]) {
        for (const { value, label } of optionsOf<string>(choices, tr)) expect(label, value).not.toMatch(/^$|^appearance\./)
      }
    }
    expect(labelOf(TEXT_SIZES, 'xlarge', en)).toBe('Extra large')
    expect(labelOf(SCHEMES, 'midnight', de)).toBe('Mitternacht')
    expect(labelOf(SCHEMES, 'ripen', ru)).toBe('Созревание')
    expect(labelOf(UI_FONTS, 'geist', ru)).toBe('Geist')
    expect(labelOf(UI_FONTS, 'system', de)).toBe('Systemschrift')
  })
})

describe('darken', () => {
  it('scales each channel down and keeps the hex form', () => {
    expect(darken('#ec6f00', 0.28)).toBe('#aa5000')
    expect(darken('#ffffff', 0.5)).toBe('#808080')
  })

  it('leaves white-less edge cases and non-hex colours alone', () => {
    expect(darken('#ff903d', 0)).toBe('#ff903d')
    expect(darken('#000000', 0.5)).toBe('#000000')
    expect(darken('rgba(1, 2, 3, 0.5)', 0.5)).toBe('rgba(1, 2, 3, 0.5)')
    expect(darken('#ffffff', 5)).toBe('#000000')
  })
})

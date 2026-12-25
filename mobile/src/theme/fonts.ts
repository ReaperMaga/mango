import type { MonoFont, UiFont } from './look'

/**
 * Font faces by name. A face is what goes into a style: a custom font is one file per weight, so
 * it is named by family and carries no weight; the system font is one family at several weights.
 * Which files exist is `fontAssets.ts` (native and web only: it loads the .ttf files).
 */
export interface FontFace {
  fontFamily?: string
  fontWeight?: '400' | '500'
  fontStyle?: 'italic'
}

export interface Fonts {
  regular: FontFace
  /** The second of the two weights (DESIGN.md): names and headings. */
  strong: FontFace
  /** `strong` under its older names. */
  medium: FontFace
  semibold: FontFace
  bold: FontFace
  /** Emphasis in agent prose. */
  italic: FontFace
  mono: FontFace
  monoStrong: FontFace
  /** `monoStrong` under its older names. */
  monoMedium: FontFace
  monoSemibold: FontFace
}

/** The family names the .ttf files are registered under (`@expo-google-fonts/*` calls them these). */
interface Family { regular: string; strong: string; italic: string | null }

const SANS: Record<Exclude<UiFont, 'system'>, Family> = {
  inter: { regular: 'Inter_400Regular', strong: 'Inter_500Medium', italic: 'Inter_400Regular_Italic' },
  geist: { regular: 'Geist_400Regular', strong: 'Geist_500Medium', italic: 'Geist_400Regular_Italic' },
  'dm-sans': { regular: 'DMSans_400Regular', strong: 'DMSans_500Medium', italic: 'DMSans_400Regular_Italic' },
  manrope: { regular: 'Manrope_400Regular', strong: 'Manrope_500Medium', italic: null },
}

const MONO: Record<Exclude<MonoFont, 'system'>, { regular: string; strong: string }> = {
  'jetbrains-mono': { regular: 'JetBrainsMono_400Regular', strong: 'JetBrainsMono_500Medium' },
  'fira-code': { regular: 'FiraCode_400Regular', strong: 'FiraCode_500Medium' },
  'source-code-pro': { regular: 'SourceCodePro_400Regular', strong: 'SourceCodePro_500Medium' },
  'geist-mono': { regular: 'GeistMono_400Regular', strong: 'GeistMono_500Medium' },
}

/** The phone's own monospace: Menlo on iOS (a browser falls back to its own). */
const SYSTEM_MONO = typeof document !== 'undefined' ? 'ui-monospace, Menlo, Consolas, monospace' : 'Menlo'

/** The family names a choice needs loaded (none for the system fonts). */
export function familiesFor(ui: UiFont, mono: MonoFont): string[] {
  const out: string[] = []
  if (ui !== 'system') {
    const f = SANS[ui]
    out.push(f.regular, f.strong)
    if (f.italic) out.push(f.italic)
  }
  if (mono !== 'system') out.push(...Object.values(MONO[mono]))
  return out
}

export function buildFonts(ui: UiFont, mono: MonoFont): Fonts {
  const sans = ui === 'system' ? null : SANS[ui]
  const code = mono === 'system' ? null : MONO[mono]
  const strong: FontFace = sans ? { fontFamily: sans.strong } : { fontWeight: '500' }
  const monoStrong: FontFace = code ? { fontFamily: code.strong } : { fontFamily: SYSTEM_MONO, fontWeight: '500' }
  return {
    regular: sans ? { fontFamily: sans.regular } : { fontWeight: '400' },
    strong,
    medium: strong,
    semibold: strong,
    bold: strong,
    // A font without an italic keeps its regular face; the style asks the system to slant it where it can.
    italic: sans ? (sans.italic ? { fontFamily: sans.italic } : { fontFamily: sans.regular, fontStyle: 'italic' }) : { fontWeight: '400', fontStyle: 'italic' },
    mono: code ? { fontFamily: code.regular } : { fontFamily: SYSTEM_MONO, fontWeight: '400' },
    monoStrong,
    monoMedium: monoStrong,
    monoSemibold: monoStrong,
  }
}

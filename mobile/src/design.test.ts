import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

/**
 * The design system (DESIGN.md) on the phone, kept by a test as `tests/design.test.ts` keeps the desktop's: one set of
 * controls, two weights, one type scale, one set of corners, colours from the theme. A file that needs an exception is
 * named in `ALLOWED` with the reason, never by loosening a rule. `NOT_MOVED` lists the files that still have the old
 * look: a screen moved to the kit leaves it, and nothing is added.
 */
const src = fileURLToPath(new URL('.', import.meta.url))

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) walk(path, out)
    else if (/\.tsx?$/.test(name) && !/\.(test|generated|fixture)\.tsx?$/.test(name)) out.push(path)
  }
  return out
}

/** Without comments: what a rule forbids may be named in one. Links keep their `//`. */
function strip(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
    .replace(/(^|\s)\/\/[^\n]*/g, '$1')
}

/** Where the design's values are defined, and code that draws nothing. */
const SKIP = /^(theme|remote|ssh|state|i18n|agents|notify)\//
const files = walk(src)
  .map(path => ({ name: relative(src, path).replace(/\\/g, '/'), text: strip(readFileSync(path, 'utf8').replace(/\r\n/g, '\n')) }))
  .filter(f => !SKIP.test(f.name))

type Rule = 'controls' | 'colours' | 'sizes' | 'weights' | 'corners' | 'icons' | 'spacing' | 'labels'

const all = (text: string, re: RegExp) => [...text.matchAll(re)].map(m => m[0].replace(/\s+/g, ' '))

/** The opening tags of a component, whole: a `>` inside `{…}` does not end one. */
function tags(text: string, name: string): string[] {
  const out: string[] = []
  for (const m of text.matchAll(new RegExp(`<${name}(?=[\\s/>])`, 'g'))) {
    let depth = 0
    let end = m.index
    for (; end < text.length; end++) {
      if (text[end] === '{') depth++
      else if (text[end] === '}') depth--
      else if (text[end] === '>' && depth === 0) break
    }
    out.push(text.slice(m.index, end + 1).replace(/\s+/g, ' '))
  }
  return out
}

/** Inks that say something: the accent, a status, a diff, a file kind. An icon has none of them. */
const COLOURED = /\bcolors\.(?:accent|ripe|diff|file|term|chip|brand|error|waiting)\w*/
/** The one mark that has the accent as its ink: the check at the end of a chosen row. */
const CHOSEN = /^<Check .*\bcolor=\{t\.colors\.accentInk\}/

/**
 * Lucide icons, by the names a file imports or gives them (`icon: Icon`), and objects of icon props
 * (`{ size, strokeWidth, color }`): one of the two sizes, the one stroke, gray. An agent's logo keeps the size too.
 */
function badIcons(text: string): string[] {
  const names = [...text.matchAll(/import \{([^}]*)\} from 'lucide-react-native'/g)]
    .flatMap(m => m[1]!.split(','))
    .map(n => n.trim())
    .filter(n => /^[A-Z]/.test(n) && n !== 'LucideProps')
    .map(n => n.split(/\s+as\s+/).at(-1)!)
  const icons = [...new Set([...names, 'Icon'])].flatMap(n => tags(text, n))
  const props = [...text.matchAll(/\{[^{}]*\bstrokeWidth:[^{}]*\}/g)].map(m => m[0].replace(/\s+/g, ' '))
  return [
    ...[...icons, ...tags(text, 'AgentIcon')].filter(tag => /\bsize=\{[^}]*\d/.test(tag)),
    ...icons.filter(tag => /\bstrokeWidth=\{[^}]*\d/.test(tag) || (COLOURED.test(tag) && !CHOSEN.test(tag))),
    ...props.filter(p => /\b(?:size|strokeWidth):[^,}]*\d/.test(p) || COLOURED.test(p)),
  ]
}

/** What each rule finds in a file's text. */
const RULES: Record<Rule, { find: (text: string) => string[]; say: string }> = {
  controls: {
    find: text => all(text, /<TextInput\b|\bimport \{[^}]*\b(?:Switch|Button)\b[^}]*\} from 'react-native'/g),
    say: 'Use TextField, SearchField, Select, Switch or ToggleRow instead of a raw control',
  },
  colours: {
    find: text => [
      ...all(text, /['"]#[0-9a-f]{3,8}['"]/gi),
      ...all(text, /\b(?:rgba?|hsla?|oklch)\(\s*\d/g),
      ...all(text, /\b(?:color|[a-z]+Color)[:=]\s*['"](?!transparent)[a-z]+['"]/g),
      // The ground ladder has no panel, ink has three grades, and nothing lies on a tinted wash.
      ...all(text, /\bcolors\.(?:bgPanel|fgFaint|accentSoft|accentLine|accentWash|waitingWash|waitingLine|errorWash|errorLine\w*|chip\w+|ripeQueued\w*)\b/g),
    ],
    say: 'Colours are the theme\'s: grounds, lines, three grades of ink, the accent and the status inks',
  },
  sizes: {
    find: text => [
      ...all(text, /\b(?:fontSize|lineHeight):\s*[\d.]+/g),
      ...all(text, /\bletterSpacing:\s*-?[\d.]+/g),
      ...all(text, /\bvariant=(?:\{[^}]*)?["'](?:display|title|body|micro|monoSm)["']/g),
    ],
    say: 'Text is one of the variants headline, chat, bodySm, label, caption, captionStrong, code and mono',
  },
  weights: {
    find: text => [
      ...all(text, /\bfontWeight:\s*[^,}\n]+/g),
      ...all(text, /\bfonts\.(?:semibold|bold)\b/g),
    ],
    say: 'Text has two weights: regular, and the Medium face (`label`, `captionStrong`)',
  },
  corners: {
    find: text => [
      ...all(text, /\bradius\.(?:pill|md)\b/g),
      // 1 to 3 round off a mark (a bar, a handle), not a box. A circle is half its own size.
      ...all(text, /\bborder(?:\w+)?Radius:\s*(?:[4-9]|\d{2,})\b/g),
    ],
    say: 'Corners are radius.xs, sm and lg; there are no pills',
  },
  icons: {
    find: text => [...badIcons(text), ...all(text, /\bstrokeWidth=\{(?!icon)[^}]*\d[^}]*\}/g)],
    say: 'Icons are gray, at icon.size or icon.small and with icon.stroke; a state is a dot and a word (Status)',
  },
  spacing: {
    // Up to 3 is a mark's own drawing (the bars of a level, a dot in its column), not space between things.
    find: text => all(text, /\b(?:gap|rowGap|columnGap|(?:padding|margin)(?:Top|Bottom|Left|Right|Start|End|Horizontal|Vertical)?):\s*(?:[4-9]|\d{2,})\b/g),
    say: 'Space comes from the scale: space[n], edge or height',
  },
  labels: {
    find: text => all(text, /\btextTransform:\s*['"](?:uppercase|capitalize)['"]|\.toUpperCase\(\)\s*\}?\s*<\/Text>/g),
    say: 'Labels are written the way they are read',
  },
}

/** File -> why it may break the rule. */
const ALLOWED: Partial<Record<Rule, Record<string, string>>> = {
  controls: {
    'ui/TextField.tsx': 'the field itself',
    'ui/SearchField.tsx': 'the search field itself',
    'chat/ChatComposer.tsx': 'the composer: it grows, takes files, pictures and commands',
  },
  colours: {
    'ui/RipenessDot.tsx': 'black and white are what a mask shows and hides',
  },
  icons: {
    'ui/RipenessDot.tsx': 'the fruit is drawn on its own 12-unit grid',
    'ui/FolderIcon.tsx': 'drawn on a 16-unit grid: the same line at 18pt',
    'ui/Checkbox.tsx': 'the check inside a box is small and heavy, as on the desktop',
  },
}

/** Files that still have the old look. Move a screen to the kit, then take its line out. */
const NOT_MOVED: string[] = [
  'app/add-server.tsx',
  'app/changes.tsx',
  'app/check.tsx',
  'app/diff.tsx',
  'app/env/[id]/index.tsx',
  'app/pull.tsx',
  'app/release.tsx',
  'app/releases.tsx',
  'app/settings/notifications.tsx',
  'app/team.tsx',
  'app/workspace.tsx',
  'chat/ChangeRow.tsx',
  'chat/PullDetail.tsx',
  'chat/PullMerge.tsx',
  'chat/ReleaseDetail.tsx',
  'plugins/mission-control/ChatRow.tsx',
  'plugins/mission-control/MissionControl.tsx',
  'plugins/mission-control/ReviewSheet.tsx',
  'screens/EnvActions.tsx',
  'screens/JoinScreen.tsx',
  'screens/Terminal.tsx',
  'screens/settings/SettingsPage.tsx',
]

/** The kit works out what brings a control to 44pt (its line, its text's height); what is built from it takes the scale. */
const excused = (rule: Rule, name: string) => !!ALLOWED[rule]?.[name] || NOT_MOVED.includes(name) || (rule === 'spacing' && name.startsWith('ui/'))

for (const [rule, { find, say }] of Object.entries(RULES) as [Rule, (typeof RULES)[Rule]][]) {
  test(`${rule}: ${say}`, () => {
    const bad = files
      .filter(f => !excused(rule, f.name))
      .map(f => ({ name: f.name, hits: [...new Set(find(f.text))] }))
      .filter(f => f.hits.length)
    expect(bad.map(f => `${f.name}: ${f.hits.slice(0, 6).join(' | ')}`)).toEqual([])
  })
}

test('the rules find what they are for', () => {
  const finds = (rule: Rule, text: string) => RULES[rule].find(strip(text)).length > 0
  expect(finds('controls', '<TextInput value="" />')).toBe(true)
  expect(finds('controls', '<TextField label="Host" />')).toBe(false)
  expect(finds('controls', 'import { Platform, Switch } from \'react-native\'')).toBe(true)
  expect(finds('controls', 'import { Switch } from \'@/ui\'')).toBe(false)
  expect(finds('colours', 'color: \'#fff\'')).toBe(true)
  expect(finds('colours', 'backgroundColor: \'red\'')).toBe(true)
  expect(finds('colours', 'borderColor: \'transparent\'')).toBe(false)
  expect(finds('colours', 'backgroundColor: t.colors.bgPanel')).toBe(true)
  expect(finds('colours', '// was #fff\nbackgroundColor: t.colors.bgInset')).toBe(false)
  expect(finds('sizes', 'fontSize: 13')).toBe(true)
  expect(finds('sizes', '<Text variant={on ? \'micro\' : \'caption\'}>')).toBe(true)
  expect(finds('sizes', 'fontSize: t.type.bodySm.fontSize')).toBe(false)
  expect(finds('weights', '...t.fonts.semibold')).toBe(true)
  expect(finds('weights', '...t.fonts.medium')).toBe(false)
  expect(finds('corners', 'borderRadius: t.radius.pill')).toBe(true)
  expect(finds('corners', 'borderRadius: 999')).toBe(true)
  expect(finds('corners', 'borderRadius: 2')).toBe(false)
  expect(finds('spacing', 'gap: 10')).toBe(true)
  expect(finds('spacing', 'paddingVertical: 6,')).toBe(true)
  expect(finds('spacing', 'gap: space[2]')).toBe(false)
  expect(finds('icons', '<Check size={18} strokeWidth={2.25} />')).toBe(true)
  expect(finds('icons', '<Check size={icon.size} strokeWidth={icon.stroke} />')).toBe(false)
  const lucide = (tag: string) => finds('icons', `import { Bell, Check, Trash2 as Bin, type LucideProps } from 'lucide-react-native'\n${tag}`)
  expect(lucide('<Bell size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />')).toBe(false)
  expect(lucide('<Bell size={20} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />')).toBe(true)
  expect(lucide('<Bell {...gray} color={t.colors.accentInk} />')).toBe(true)
  expect(lucide('<Bin\n  {...gray}\n  color={on ? t.colors.fg : t.colors.ripeErrorFg}\n/>')).toBe(true)
  expect(lucide('<Bell onPress={() => { if (a > b) go() }} color={t.colors.ripeDoneFg} />')).toBe(true)
  expect(lucide('<Check {...gray} color={t.colors.accentInk} />')).toBe(false)
  expect(lucide('<Check {...gray} color={t.colors.ripeDoneFg} />')).toBe(true)
  expect(lucide('<Icon {...gray} color={t.colors.accentInk} />')).toBe(true)
  expect(lucide('<Text style={{ color: t.colors.accentInk }} />')).toBe(false)
  expect(finds('icons', 'const gray = { size: 20, strokeWidth: icon.stroke, color: t.colors.fgSubtle }')).toBe(true)
  expect(finds('icons', 'const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.accentInk }')).toBe(true)
  expect(finds('icons', 'const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }')).toBe(false)
  expect(finds('icons', '<AgentIcon agent="claude" size={20} />')).toBe(true)
  expect(finds('icons', '<AgentIcon agent="claude" size={icon.size} color={t.colors.brandClaude} />')).toBe(false)
  expect(finds('labels', 'textTransform: \'uppercase\'')).toBe(true)
})

test('the list of files not moved yet only gets shorter', () => {
  const known = new Map(files.map(f => [f.name, f.text]))
  const done = NOT_MOVED.filter((name) => {
    const text = known.get(name)
    return text === undefined || !(Object.keys(RULES) as Rule[]).some(r => !ALLOWED[r]?.[name] && RULES[r].find(text).length)
  })
  expect(done, 'These keep every rule now (or are gone): take them out of NOT_MOVED').toEqual([])
  expect(NOT_MOVED.filter(n => n.startsWith('ui/') || n.startsWith('dev/')), 'The kit keeps its own rules').toEqual([])
})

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

type Rule = 'controls' | 'colours' | 'sizes' | 'weights' | 'corners' | 'icons' | 'labels'

const all = (text: string, re: RegExp) => [...text.matchAll(re)].map(m => m[0].replace(/\s+/g, ' '))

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
    find: text => all(text, /\bstrokeWidth=\{(?!1\.75\}|icon)[^}]+\}/g),
    say: 'Icons are drawn with one stroke, 1.75',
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
  'app/chat/[id].tsx',
  'app/check.tsx',
  'app/diff.tsx',
  'app/env/[id]/index.tsx',
  'app/index.tsx',
  'app/project.tsx',
  'app/pull.tsx',
  'app/release.tsx',
  'app/releases.tsx',
  'app/settings/notifications.tsx',
  'app/team.tsx',
  'app/workspace.tsx',
  'chat/ChangeRow.tsx',
  'chat/ChatApproval.tsx',
  'chat/ChatChanges.tsx',
  'chat/ChatCommandMenu.tsx',
  'chat/ChatComposer.tsx',
  'chat/ChatContext.tsx',
  'chat/ChatDiff.tsx',
  'chat/ChatFind.tsx',
  'chat/ChatLinks.tsx',
  'chat/ChatMarkdown.tsx',
  'chat/ChatMessage.tsx',
  'chat/ChatPicture.tsx',
  'chat/ChatQuestion.tsx',
  'chat/ChatSteps.tsx',
  'chat/ChatTasks.tsx',
  'chat/ChatTool.tsx',
  'chat/PullDetail.tsx',
  'chat/PullMerge.tsx',
  'chat/ReleaseDetail.tsx',
  'chat/ThreadRow.tsx',
  'plugins/mission-control/ChatRow.tsx',
  'plugins/mission-control/MissionControl.tsx',
  'plugins/mission-control/ReviewSheet.tsx',
  'screens/EnvActions.tsx',
  'screens/HomeStart.tsx',
  'screens/JoinScreen.tsx',
  'screens/NewChat.tsx',
  'screens/PlanLimits.tsx',
  'screens/ProjectList.tsx',
  'screens/Terminal.tsx',
  'screens/ThreadSections.tsx',
  'screens/UsageGauge.tsx',
  'screens/WhatsNew.tsx',
  'screens/settings/SettingsPage.tsx',
]

const excused = (rule: Rule, name: string) => !!ALLOWED[rule]?.[name] || NOT_MOVED.includes(name)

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
  expect(finds('icons', '<Check size={18} strokeWidth={2.25} />')).toBe(true)
  expect(finds('icons', '<Check size={icon.size} strokeWidth={icon.stroke} />')).toBe(false)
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

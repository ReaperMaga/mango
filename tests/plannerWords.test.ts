/**
 * The planner's words: every language says everything, and nothing shown is written outside of the word files.
 *
 *   node --test tests/plannerWords.test.ts            (or: pnpm test)
 *   node tests/plannerWords.test.ts ai workspace      lists what is still written in the source below these places
 */
import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, test } from 'node:test'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { parse } from 'vue/compiler-sfc'
import { setLanguage, spoken } from '../plugins/planner/src/i18n/language.ts'

const SRC = fileURLToPath(new URL('../plugins/planner/src/', import.meta.url))
const AREAS = ['main', 'shell', 'values', 'item', 'views', 'board', 'table', 'ai', 'workspace', 'data'] as const
const EN: Record<(typeof AREAS)[number], string> = {
  main: 'strings.ts', shell: 'shell/strings.ts', values: 'values/strings.ts', item: 'item/strings.ts', views: 'views/strings.ts',
  board: 'views/board/strings.ts', table: 'views/table/strings.ts', ai: 'ai/strings.ts', workspace: 'workspace/strings.ts', data: 'data/strings.ts',
}

/** Attributes people see or hear. */
const SAID = new Set(['label', 'title', 'placeholder', 'aria-label', 'aria-description', 'aria-roledescription', 'hint', 'heading', 'description', 'alt', 'text', 'body'])
/** Names of keys and the like, which look like words. */
const NOT_WORDS = /^(Enter|Escape|Tab|Backspace|Delete|Home|End|Space|Page(Up|Down)|Arrow(Up|Down|Left|Right)|Alt|Shift|Control|Meta|Mod|Planner|Mango|Authorization|Accept|Bearer|JSON|Dialog|ContextMenu|Insert|F2)$/
/** Key chords, and examples of an address, a token and a colour. */
const NOT_SAID = /^((Mod|Ctrl|Shift|Alt)\+\S+\s*)+$|^(placeholder|title)="(https:\/\/\S*|pls_…|#rrggbb|Enter)"$/
/** What is written in the source on purpose, by file. */
const ALLOWED: Record<string, readonly string[]> = {
  // What a model is told is English.
  'ai/draft.ts': ['`Draft Planner content', 'To change the CURRENT database'],
  // Mistakes in the code, and what is only logged.
  'context.ts': ['Used outside of the planner.'],
  'data/cache.ts': ['IndexedDB'],
  // Part of the Markdown that is stored, whatever language it was written in.
  'item/notes/markdown.ts': ['Database'],
  // Names of keys, and CSS.
  'item/notes/NotesEditor.vue': ['`Ctrl+${k}`'],
  'shell/keys.ts': ['Ctrl'],
  'ui/ColorPicker.vue': ['Arrow'],
  'ui/colors.ts': ['`color-mix('],
}

const isWord = (text: string) => {
  const t = text.trim()
  return /^[“"(+·\s\d]*[A-Z]([a-z]+| [a-z]{2,})/.test(t) && !NOT_WORDS.test(t) && !NOT_SAID.test(t) && !/^[A-Z][a-z]+(-[A-Z][a-z]+)+$/.test(t) && !/^[A-Z][a-z]+([A-Z][a-z]+)+$/.test(t)
}

/** Texts in a script that read like something shown, but for what is logged, compared or a type. */
function inScript(code: string, add: (text: string, at: number) => void) {
  const file = ts.createSourceFile('x.ts', code, ts.ScriptTarget.Latest, true)
  const visit = (n: ts.Node): void => {
    if (ts.isImportDeclaration(n) || ts.isTypeNode(n) || ts.isInterfaceDeclaration(n) || ts.isTypeAliasDeclaration(n) || ts.isCaseClause(n) && ts.isStringLiteral(n.expression) && !n.statements.length) return
    if (ts.isCallExpression(n) && /(\blog\.\w+|console\.\w+|\bwarn|\.on)$/.test(n.expression.getText(file))) return
    if (ts.isStringLiteralLike(n)) {
      const compared = ts.isBinaryExpression(n.parent) && /^[!=]==?$/.test(n.parent.operatorToken.getText(file)) || ts.isCaseClause(n.parent)
      const key = ts.isPropertyAssignment(n.parent) && n.parent.name === n
      if (!compared && !key && isWord(n.text)) add(n.text, n.getStart(file))
    } else if (ts.isTemplateExpression(n)) {
      const whole = [n.head.text, ...n.templateSpans.map(s => s.literal.text)]
      if (isWord(n.head.text) || whole.some(t => /[a-z]{2,} [a-z]{2,}/.test(t) && !/pl-|is-|--|url\(/.test(t))) add(n.getText(file), n.getStart(file))
    }
    ts.forEachChild(n, visit)
  }
  visit(file)
}

interface Node { type: number; loc: { start: { line: number } }; content?: unknown; children?: Node[]; props?: Prop[]; branches?: Node[] }
interface Prop { type: number; name: string; value?: { content: string }; exp?: { content: string }; loc: { start: { line: number } } }

/** Every text in the planner's source that people would see untranslated. */
export function written(below: readonly string[] = ['']): string[] {
  const out: string[] = []
  const files = readdirSync(SRC, { recursive: true, encoding: 'utf8' }).map(f => f.replaceAll('\\', '/')).sort()
    .filter(f => /\.(vue|ts)$/.test(f) && !f.startsWith('i18n/') && !/(^|\/)strings\.ts$/.test(f) && below.some(b => f.startsWith(b)))
  for (const f of files) {
    const source = readFileSync(join(SRC, f), 'utf8')
    const allowed = ALLOWED[f] ?? []
    const add = (text: string, line: number) => {
      const t = text.trim().replace(/\s+/g, ' ')
      if (!allowed.some(a => t.startsWith(a))) out.push(`${f}:${line}: ${t.slice(0, 120)}`)
    }
    const script = (code: string, first: number) => inScript(code, (t, at) => add(t, first + code.slice(0, at).split('\n').length - 1))
    if (f.endsWith('.ts')) { script(source, 1); continue }
    const { descriptor } = parse(source, { filename: f })
    for (const s of [descriptor.script, descriptor.scriptSetup]) if (s) script(s.content, s.loc.start.line)
    const visit = (n: Node) => {
      if (n.type === 2 && /[A-Za-z]{2,}/.test(String(n.content))) add(String(n.content), n.loc.start.line)
      if (n.type === 5) script(`(${(n.content as { content: string }).content})`, n.loc.start.line)
      for (const p of n.props ?? []) {
        if (p.type === 6 && SAID.has(p.name) && /[A-Za-z]{2,}/.test(p.value?.content ?? '')) {
          const said = `${p.name}="${p.value!.content}"`
          if (!NOT_SAID.test(said)) add(said, p.loc.start.line)
        }
        if (p.type === 7 && p.name !== 'for' && p.name !== 'slot' && p.exp) script(`(${p.exp.content})`, p.loc.start.line)
      }
      for (const c of n.children ?? []) if (typeof c === 'object') visit(c)
    }
    if (descriptor.template?.ast) visit(descriptor.template.ast as unknown as Node)
  }
  return out
}

const named = process.argv.slice(2).filter(a => !a.startsWith('-'))
if (named.length) {
  const found = written(named)
  console.log(found.join('\n') || 'Nothing is written in the source there.')
  process.exit(found.length ? 1 : 0)
}

afterEach(() => setLanguage('en'))

const shape = (o: object, at = ''): string[] => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? shape(v, `${at}${k}.`) : [`${at}${k}: ${typeof v}`])).sort()
const load = async (area: (typeof AREAS)[number]) => ({
  en: (await import(join(SRC, EN[area]))).en as object,
  de: (await import(join(SRC, 'i18n/de', `${area}.ts`)))[area] as object,
  ru: (await import(join(SRC, 'i18n/ru', `${area}.ts`)))[area] as object,
})

test('every language says everything', async () => {
  for (const area of AREAS) {
    const { en, de, ru } = await load(area)
    assert.deepEqual(shape(de), shape(en), `${area} in German`)
    assert.deepEqual(shape(ru), shape(en), `${area} in Russian`)
  }
})

test('nothing shown is written outside of the word files', () => {
  assert.deepEqual(written(), [])
})

test('the language that shows is the one that is read, also through a group that was kept', () => {
  const said = spoken({ en: { a: 'one', of: { b: 'two' } }, de: { a: 'eins', of: { b: 'zwei' } }, ru: { a: 'один', of: { b: 'два' } } })
  const kept = said.of
  assert.deepEqual([said.a, kept.b], ['one', 'two'])
  setLanguage('de')
  assert.deepEqual([said.a, kept.b, { ...kept }], ['eins', 'zwei', { b: 'zwei' }])
  setLanguage('ru')
  assert.deepEqual([said.a, kept.b], ['один', 'два'])
})

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { expect, test } from 'vitest'
import { commandsFor } from '@/chat/commands'
import { usePrefs } from '@/state/prefs'

/**
 * Mango's own words live in `src/i18n/messages`, in three languages: a screen that writes one itself shows it in English
 * to everybody. This reads every file with TypeScript's parser and finds words where a person sees or hears them. What a
 * file may keep is named in `ALLOWED` with the reason, never by loosening a rule.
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

/** The messages themselves, code with a test of its own (its errors are found again by their English), and what only the preview or a developer sees. */
const SKIP = /^(?:i18n\/messages|theme|dev|remote|state|agents)\/|^whatsNew\.ts$|(?:^|\/)(?:mock\w*|simulated)\.ts$/

type Rule = 'text' | 'props' | 'calls' | 'words' | 'sentences'
interface Hit { rule: Rule; line: number; text: string }

/** Attributes and properties a person sees or hears. The first ones hold nothing else, so a single small word counts there too. */
const SPOKEN = /^(?:title|subtitle|label|hint|message|placeholder|description|note|body|caption|heading|detail|about|reason|(?:\w+(?:Title|Subtitle|Label|Hint|Message|Placeholder|Description|Note)))$/
/** These hold ids and values as well: there a word counts when it is written like one a person reads. */
const MIXED = /^(?:name|text|value|word|words|what|why|say|argumentHint|error|\w+Text|\w+Name)$/

/** Functions whose words are shown, said or sent: setters of errors and notes, alerts, announcements. */
const SHOWS = /^(?:set\w*(?:Error|Note|Notice|Problem|Message|Said|Failed|Title|Label)|announce\w*|alert|tell|toast|fail|refuse|onError)$/
/** Errors are shown by whoever catches them. */
const ERRORS = /Error$/

/** Names, commands, code and units, which are the same in every language. */
const SAME = [
  /\b(?:Mango|Mission Control|Claude(?: Code)?|Codex|OpenCode|Anthropic|OpenAI|DeepSeek|GitHub(?: Actions)?|GitLab|Expo|Tailscale|Incus|iPhone|iOS|Android|Geist(?: Mono)?|Inter|Manrope|DM Sans|JetBrains Mono|Fira Code|Source Code Pro)\b/g,
  /\b(?:SSH|HTTPS?|URL|PDF|SVG|PNG|JPEG|CLI|API|CI|QR|UI|TTY|SHA-?256|Ed25519|Markdown|Git|README)\b/g,
  /\b(?:git|gh|glab|npm|pnpm|ssh) [\w-]+|\bssh-keygen [^\n]*|\bCtrl\+[A-Z]\b/g,
  /(?<=\d|\{\}|^)\s*(?:KB|MB|GB|kB|ms|px|pt|[kM])\b/g,
  /https?:\/\/\S+|\bmango:\/\/\S*/g,
]

/** What is left of a text once names, code and units are gone. `{}` stands for a value put in. */
const wordsIn = (text: string) => SAME.reduce((left, re) => left.replace(re, ' '), text).replaceAll('{}', ' ').trim()
const hasWord = (text: string) => /\p{L}{2,}/u.test(wordsIn(text))
/** Written as a name in code or as an example of one: `chat.title`, `needsYou`, `feat/my-change`, `HEAD`, `roundCents()`. Never a plain word, hyphens or not. */
const isCode = (text: string) => /^(?=\S*(?:[._:/@\[\d]|\p{Ll}\p{Lu}|\(\)$))[\p{Ll}\d{][\w.:/@\-[\](){}]*$|^\p{Lu}[\p{Lu}\d_]+$/u.test(text.trim())
/** A small word that may as well be a value: `running`, `folder-open`. */
const isValue = (text: string) => isCode(text) || /^[\p{Ll}\d-]+$/u.test(text.trim())
const isShown = (text: string) => hasWord(text) && !isCode(text)
const isRead = (text: string) => hasWord(text) && !isValue(text)
/** Written to be read, wherever it stands: a capital and at least one more word, `(no words)`, `You: …`. */
const isSentence = (text: string) => {
  const left = wordsIn(text)
  // The path of a drawing, a line for a shell.
  if (/^M-?[\d.]|[;=\\]|\$\(/.test(left)) return false
  return (/^\W*\p{Lu}/u.test(text.trim()) && /\p{L}{2,}[^\p{L}\n]*[ ][^\n]*\p{L}{2,}/u.test(left)) || /^\(\p{L}{2,} .*\)$|^\p{Lu}\p{Ll}+: /u.test(text)
}
/** One word with a capital: a name, a value, or a word to be read, which the place decides. */
const isWord = (text: string) => /^\p{Lu}\p{Ll}+$/u.test(wordsIn(text))

/** The texts an expression can come out as, with where they stand: both sides of `?:`, `??`, `||` and `+`, what a function returns, a joined list. */
function texts(node: ts.Node | undefined, out: Array<{ node: ts.Node; text: string }> = []): typeof out {
  if (!node) return out
  if (ts.isStringLiteralLike(node)) out.push({ node, text: node.text })
  else if (ts.isTemplateExpression(node)) {
    out.push({ node, text: node.head.text + node.templateSpans.map(s => `{}${s.literal.text}`).join('') })
    for (const s of node.templateSpans) texts(s.expression, out)
  }
  else if (ts.isConditionalExpression(node)) { texts(node.whenTrue, out); texts(node.whenFalse, out) }
  else if (ts.isBinaryExpression(node)) {
    const op = node.operatorToken.kind
    if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.PlusToken) texts(node.left, out)
    if (op === ts.SyntaxKind.QuestionQuestionToken || op === ts.SyntaxKind.BarBarToken || op === ts.SyntaxKind.PlusToken || op === ts.SyntaxKind.AmpersandAmpersandToken) texts(node.right, out)
  }
  else if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isSatisfiesExpression(node) || ts.isNonNullExpression(node) || ts.isJsxExpression(node)) texts(node.expression, out)
  else if (ts.isArrayLiteralExpression(node)) for (const e of node.elements) texts(e, out)
  else if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) lookup(node.expression, out)
  else if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
    // `[a, b].filter(Boolean).join(' · ')` shows what the list holds, `ids.map(id => …)` what is made of it, and a question about it neither.
    const method = node.expression.name.text
    if (/^(?:map|flatMap)$/.test(method)) texts(node.arguments[0], out)
    else if (!/^(?:includes|some|every|find\w*|indexOf|has|startsWith|endsWith|test)$/.test(method)) texts(node.expression.expression, out)
  }
  else if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) texts(node.body, out)
  else if (ts.isArrowFunction(node) || ts.isFunctionExpression(node) || ts.isGetAccessor(node) || ts.isMethodDeclaration(node)) returns(node.body, out)
  return out
}

/** `{ a: 'One', b: 'Two' }[key]` shows any of them. */
function lookup(node: ts.Expression, out: Array<{ node: ts.Node; text: string }>) {
  const inner = ts.isParenthesizedExpression(node) || ts.isAsExpression(node) ? node.expression : node
  if (ts.isObjectLiteralExpression(inner)) for (const p of inner.properties) if (ts.isPropertyAssignment(p)) texts(p.initializer, out)
  if (ts.isCallExpression(inner) || ts.isArrayLiteralExpression(inner)) texts(inner, out)
}

function returns(node: ts.Node | undefined, out: Array<{ node: ts.Node; text: string }>) {
  if (!node) return
  if (ts.isReturnStatement(node)) texts(node.expression, out)
  else if (!ts.isFunctionLike(node)) node.forEachChild(child => returns(child, out))
}

const calledName = (node: ts.CallExpression) =>
  (ts.isIdentifier(node.expression) ? node.expression.text : ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : '')

/** Words of Mango's own in one file, each once, by the first rule that finds it. */
function find(name: string, source: string): Hit[] {
  const file = ts.createSourceFile(name, source, ts.ScriptTarget.Latest, true, name.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)
  const hits = new Map<number, Hit>()
  const add = (rule: Rule, found: Array<{ node: ts.Node; text: string }>, counts: (text: string) => boolean = hasWord) => {
    for (const { node, text } of found) {
      const at = node.getStart(file)
      if (counts(text) && !hits.has(at)) hits.set(at, { rule, line: file.getLineAndCharacterOfPosition(at).line + 1, text: text.replace(/\s+/g, ' ').trim() })
    }
  }
  /** A property, a variable or an attribute by its name. */
  const named = (key: string, value: ts.Node | undefined) => {
    if (SPOKEN.test(key)) add('props', texts(value), isShown)
    else if (MIXED.test(key)) add('props', texts(value), isRead)
  }
  const visit = (node: ts.Node) => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node) || ts.isTypeNode(node)) return
    if (ts.isJsxText(node)) add('text', [{ node, text: node.text }])
    else if (ts.isJsxExpression(node) && !ts.isJsxAttribute(node.parent)) add('text', texts(node), isShown)
    else if (ts.isJsxAttribute(node)) named(node.name.getText(file), node.initializer)
    else if (ts.isPropertyAssignment(node) || ts.isGetAccessor(node) || ts.isMethodDeclaration(node)) {
      const key = ts.isIdentifier(node.name) || ts.isStringLiteral(node.name) ? node.name.text : ''
      named(key, ts.isPropertyAssignment(node) ? node.initializer : node)
      // A table of words (`{ running: 'Running' }`), whatever its keys are called.
      add('words', texts(ts.isPropertyAssignment(node) ? node.initializer : node), isWord)
    }
    // `const title = …`, and what stands in for one that was not given: `({ label = … })`.
    else if ((ts.isVariableDeclaration(node) || ts.isBindingElement(node) || ts.isParameter(node)) && ts.isIdentifier(node.name)) named(node.name.text, node.initializer)
    else if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken) named(node.left.getText(file).split('.').at(-1)!, node.right)
    else if (ts.isCallExpression(node) && SHOWS.test(calledName(node))) for (const a of node.arguments) add('calls', texts(a), isRead)
    else if (ts.isNewExpression(node) && ERRORS.test(node.expression.getText(file))) for (const a of node.arguments ?? []) add('calls', texts(a), isRead)
    else if (ts.isReturnStatement(node)) add('words', texts(node.expression), isWord)
    else if (ts.isArrowFunction(node) && !ts.isBlock(node.body)) add('words', texts(node.body), isWord)
    // What reads like a sentence is one wherever it stands: returned by a helper, in a table, passed on. Only the log is a developer's.
    if (ts.isCallExpression(node) && /^console\./.test(node.expression.getText(file))) return
    if (ts.isStringLiteralLike(node) || ts.isTemplateExpression(node)) add('sentences', texts(node).slice(0, 1), isSentence)
    node.forEachChild(visit)
  }
  visit(file)
  return [...hits.values()]
}

const SAY: Record<Rule, string> = {
  text: 'a text on a screen comes from useT()',
  props: 'labels, titles, hints and names come from useT()',
  calls: 'errors, notes and announcements are said with t()',
  words: 'a word a helper returns or a table holds is a key, read with useT() where it is shown',
  sentences: 'a sentence belongs into src/i18n/messages, wherever it is used',
}

/** File -> the texts it may keep, and why. */
const ALLOWED: Record<string, { why: string; texts: RegExp }> = {
  'app/add-server.tsx': { why: 'a server\'s name as an example', texts: /^forge$/ },
  'chat/ChatDiff.tsx': { why: 'git\'s own line, looked for in a diff', texts: /^GIT binary patch$/ },
  'chat/RunSheet.tsx': { why: 'the adapters\' English, looked for to show Mango\'s words instead', texts: /^Whatever \{\} is configured to use$/ },
  'chat/commands.ts': { why: 'arguments of Claude Code\'s command, as they are typed', texts: /^\[low\|medium\|high\]/ },
  'chat/find.ts': { why: 'the snippet of a pinned message, which ChatFind draws itself', texts: /^\(no words\)$/ },
  'chat/preview.ts': { why: 'a mark ChatRow puts into the language shown', texts: /^You: \{\}$/ },
  'chat/texts.ts': { why: 'what a chat\'s file keeps in English, looked for to be translated', texts: /^(?:(?:Only a top-level chat|Use \/ask codex|The call failed|Nothing to hand off yet).*|Create a (?:pull request|merge request|release)|Team member|Background (?:command|task)|A background task finished\.|Finished|Failed|Stopped)$/ },
  'plugins/mission-control/Tools.tsx': { why: 'the value of a priority as it is saved', texts: /^Normal$/ },
  'plugins/mission-control/settings.ts': { why: 'the value of a grouping as it is saved', texts: /^Status$/ },
  'run/dock/sending.ts': { why: 'the backend\'s English, looked for to know an answer was sent', texts: /^Your answer was sent\./ },
  'run/saidRun.ts': { why: 'what a run\'s record keeps in English, looked for to be translated', texts: /^(?:Mango:|Mango went on by itself\.)$/ },
  'run/menu/entries.ts': { why: 'the name of a hint, whose words are in runMenu.ts', texts: /^shelves$/ },
  'screens/settings/AgentPlaces.ts': { why: 'the sign-in reader\'s English, looked for to be translated', texts: /^Free models only$/ },
  'screens/settings/LookPreview.tsx': { why: 'a line of code in the preview of the code font', texts: /^roundCents\(\)$/ },
  'voice/engine.native.ts': { why: 'a value of the recognizer\'s options', texts: /^dictation$/ },
}

const found = walk(src)
  .map(path => ({ name: relative(src, path).replace(/\\/g, '/'), path }))
  .filter(f => !SKIP.test(f.name))
  .map(f => ({ name: f.name, hits: find(f.name, readFileSync(f.path, 'utf8')) }))

for (const rule of Object.keys(SAY) as Rule[]) {
  test(`${rule}: ${SAY[rule]}`, () => {
    const bad = found.flatMap(f => f.hits
      .filter(h => h.rule === rule && !ALLOWED[f.name]?.texts.test(h.text))
      .map(h => `${f.name}:${h.line}: ${h.text}`))
    expect(bad).toEqual([])
  })
}

test('every exception is still needed', () => {
  const idle = Object.entries(ALLOWED).filter(([name, { texts }]) => !found.find(f => f.name === name)?.hits.some(h => texts.test(h.text)))
  expect(idle.map(([name]) => name)).toEqual([])
})

test('the rules find what they are for', () => {
  const rules = (source: string) => find('x.tsx', source).map(h => h.rule)
  // Text on a screen.
  expect(rules('<Text>Save</Text>')).toEqual(['text'])
  expect(rules('<Text>{busy ? \'Saving\' : tr(\'common.actions.save\')}</Text>')).toEqual(['text'])
  expect(rules('<Text>{name ?? \'nobody\'}</Text>')).toEqual(['text'])
  expect(rules('<Text>{`${n} files`}</Text>')).toEqual(['text'])
  expect(rules('<Text>{`${n} ${n === 1 ? \'file\' : \'files\'}`}</Text>')).toEqual(['text', 'text'])
  expect(rules('<Text>{[a, on && \'pinned\'].filter(Boolean).join(\' · \')}</Text>')).toEqual(['text'])
  expect(rules('<Text>{{ a: \'one\', b: \'two\' }[key]}</Text>')).toEqual(['text', 'text'])
  expect(rules('<Text>{tr(\'m.home.empty\')} · {count} {\'\\n\'}</Text>')).toEqual([])
  expect(rules('<Text>{ids.map(id => <Row key={id} title={tr(id)} />)}</Text>')).toEqual([])
  // What a control says or reads out.
  expect(rules('<Button label="Save" />')).toEqual(['props'])
  expect(rules('<Button label="sign-in" />')).toEqual(['props'])
  expect(rules('<Row title={error || \'failed\'} subtitle={on ? tr(\'m.a.b\') : \'Not yet\'} />')).toEqual(['props', 'props'])
  expect(rules('<View accessibilityLabel={`Remove ${name}`} accessibilityHint="Opens it" />')).toEqual(['props', 'props'])
  expect(rules('<TextField placeholder="feat/my-change" /> ')).toEqual([])
  expect(rules('<Stack.Screen name="settings/index" options={{ title: \'Mango\' }} />')).toEqual([])
  expect(rules('<Stack.Screen name="team" options={{ title: \'Team\' }} />')).toEqual(['props'])
  expect(rules('const Head = ({ label = \'Close\' }) => null')).toEqual(['props'])
  expect(rules('const o = { get label() { return on ? \'running\' : tr(\'a.b\') } }')).toEqual(['props'])
  expect(rules('row.title = \'Untitled\'')).toEqual(['props'])
  expect(rules('const command = { name: \'compact\', description: \'Free up context\' }')).toEqual(['props'])
  // What is said, sent or thrown.
  expect(rules('setError(\'It failed\')')).toEqual(['calls'])
  expect(rules('setPasteNote(ok ? null : `Not a link: ${text}`)')).toEqual(['calls'])
  expect(rules('AccessibilityInfo.announceForAccessibility(\'Linked\')')).toEqual(['calls'])
  expect(rules('notifier.show({ title: \'Mango\', body: \'It works\' })')).toEqual(['props'])
  expect(rules('throw new Error(\'no module here\')')).toEqual(['calls'])
  expect(rules('setError(null); setError(messageOf(e)); console.warn(\'An exit handler failed:\', e)')).toEqual([])
  // Words that reach a screen by way of a helper or a table.
  expect(rules('const titles = { waiting: \'Needs you\', running: \'Running\' }')).toEqual(['sentences', 'words'])
  expect(rules('function nameOf(by) { switch (by) { case \'run\': return \'Independent chats\'; default: return \'Everything\' } }')).toEqual(['sentences', 'words'])
  expect(rules('const line = cut(`You: ${text}`)')).toEqual(['sentences'])
  expect(rules('const empty = snippet || \'(no words)\'')).toEqual(['sentences'])
  expect(rules('if (group === \'Project\' || kind === \'running\') go({ status: \'running\', mode: \'dark\' })')).toEqual([])
  // Names, commands and units are the same in every language.
  expect(rules('<Text>Mission Control</Text>')).toEqual([])
  expect(rules('<Text>{`${size} MB`} git status</Text>')).toEqual([])
  expect(rules('<Text>Mango for iOS</Text>')).toEqual(['text'])
})

test('the agents\' commands Mango describes itself are in the language shown, what a CLI lists is not touched', () => {
  const compact = (live?: Array<{ name: string; description: string }>) => commandsFor('claude', live).find(c => c.name === 'compact')
  try {
    usePrefs.setState({ locale: 'en' })
    expect(compact()).toEqual({ name: 'compact', description: 'Free up context by summarizing the conversation so far', argumentHint: '<optional custom summarization instructions>' })
    usePrefs.setState({ locale: 'ru' })
    expect(compact()!.description).toMatch(/^Освободить контекст/)
    expect(commandsFor('claude').find(c => c.name === 'code-review')!.argumentHint).toBe('[low|medium|high] [<pr#>|<branch>|<path>]')
    expect(compact([{ name: 'compact', description: 'Compact it' }])!.description).toBe('Compact it')
  } finally {
    usePrefs.setState({ locale: 'system' })
  }
})

// What iOS asks for Mango (camera, photos, microphone, speech) stands in `locales/`, which nothing else checks.
const json = (path: string) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'))
const { expo } = json('app.json')
const asks = (locale: string): Record<string, string> => json(expo.locales[locale]).ios

test('iOS asks for permissions in every language Mango speaks', () => {
  expect(Object.keys(expo.locales)).toEqual(['en', 'de', 'ru'])
  for (const locale of ['de', 'ru']) {
    expect(Object.keys(asks(locale))).toEqual(Object.keys(asks('en')))
    expect(Object.entries(asks(locale)).filter(([key, text]) => !text.trim() || text === asks('en')[key])).toEqual([])
  }
})

test('and in English as the plugins in app.json have it', () => {
  const KEYS: Record<string, string> = {
    cameraPermission: 'NSCameraUsageDescription',
    photosPermission: 'NSPhotoLibraryUsageDescription',
    microphonePermission: 'NSMicrophoneUsageDescription',
    speechRecognitionPermission: 'NSSpeechRecognitionUsageDescription',
  }
  const given = (expo.plugins as unknown[]).flatMap(p => (Array.isArray(p) ? Object.entries(p[1] as Record<string, unknown>) : []))
    .filter(([option]) => option.endsWith('Permission'))
  expect(new Set(given.map(([option]) => KEYS[option]))).toEqual(new Set(Object.keys(asks('en'))))
  for (const [option, text] of given) expect(text).toBe(asks('en')[KEYS[option]!])
})

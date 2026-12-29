import { globSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { problemText } from '@/run/problem'
import type { Area } from './messages/area'
import { errors } from './messages/errors'
import { problems } from './messages/problems'
import { problemsForge } from './messages/problemsForge'
import { problemsGit } from './messages/problemsGit'
import { problemsRun } from './messages/problemsRun'
import { keyOfText, sayText } from './ofText'
import { translate, type Key, type Translate } from './translate'

const IN = (locale: 'en' | 'de' | 'ru'): Translate => (key, params, count) => translate(locale, key, params, count)
const [en, de, ru] = [IN('en'), IN('de'), IN('ru')]
const root = fileURLToPath(new URL('../..', import.meta.url))
const read = (file: string) => readFileSync(root + file, 'utf8')

/* ---------- every sentence Mango writes, read from the code ---------- */

/** A value in a sentence, as it is found in the code. */
const OPEN = '\u27e8'
const CLOSE = '\u27e9'
const VALUES = /\u27e8([^\u27e9]*)\u27e9/g

/** One way a text can come out, and which way each question in it was answered: the same question is answered once. */
interface Way { text: string; chose: ReadonlyMap<string, boolean> }

const TS_FILES = globSync([
  'src/remote/**/*.ts', 'src/state/*.ts', 'src/agents/*.ts', 'src/attachments/*.ts', 'src/ssh/*.ts',
  'src/screens/branches/*.{ts,tsx}', 'src/screens/MergeBanner.tsx', 'src/screens/ConflictSheet.tsx', 'src/screens/tools/GitTool.tsx',
], { cwd: root }).filter(file => !/\.test\.ts$|coordinatorCode/.test(file)).sort()
/** The desktop's adapters, which the phone runs: how a turn ended is a notice in the chat. */
const ADAPTERS = ['../app/agents/claude.ts', '../app/agents/codex.ts', '../app/agents/opencode.ts']
/** The Orchestrator's engine and coordinator, and the desktop's part in a run: what they write into a run is read on the phone too. */
const RUN_FILES = [
  ...['orchestration', 'orchestrationEngine', 'orchestrationTracker', 'orchestrationWorkflow', 'orchestratorView', 'runCi', 'runDecisions', 'runTasks', 'runUnattended', 'workerWorktrees']
    .map(name => `../app/utils/${name}.ts`),
  ...['coordinator', 'tracker', 'turn', 'workflow', 'workspace', 'workspaceRunner'].map(name => `../app/coordinator/${name}.ts`),
  '../app/stores/orchestrator.ts',
]
/** The preview's stand-ins: their chats and logs are made up, only what they refuse is said by Mango. */
const isPreview = (file: string) => /mock|simulated|Preview|gitBatch\/preview/.test(file)

const sources = new Map([...TS_FILES, ...ADAPTERS, ...RUN_FILES].map(file =>
  [file, ts.createSourceFile(file, read(file), ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS)]))

/** Constants with a name in capitals, by file and then anywhere. */
const constants = new Map<string, ts.Expression>()
for (const [file, source] of sources) {
  source.forEachChild((node) => {
    if (!ts.isVariableStatement(node)) return
    for (const d of node.declarationList.declarations) {
      if (!ts.isIdentifier(d.name) || !d.initializer || !/^[A-Z][A-Z_]+$/.test(d.name.text)) continue
      constants.set(`${file}:${d.name.text}`, d.initializer)
      if (!constants.has(d.name.text)) constants.set(d.name.text, d.initializer)
    }
  })
}

const isText = (n: ts.Node): boolean => ts.isStringLiteralLike(n) || ts.isTemplateExpression(n)
  || (ts.isParenthesizedExpression(n) && isText(n.expression))
  || (ts.isConditionalExpression(n) && isText(n.whenTrue) && isText(n.whenFalse))
  || (ts.isBinaryExpression(n) && n.operatorToken.kind === ts.SyntaxKind.PlusToken && (isText(n.left) || isText(n.right)))

/** The text a name stands for: a constant, or a `const` of the function around it. */
function named(id: ts.Identifier): ts.Expression | undefined {
  const file = id.getSourceFile().fileName
  const constant = constants.get(`${file}:${id.text}`) ?? constants.get(id.text)
  if (constant) return isText(constant) ? constant : undefined
  for (let at: ts.Node | undefined = id.parent; at; at = at.parent) {
    if (!ts.isBlock(at) && !ts.isSourceFile(at)) continue
    for (const statement of at.statements) {
      if (!ts.isVariableStatement(statement)) continue
      for (const d of statement.declarationList.declarations) {
        if (ts.isIdentifier(d.name) && d.name.text === id.text) return (ts.getCombinedNodeFlags(d) & ts.NodeFlags.Const) && d.initializer && isText(d.initializer) ? d.initializer : undefined
      }
    }
  }
  return undefined
}

function join(a: readonly Way[], b: readonly Way[]): Way[] {
  return a.flatMap(x => b.flatMap((y) => {
    for (const [question, answer] of y.chose) if (x.chose.has(question) && x.chose.get(question) !== answer) return []
    return [{ text: x.text + y.text, chose: new Map([...x.chose, ...y.chose]) }]
  }))
}

/** Every way an expression can come out, its values marked. */
function ways(n: ts.Expression): Way[] {
  const plain = (text: string): Way[] => [{ text, chose: new Map() }]
  if (ts.isParenthesizedExpression(n) || ts.isAsExpression(n) || ts.isNonNullExpression(n)) return ways(n.expression)
  if (ts.isStringLiteralLike(n)) return plain(n.text)
  if (ts.isIdentifier(n)) {
    const size = constants.get(`${n.getSourceFile().fileName}:${n.text}`) ?? constants.get(n.text)
    if (size && ts.isNumericLiteral(size)) return plain(String(Number(size.text)))
  }
  if (ts.isTemplateExpression(n)) {
    return n.templateSpans.reduce((all, span) => join(join(all, ways(span.expression)), plain(span.literal.text)), plain(n.head.text))
  }
  if (ts.isBinaryExpression(n)) {
    if (n.operatorToken.kind === ts.SyntaxKind.PlusToken) return join(ways(n.left), ways(n.right))
    if (n.operatorToken.kind === ts.SyntaxKind.BarBarToken || n.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) return [...ways(n.left), ...ways(n.right)]
  }
  if (ts.isConditionalExpression(n)) {
    const question = n.condition.getText()
    return [[n.whenTrue, true] as const, [n.whenFalse, false] as const].flatMap(([branch, answer]) =>
      join([{ text: '', chose: new Map([[question, answer]]) }], ways(branch)))
  }
  // `minutes(ms)` of `orchestrationEngine.ts`: "30 minutes".
  if (ts.isCallExpression(n) && n.expression.getText() === 'minutes') return ['minute', 'minutes'].flatMap(word => plain(`${OPEN}minutes${CLOSE} ${word}`))
  // `count(3, 'commit', 'commits')` of `remote/git.ts`.
  if (ts.isCallExpression(n) && n.expression.getText() === 'count' && n.arguments.length === 3) {
    return n.arguments.slice(1).flatMap(word => join(plain(`${OPEN}${n.arguments[0]!.getText()}${CLOSE} `), ways(word)))
  }
  if (ts.isIdentifier(n)) {
    const text = named(n)
    if (text) return ways(text)
  }
  return plain(OPEN + n.getText().replace(/\s+/g, ' ').replace(/[\u27e8\u27e9]/g, '') + CLOSE)
}

/** Two words or more, begun as a sentence or with a value. */
const readsAsSentence = (text: string) =>
  /^[A-Z"\u27e8(]/.test(text) && /[A-Za-z]{2,}[^A-Za-z]* [^A-Za-z]*[A-Za-z]{2,}/.test(text.replace(VALUES, ' x ').replace(/^ x  x $/, ''))

/** Where a text is looked for or compared, not said; and what goes to the log. */
function isSaid(n: ts.Node): boolean {
  const p = n.parent
  if (ts.isParenthesizedExpression(p)) return isSaid(p)
  if (ts.isBinaryExpression(p) && /^[!=]==$/.test(p.operatorToken.getText())) return false
  if (ts.isLiteralTypeNode(p) || ts.isImportDeclaration(p) || ts.isCaseClause(p) || ts.isPropertyAssignment(p) && p.name === n) return false
  return !(ts.isCallExpression(p) && /(?:^console\.\w+|\.(?:includes|startsWith|endsWith|indexOf|has|split|test|slice))$/.test(p.expression.getText()))
}

interface Sentence { text: string; at: string }
const found: Sentence[] = []
function collect(file: string, take: (text: string, at: string) => void, only: (n: ts.Node) => boolean = () => true) {
  const source = sources.get(file)!
  const visit = (node: ts.Node, refusal: boolean) => {
    const thrown = refusal || (ts.isNewExpression(node) && /Error$/.test(node.expression.getText()))
    if (ts.isImportDeclaration(node) || ts.isRegularExpressionLiteral(node)) return
    if (isText(node) || (ts.isIdentifier(node) && thrown && named(node))) {
      if (!isSaid(node) || !only(node)) return
      if (!isPreview(file) || thrown || /^(?:FAILURE|NO_SSH)$/.test((node.parent as ts.VariableDeclaration).name?.getText() ?? '')) {
        for (const { text } of ways(node as ts.Expression)) take(text, `${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`)
      }
      // What a value is made of ("… failed: ${why ?? 'No reason given.'}") was taken with it.
      return
    }
    node.forEachChild(child => visit(child, thrown))
  }
  visit(source, false)
}

/** An error, what one falls back to, or a whole sentence with its full stop: nothing else that begins small is for the person. */
function toldSmall(n: ts.Node): boolean {
  if (ts.isBinaryExpression(n.parent) && /^(?:\|\||\?\?)$/.test(n.parent.operatorToken.getText()) && n.parent.right === n) return true
  for (let at = n.parent, from: ts.Node = n; at; from = at, at = at.parent) {
    if (ts.isNewExpression(at)) return /Error$/.test(at.expression.getText())
    if (ts.isCallExpression(at) && from !== at.expression) return false
    if (ts.isReturnStatement(at)) return /\.[`']$/.test(n.getText())
    if (ts.isStatement(at) || ts.isFunctionLike(at)) return false
  }
  return false
}
const isScript = (text: string) => text.split('\n').length > 6 || /; exit \d|\$HOME/.test(text)
/** Begun small: said inside another sentence, or by a program of Mango's after its own name. */
const small: Sentence[] = []
for (const file of TS_FILES) {
  collect(file, (text, at) => {
    if (/^[a-z]/.test(text) && !isScript(text) && readsAsSentence(text[0]!.toUpperCase() + text.slice(1))) small.push({ text, at })
  }, n => !isPreview(file) && toldSmall(n))
  collect(file, (text, at) => {
    if (isScript(text)) {
      // What the scripts run in the environment say themselves: `echo '…' >&2`, `echo "Mango: …"`, `sys.exit('…')`, `check(…, '…')`.
      for (const [, echoed, exited, checked, signed] of text.matchAll(/echo '([^'\n]+)' >&2|sys\.exit\('([^'\n]+)'\)|check\([^\n]*, '([^'\n]+)'\)|echo "(Mango: [^"\n]+)"/g)) {
        found.push({ text: (echoed ?? exited ?? checked ?? signed)!.replace(/\$\d/g, `${OPEN}folder${CLOSE}`), at })
      }
    } else for (const part of text.split('\n\n')) if (readsAsSentence(part.trim())) found.push({ text: part.trim(), at })
  })
}

/** Whether an adapter ends a turn or a question with this text: `finish('error', …)`, `reject(…)`, what `describeError` returns, the `note` of a plan's limits. */
function endsTurn(n: ts.Node): boolean {
  for (let at = n.parent, from: ts.Node = n; at; from = at, at = at.parent) {
    if (ts.isNewExpression(at)) return at.expression.getText() === 'Error'
    if (ts.isCallExpression(at)) return from !== at.expression && /(?:^|\.)(?:finish|end|fail|reject|describeError|friendlyError)$/.test(at.expression.getText())
    if (ts.isVariableDeclaration(at)) return /^(?:SIGN_IN_HINT|USAGE_SIGN_IN)$/.test(at.name.getText())
    if (ts.isPropertyAssignment(at)) {
      if (at.name.getText() === 'error' && /turn-end/.test(at.parent.getText()) || at.name.getText() === 'note') return true
      if (at.name.getText() !== 'message') return false
    }
    if (ts.isReturnStatement(at)) {
      let around: ts.Node = at
      while (around.parent && !ts.isFunctionLike(around)) around = around.parent
      return ts.isFunctionDeclaration(around) && /^(?:describeError|friendlyError)$/.test(around.name!.text)
    }
    if (ts.isStatement(at)) return false
  }
  return false
}
for (const file of ADAPTERS) collect(file, (text, at) => { if (readsAsSentence(text)) found.push({ text, at }) }, endsTurn)

/** Who an engine's file tells: a refusal, a pause, a hold, a task given back, a decision made. */
const TELLS = /(?:^|\.)(?:requireThat|trouble|askPublication|failTask|leadTakes|waive|endUnconfirmed|giveUpDelivery|pauseRun|refused|decide|addMessage|reasons\.set|holds\.push)$/
const TOLD_AS = /^(?:detail|question|error|why|reason|report|note|exception|waived|dropped)$/
const TELLERS = /^(?:ciProblem|completionHold|closureHolds|blocked|backgroundStopped(?:Note|Notice)|askPublication|reconcileCreation)$/
const TOLD = /^(?:REWRITE_LIMIT|SILENT_ERROR|SUPERSEDED_TASK|FRESH_PHASE|FRESH_AFTER|why|detail|question)$/
/** Whether a run, or a chat of its team, keeps this text for the person: everything else in these files is a prompt, a log or an issue's text. */
function toldInRun(n: ts.Node): boolean {
  for (let at = n.parent, from: ts.Node = n; at; from = at, at = at.parent) {
    if (ts.isNewExpression(at)) return /(?:Error|WorkflowInterrupted)$/.test(at.expression.getText())
    if (ts.isCallExpression(at)) {
      if (from === at.expression) continue
      if (TELLS.test(at.expression.getText())) return true
      // What a list is joined or cut by goes on around it.
      if (!ts.isPropertyAccessExpression(at.expression)) return false
    }
    if (ts.isPropertyAssignment(at)) return TOLD_AS.test(at.name.getText())
    if (ts.isBinaryExpression(at) && at.operatorToken.kind === ts.SyntaxKind.EqualsToken) return /\.(?:report|problem|waived|dropped)$/.test(at.left.getText())
    if (ts.isVariableDeclaration(at)) return TOLD.test(at.name.getText())
    if (ts.isReturnStatement(at) || ts.isArrowFunction(at)) {
      let around: ts.Node = at
      while (around.parent && !(ts.isFunctionLike(around) && (ts.isFunctionDeclaration(around) || ts.isVariableDeclaration(around.parent)))) around = around.parent
      const name = ts.isFunctionDeclaration(around) ? around.name?.text : around.parent && ts.isVariableDeclaration(around.parent) ? around.parent.name.getText() : ''
      return TELLERS.test(name ?? '') || TOLD.test(name ?? '')
    }
    if (ts.isStatement(at)) return false
  }
  return false
}
const run: Sentence[] = []
for (const file of RUN_FILES) {
  collect(file, (text, at) => {
    // Lines of their own: a lead and what it is about, holds one under the other.
    for (const line of text.split('\n')) {
      // What was joined to it before, and what `trouble` puts after it.
      const said = line.replace(/^\u27e8[^\u27e9]*\u27e9(?=[A-Z])/, '').replace(/^(Could not \w+ issue #\u27e8[^\u27e9]*\u27e9)$/, `$1: ${OPEN}error${CLOSE}`).trim()
      // One word alone is a decision's action or a reason's key.
      if (/[A-Za-z]{2}/.test(said.replace(VALUES, '')) && !/^\w+$/.test(said)) run.push({ text: said, at })
    }
  }, toldInRun)
}

/** What the SSH module throws, in Swift and Kotlin: string literals of `SshFailure(…)`, their values marked. */
function nativeSentences(file: string): Sentence[] {
  const code = read(file)
  // "Opening a session timed out …": what it was is given where the time ran out.
  const waited = [...code.matchAll(/[tT]imedOut\("([^"]+)"\)/g)].map(m => m[1]!)
  const out = waited.map(what => ({ text: `${what} timed out. Check your connection and that ${OPEN}address${CLOSE} is up.`, at: file }))
  for (const call of code.matchAll(/SshFailure\(\s*(?=")/g)) {
    let at = call.index + call[0].length
    let text = ''
    for (;;) {
      at++
      while (code[at] !== '"') {
        const value = /^(?:\\\(|\$\{)/.exec(code.slice(at, at + 2))
        if (value) {
          // Up to the bracket that closes it.
          const [open, close] = value[0] === '${' ? ['{', '}'] : ['(', ')']
          let depth = 0
          text += OPEN
          at += value[0].length - 1
          do {
            if (code[at] === open) depth++
            if (code[at] === close) depth--
            at++
          } while (depth)
          text += `value${CLOSE}`
        } else if (/^\$\w/.test(code.slice(at, at + 2))) {
          const name = /^\$\w+/.exec(code.slice(at))![0]
          text += `${OPEN}${name}${CLOSE}`
          at += name.length
        } else text += code[at++]
      }
      const more = /^"\s*\+\s*(?=")/.exec(code.slice(at))
      if (!more) break
      at += more[0].length
    }
    if (!(text.startsWith(OPEN) && /\u27e9 timed out\. Check your connection/.test(text))) out.push({ text, at: `${file}:${code.slice(0, call.index).split('\n').length}` })
  }
  return out
}
const native = globSync(['modules/mango-ssh/ios/*.swift', 'modules/mango-ssh/android/src/main/java/**/*.kt'], { cwd: root }).flatMap(nativeSentences)

/** What the code puts where it says `what`, by the sentence around it. */
const WHAT: Array<[RegExp, string[]]> = [
  [/what\u27e9 (?:was interrupted|failed)/, ['git status', 'git push', 'The command', 'The upload']],
  [/what\u27e9 stopped: conflicts/, ['Merge', 'Rebase', 'Cherry-pick', 'Revert']],
  [/^GitHub has no /, ['repository acme/app', 'workflow run 12', 'workflow runs']],
  [/^GitLab has no /, ['project acme/app', 'pipeline 12', 'pipelines']],
  [/^(?:Codex|OpenCode) /, ['list its models', 'report its usage', 'list its skills', 'read its effort levels', 'list its commands']],
]
const withWhat = (text: string) => (text.includes('\u27e8what\u27e9')
  ? (WHAT.find(([around]) => around.test(text))?.[1] ?? ['x']).map(what => text.replaceAll('\u27e8what\u27e9', what))
  : [text])

/** `text` with its values filled in, in the ways a value can look: a name, one, several. */
function* filled(text: string): Generator<string> {
  const names = [...new Set([...text.matchAll(VALUES)].map(m => m[1]!))].slice(0, 5)
  for (let i = 0; i < 3 ** names.length; i++) {
    const of = new Map(names.map((name, at) => [name, [`x${at}y`, '2', '1'][Math.floor(i / 3 ** at) % 3]!]))
    yield text.replace(VALUES, (_, name: string) => of.get(name) ?? 'z')
  }
}

/** Whether every line of it that has words is Mango's in the other languages too, and comes back in English as it was. */
const isKnown = (text: string) => withWhat(text).every((one) => {
  for (const sample of filled(one)) {
    if (sayText(sample, en) !== sample) continue
    const foreign: string[] = []
    // A command to type and a product's name are the same in every language.
    const say = (t: Translate) => sayText(sample, t, (left) => { if (/[a-z]{2} [a-z]{2}/i.test(left) && !/^(?: {2}git |Claude Code$)/.test(left)) foreign.push(left); return left })
    if (say(de) !== sample && say(ru) !== sample && !foreign.length) return true
  }
  return false
})

/** What needs no message here, and why. */
const ALLOWED: Array<[RegExp, string]> = [
  [/^(?:GitHub CLI|GitLab CLI|OpenCode Go|Weekly · Opus)$/, 'a product, or a limit as its CLI names it'],
  [/^(?:New chat|Create a (?:pull|merge) request)$/, 'a chat\'s title: `chatTitle`'],
  [/^(?:The agent stopped unexpectedly\.|New conversation\. |Continues “|Continued in a new chat: |Could not make a worktree for this chat: )/, 'a notice of the desktop\'s: `noticeText`, see chat/texts.test.ts'],
  [/^Your answer was sent\. Refresh to check/, 'compared where it is caught (run/useTeam.ts), never shown'],
  [/^Empty model list$/, 'marks the list as failed, never shown'],
  [/^not saved$/, 'the relay tries the save again, never shown (agents/run.ts)'],
  [/Diff truncated at 400 KB$/, 'a mark in a diff that ChatDiff reads'],
  [/^(?:This worktree|The folder \u27e8folder\.slice)/, 'the beginning of a sentence: tried whole below'],
  [/^(?:Check GitHub for "|Only if no issue was created)/, 'two of a question that is tried whole below'],
  [/^(?:Choose a run and enter a question\.|Ask Mango supports pictures|Unsupported screenshot$)/, 'the desktop\'s own dialogs, never kept in a run'],
  [/^GitHub: \u27e8v\.errors/, 'a name before what GitHub said'],
  [/^No such file or directory: /, 'the preview\'s stand-in for what Python says'],
]

/* ---------- the tests ---------- */

describe('what Mango says', () => {
  const missing = new Map([...found, ...small, ...run, ...native].filter(s => !isKnown(s.text)).map(s => [s.text, s.at]))

  it('is read from the code, the scripts and the SSH modules', () => {
    // A way to write an error that the collector does not know would find nothing, and pass.
    expect(found.length).toBeGreaterThan(400)
    expect(native.length).toBeGreaterThan(40)
    expect(run.length).toBeGreaterThan(280)
    expect(small.length).toBeGreaterThan(5)
    const texts = [...found, ...small, ...run, ...native].map(s => s.text)
    for (const text of [
      'Write a commit message first', // thrown
      'Unsupported file', // a check of a Python script
      'File changed on disk.', // sys.exit of one
      'The remote has commits you don\'t have yet. Pull, then push again.', // a sentence a function returns
      'Codex is not signed in. Open Settings > Agents and sign in.', // the desktop's adapter
      'Codex reported no limits for this plan.', // the note it puts under a plan's limits
      'no reason given', // what stands in for a reason
      'Worker changes overlap. Inspect both diffs and resolve the conflict.', // the coordinator's workspace
      'Phase sign-off required', // a hold
      'No goal check could confirm that the goal is met.', // why a run ended without its goal confirmed
      'The lead takes the failed task over.', // a decision Mango made
      'The required validation failed or has no evidence. Check the lead’s report before resuming.', // the detail of a pause
    ]) expect(texts, text).toContain(text)
    expect(texts.some(text => text.startsWith('Mango: '))).toBe(true)
  })

  it('has a message in every language', () => {
    const left = [...missing].filter(([text]) => !ALLOWED.some(([re]) => re.test(text)))
    expect(left.map(([text, at]) => `${at}: ${text}`)).toEqual([])
  })

  it('has no exception that is not needed', () => {
    for (const [re, why] of ALLOWED) expect([...missing.keys()].some(text => re.test(text)), `${re}: ${why}`).toBe(true)
  })

  it('is kept as it was thrown by every store, and put in words where it is shown', () => {
    // A text in the person's language would stay in it when they choose another.
    for (const file of TS_FILES.filter(f => f.startsWith('src/state/'))) expect(read(file), file).not.toMatch(/from '@\/i18n\/ofText'|messageOf[^\n]* from '@\/screens\/names'/)
  })

  it('has words of its own in every message', () => {
    for (const area of [problems, problemsForge, problemsGit, problemsRun, errors] as Area[]) {
      for (const [name, row] of Object.entries(area)) {
        for (const form of row.flatMap(text => text.split(' | '))) expect(form.replace(/\{[^}]*\}/g, ''), name).toMatch(/\p{L}{2}/u)
      }
    }
  })
})

describe('a text put together', () => {
  const each = (text: string) => [en, de, ru].map(t => sayText(text, t))

  it('is said whole when its beginning is a value', () => {
    for (const text of [
      'This worktree has uncommitted changes; commit or discard them first',
      'The folder /home/agent/shop does not exist in this environment.',
    ]) {
      const said = each(text)
      expect(said[0]).toBe(text)
      expect(new Set(said).size, text).toBe(3)
    }
  })

  it('asks a question whole that is put together from sentences', () => {
    const text = 'Check GitHub for "Refunds: phase 2". Enter the issue number to reconnect it. Only if no issue was created, type retry to create it.'
    const said = each(text)
    expect(said[0]).toBe(text)
    for (const other of said.slice(1)) {
      expect(other).toContain('Refunds: phase 2')
      expect(other).toContain('retry')
      expect(other).not.toMatch(/Check|Enter|Only/)
    }
  })

  it('leaves what git said after Mango\'s lead', () => {
    const git = 'fatal: unable to access \'https://example.com/a.git/\': Could not resolve host'
    for (const said of each(`git failed: ${git}`)) expect(said.endsWith(git)).toBe(true)
    expect(sayText(`git failed: ${git}`, de)).toBe(`git ist fehlgeschlagen: ${git}`)
  })

  it('says a text of Mango\'s inside another one', () => {
    const said = sayText('Could not save the environment: This share link is from a newer Mango. Update Mango to join it.', de)
    expect(said).toBe(de('m.problems.envNotSaved', { error: de('m.problems.linkNewer') }))
    expect(said).not.toMatch(/share link|Could not/)
  })

  it('tells the error from what it stands in, whichever two they are', () => {
    const values: Record<string, string | number> = { n: 3, port: 22, host: 'build.example.net', address: 'build.example.net port 22' }
    const filled = (row: readonly string[], t: Translate, key: Key, error?: string) =>
      t(key, { ...Object.fromEntries(Array.from(row[0]!.matchAll(/\{(\w+)\}/g), ([, name]) => [name!, values[name!] ?? `the-${name}`])), ...(error === undefined ? {} : { error }) })
    const rows = Object.entries({ problems, problemsForge, problemsGit, problemsRun, errors }).flatMap(([area, list]) =>
      Object.entries(list as Record<string, readonly string[]>).map(([name, row]) => ({ key: `m.${area}.${name}` as Key, row })))
    const inner = rows.filter(r => ['sshRefused', 'sshNoRoute', 'sshNoSession', 'unreachable', 'linkNewer', 'nameTaken'].some(name => r.key.endsWith(`.${name}`)))
    const outer = rows.filter(r => /\{error\}$/.test(r.row[0]!))
    expect(inner).toHaveLength(6)
    expect(outer.length).toBeGreaterThan(20)
    const wrong = outer.flatMap(o => inner.flatMap(i => [de, ru].flatMap((t) => {
      const said = sayText(filled(o.row, en, o.key, filled(i.row, en, i.key)), t)
      return said === filled(o.row, t, o.key, filled(i.row, t, i.key)) ? [] : [`${o.key} with ${i.key}: ${said}`]
    })))
    expect(wrong).toEqual([])
  })

  it('says sentences after one another, each with its own values', () => {
    const text = 'Your access to Lab ended on 5 Oct 2026. Ask whoever shared it (forge/dev) for a new link.'
    expect(each(text)[0]).toBe(text)
    expect(sayText(text, de)).toBe(`${de('m.problems.accessEndedOn', { name: 'Lab', date: '5 Oct 2026' })} ${de('m.problems.askNewLink', { from: 'forge/dev' })}`)
  })

  it('counts, with the plurals of Russian', () => {
    const pushed = (n: number, t: Translate) => sayText(`Pushed ${n} commit${n === 1 ? '' : 's'} to origin/main.`, t)
    expect([1, 3].map(n => pushed(n, de))).toEqual(['1 Commit nach origin/main gepusht.', '3 Commits nach origin/main gepusht.'])
    expect(new Set([1, 3, 5].map(n => pushed(n, ru).replace(/\d/, ''))).size).toBe(3)
    expect(pushed(21, ru).replace('21', '1')).toBe(pushed(1, ru))
  })

  it('says what stands in a list', () => {
    expect(sayText('Fetched: 2 branches updated, 1 branch new.', de)).toBe('Abgerufen: 2 Branches aktualisiert, 1 Branch neu.')
    expect(each('Console budgets: $3.20 of $10.00, $0.00 of $25.00.')).toEqual([
      'Console budgets: $3.20 of $10.00, $0.00 of $25.00.',
      'Budgets der Console: $3.20 von $10.00, $0.00 von $25.00.',
      'Бюджеты Console: $3.20 из $10.00, $0.00 из $25.00.',
    ])
  })

  it('keeps the lines a list of files has', () => {
    const said = sayText('Merge stopped: conflicts in 2 files.\n  src/a.ts\n  src/b c.ts\nResolve them in the Changes view, or abort from the bar at its top.', de).split('\n')
    expect(said.slice(1, 3)).toEqual(['  src/a.ts', '  src/b c.ts'])
    expect(said[0]).toMatch(/^Merge /)
    expect(said[0]).not.toMatch(/stopped/)
    expect(said[3]).not.toMatch(/Resolve/)
  })

  it('is found again in another language, and stays as it is in its own', () => {
    for (const text of ['Pushed 3 commits to origin/main.', 'Could not save the environment: Write a commit message first', 'Fetched: 2 branches updated, 1 branch new.']) {
      const said = sayText(text, de)
      expect(sayText(said, de)).toBe(said)
      expect(sayText(said, en)).toBe(text)
    }
  })

  it('puts values in untouched', () => {
    const name = '$& {name} $1'
    expect(sayText(`A branch named "${name}" already exists`, de)).toBe(de('m.problemsGit.nameTaken', { name }))
    expect(sayText(`A branch named "${name}" already exists`, de)).toContain(name)
  })

  it('has no secrets left in it', () => {
    const said = problemText('git failed: fatal: unable to access \'https://me:ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/a/b\'', de)
    expect(said).toMatch(/^git ist fehlgeschlagen: /)
    expect(said).not.toContain('ghp_')
  })
})

describe('what others said', () => {
  it('stays as it came', () => {
    for (const text of [
      '', ' ', 'main', 'fatal: not a git repository (or any of the parent directories): .git',
      'error: failed to push some refs to \'github.com:acme/shop.git\'\nhint: Updates were rejected because the remote contains work that you do not have locally.',
      'error: Your local changes to the following files would be overwritten by merge:\n\tsrc/a.ts\nPlease commit your changes or stash them before you merge.\nAborting',
      'CONFLICT (content): Merge conflict in src/cart.ts\nAutomatic merge failed; fix conflicts and then commit the result.',
      'Already up to date.', 'Everything up-to-date', 'Switched to branch \'main\'', 'nothing to commit, working tree clean',
      'gh: Not Found (HTTP 404)', 'GraphQL: Could not resolve to a Repository with the name \'acme/shop\'. (repository)',
      'glab: 403 Forbidden', 'ssh: connect to host 203.0.113.10 port 22: Connection refused', 'agent@203.0.113.10: Permission denied (publickey).',
      'Error: Instance is not running', 'bash: line 1: codex: command not found', 'sudo: a password is required',
      'remote: Repository not found.\nfatal: repository \'https://github.com/acme/shop.git/\' not found',
      'Traceback (most recent call last):\n  File "<string>", line 12\nPermissionError: [Errno 13] Permission denied: \'/etc/x\'',
      'API Error: 529 Overloaded. Try again later. See status page. Request id 12.',
    ]) for (const t of [en, de, ru]) expect(sayText(text, t)).toBe(text)
  })

  it('is quick to tell, also when it is long', () => {
    const long = 'It went on. And then it failed again. '.repeat(400)
    const start = performance.now()
    expect(sayText(long, de)).toBe(long)
    expect(performance.now() - start).toBeLessThan(3000)
  })

  it('finds a whole message only word for word', () => {
    expect(keyOfText('That is not a commit.')).toBe('m.problemsGit.notCommit')
    expect(keyOfText('That is not a commit. Really')).toBeUndefined()
  })
})

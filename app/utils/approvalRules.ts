import type { ApprovalAsk, PermissionMode } from '~/agents/types'

/**
 * "Always allow" rules for approvals: what decides an agent's request without asking the user.
 * Plain TypeScript, runnable in plain Node (the tests, the phone): no Vue, Pinia or Tauri.
 *
 * A rule allows or denies one kind of request matching a pattern: a command prefix, a path glob
 * relative to the project, a web domain, an MCP server's tool. Rules are global (Settings > Chats) or
 * a project's own (Settings > Projects). A deny always wins over an allow; among allows a project's
 * rule is named before a global one.
 *
 * Allowing is strict, on purpose:
 * - A command is split into the commands it runs (`&&`, `||`, `;`, `|`, `&`, new lines, and what runs
 *   inside `$(…)` and backticks); every one of them must match an allow rule. Anything the splitter
 *   cannot read for certain (subshells, here-documents, `VAR=x cmd`, comments, unclosed quotes,
 *   arithmetic, process substitution) is asked about. A redirect into a file is a write: it has to pass
 *   the path checks and match a path rule.
 * - A path outside the run's folder, inside `.git`, an `.env*` file, a key or certificate file, an SSH or
 *   GPG folder, or an agent's own settings (which could grant it more) is never allowed by a rule.
 * - Plans, wider sandbox permissions, reads outside the project and anything else (MCP forms, questions)
 *   are never decided by a rule.
 */

export type RuleAction = 'allow' | 'deny'
export type RuleKind = 'command' | 'edit' | 'create' | 'fetch' | 'search' | 'mcp'
export type RuleScope = 'project' | 'global'

export const RULE_KINDS: readonly RuleKind[] = ['command', 'edit', 'create', 'fetch', 'search', 'mcp']

export interface ApprovalRule {
  id: string
  action: RuleAction
  kind: RuleKind
  /** command: a command prefix (whole words); edit/create: a glob relative to the project; fetch: a domain; search and mcp: ''. */
  pattern: string
  /** mcp: the server's name and the tool's ('*': every tool of the server). */
  server?: string
  tool?: string
}

/** The rule that decided an approval, as the chat keeps it: still readable once the rule is gone. */
export interface RuleRef {
  id: string
  scope: RuleScope
  action: RuleAction
  kind: RuleKind
  /** What it matches, as `ruleText` says it. */
  text: string
}

export interface RuleDecision { action: RuleAction; rules: RuleRef[] }

export interface RuleSets { project: ApprovalRule[]; global: ApprovalRule[] }

/** A rule as "Always allow" proposes it: the user may change the pattern before saving. */
export interface RuleDraft { kind: RuleKind; pattern: string; server?: string; tool?: string }

/** The modes in which rules decide: the others never ask (Full auto) or must not act (Plan). */
export const rulesApply = (mode: PermissionMode) => mode === 'ask' || mode === 'edits'

/** How many rules a list keeps. */
export const MAX_RULES = 300
const MAX_COMMAND = 10_000
const MAX_DEPTH = 6

/* ------------------------------------------------------------------ */
/* Shell commands                                                      */
/* ------------------------------------------------------------------ */

export interface ShellWord {
  /** The word after quotes are removed. */
  text: string
  /** Its source text. */
  raw: string
  /** Its value is only known when it runs: an expansion, a substitution, a glob or brace. */
  dynamic: boolean
}

export interface ShellRedirect {
  /** '>' (also >>, >|, &>), or '<'. */
  dir: '>' | '<'
  /** A file descriptor copy or close (`2>&1`, `>&2`, `<&-`): touches no file. */
  dup: boolean
  target: ShellWord | null
}

/** One command the shell runs: its words, and where its input and output go. */
export interface SimpleCommand { words: ShellWord[]; redirects: ShellRedirect[] }

const RESERVED = new Set(['if', 'then', 'else', 'elif', 'fi', 'for', 'while', 'until', 'do', 'done', 'case', 'esac', 'function', 'select', 'time', 'coproc', '!', '[[', ']]', '{', '}'])
const BLANK = new Set([' ', '\t'])

/**
 * The end of a `$(…)` that starts at `from` (just after the opening parenthesis): the index of its closing
 * parenthesis, or -1. Quotes and nested substitutions are skipped.
 */
function closeParen(src: string, from: number): number {
  let depth = 1
  for (let i = from; i < src.length; i++) {
    const c = src[i]
    if (c === '\\') { i++; continue }
    if (c === '\'') {
      const end = src.indexOf('\'', i + 1)
      if (end < 0) return -1
      i = end
      continue
    }
    if (c === '"') {
      let j = i + 1
      for (; j < src.length && src[j] !== '"'; j++) if (src[j] === '\\') j++
      if (j >= src.length) return -1
      i = j
      continue
    }
    if (c === '`') {
      let j = i + 1
      for (; j < src.length && src[j] !== '`'; j++) if (src[j] === '\\') j++
      if (j >= src.length) return -1
      i = j
      continue
    }
    if (c === '(') depth++
    else if (c === ')' && --depth === 0) return i
  }
  return -1
}

/**
 * Split a POSIX shell command line into the simple commands it runs, those inside command substitutions
 * included. Null when it cannot be read for certain: then nothing may be allowed by a rule.
 */
export function parseShell(src: string, depth = 0): SimpleCommand[] | null {
  if (depth > MAX_DEPTH || src.length > MAX_COMMAND || /[\0\r]/.test(src)) return null
  const out: SimpleCommand[] = []
  const inner: SimpleCommand[] = []
  let cmd: SimpleCommand = { words: [], redirects: [] }
  let word: ShellWord | null = null
  let pending: ShellRedirect | null = null
  /** After `&&`, `||` or `|`: a command must follow. */
  let needCommand = false

  const start = () => (word ??= { text: '', raw: '', dynamic: false })
  const endWord = (): boolean => {
    if (!word) return true
    const w = word
    word = null
    if (pending) {
      pending.target = w
      cmd.redirects.push(pending)
      pending = null
      return true
    }
    if (!cmd.words.length) {
      // `VAR=x cmd`, a lone assignment, a keyword, a command named by an expansion: not for rules.
      if (/^[A-Za-z_]\w*\+?=/.test(w.raw) || RESERVED.has(w.raw) || w.dynamic) return false
    }
    if (w.raw === '{' || w.raw === '}') return false
    cmd.words.push(w)
    return true
  }
  const endCommand = (binary: boolean): boolean => {
    if (!endWord() || pending) return false
    const empty = !cmd.words.length && !cmd.redirects.length
    if (empty && (binary || needCommand)) return false
    if (!empty) out.push(cmd)
    cmd = { words: [], redirects: [] }
    needCommand = binary
    return true
  }
  /** `$…` at `i` (the dollar sign); the index after it, or -1 when it can't be read. */
  const dollar = (i: number): number => {
    const w = start()
    const next = src[i + 1]
    if (next === '[') return -1
    if (next === '(') {
      if (src[i + 2] === '(') return -1
      const close = closeParen(src, i + 2)
      if (close < 0) return -1
      const sub = parseShell(src.slice(i + 2, close), depth + 1)
      if (!sub) return -1
      inner.push(...sub)
      w.raw += src.slice(i, close + 1)
      w.text += src.slice(i, close + 1)
      w.dynamic = true
      return close + 1
    }
    if (next === '{') {
      const m = /^\{[A-Za-z_]\w*\}/.exec(src.slice(i + 1))
      if (!m) return -1
      w.raw += `$${m[0]}`
      w.text += `$${m[0]}`
      w.dynamic = true
      return i + 1 + m[0].length
    }
    if (next === '\'' || next === '"') return -1
    const m = /^(?:[A-Za-z_]\w*|[0-9?$!#@*-])/.exec(src.slice(i + 1))
    if (m) {
      w.raw += `$${m[0]}`
      w.text += `$${m[0]}`
      w.dynamic = true
      return i + 1 + m[0].length
    }
    w.raw += '$'
    w.text += '$'
    return i + 1
  }
  /** A backtick substitution at `i`; the index after it, or -1. */
  const backtick = (i: number): number => {
    const end = src.indexOf('`', i + 1)
    if (end < 0) return -1
    const body = src.slice(i + 1, end)
    // Escapes inside backticks change meaning by nesting level: not worth reading.
    if (body.includes('\\')) return -1
    const sub = parseShell(body, depth + 1)
    if (!sub) return -1
    inner.push(...sub)
    const w = start()
    w.raw += src.slice(i, end + 1)
    w.text += src.slice(i, end + 1)
    w.dynamic = true
    return end + 1
  }

  let i = 0
  while (i < src.length) {
    const c = src[i]!
    if (c === '\\') {
      if (src[i + 1] === '\n') { i += 2; continue }
      if (i + 1 >= src.length) return null
      const w = start()
      w.raw += src.slice(i, i + 2)
      w.text += src[i + 1]
      i += 2
      continue
    }
    if (c === '\'') {
      const end = src.indexOf('\'', i + 1)
      if (end < 0) return null
      const w = start()
      w.raw += src.slice(i, end + 1)
      w.text += src.slice(i + 1, end)
      i = end + 1
      continue
    }
    if (c === '"') {
      const w = start()
      w.raw += '"'
      let j = i + 1
      for (;;) {
        if (j >= src.length) return null
        const d = src[j]!
        if (d === '"') break
        if (d === '\\') {
          const e = src[j + 1]
          if (e === undefined) return null
          if (e === '\n') { j += 2; continue }
          if ('$`"\\'.includes(e)) { w.text += e; w.raw += `\\${e}`; j += 2; continue }
          w.text += '\\'
          w.raw += '\\'
          j++
          continue
        }
        if (d === '$') {
          const at = dollar(j)
          if (at < 0) return null
          j = at
          continue
        }
        if (d === '`') {
          const at = backtick(j)
          if (at < 0) return null
          j = at
          continue
        }
        w.text += d
        w.raw += d
        j++
      }
      w.raw += '"'
      i = j + 1
      continue
    }
    if (c === '$') {
      const at = dollar(i)
      if (at < 0) return null
      i = at
      continue
    }
    if (c === '`') {
      const at = backtick(i)
      if (at < 0) return null
      i = at
      continue
    }
    if (BLANK.has(c)) {
      if (!endWord()) return null
      i++
      continue
    }
    if (c === '\n') {
      if (!endCommand(false)) return null
      i++
      continue
    }
    if (c === ';') {
      if (src[i + 1] === ';' || src[i + 1] === '&') return null
      if (!endCommand(false)) return null
      i++
      continue
    }
    if (c === '|') {
      if (!endCommand(true)) return null
      i += src[i + 1] === '|' || src[i + 1] === '&' ? 2 : 1
      continue
    }
    if (c === '&') {
      if (src[i + 1] === '&') {
        if (!endCommand(true)) return null
        i += 2
        continue
      }
      if (src[i + 1] === '>') {
        // &> and &>>: output and errors into a file.
        if (!endWord() || pending) return null
        pending = { dir: '>', dup: false, target: null }
        i += src[i + 2] === '>' ? 3 : 2
        continue
      }
      if (!endCommand(false)) return null
      i++
      continue
    }
    if (c === '<' || c === '>') {
      // A number right before it is the descriptor (`2>`), not a word.
      // (The word is set by the helpers above, which the compiler does not follow.)
      const before = word as ShellWord | null
      if (before && /^\d+$/.test(before.raw)) word = null
      else if (!endWord()) return null
      if ((pending as ShellRedirect | null)) return null
      const next = src[i + 1]
      if (c === '<' && (next === '<' || next === '>' || next === '(')) return null
      if (c === '>' && next === '(') return null
      let j = i + 1
      if (c === '>' && (next === '>' || next === '|')) j++
      if (src[j] === '&') {
        const m = /^(?:\d+|-)(?=$|[ \t\n;|&<>])/.exec(src.slice(j + 1))
        if (m) {
          cmd.redirects.push({ dir: c, dup: true, target: null })
          i = j + 1 + m[0].length
          continue
        }
        if (c === '<' || /[\d-]/.test(src[j + 1] ?? '')) return null
        // `>&file`: output and errors into a file.
        j++
      }
      pending = { dir: c, dup: false, target: null }
      i = j
      continue
    }
    if (c === '(' || c === ')') return null
    if (c === '#' && !word) return null
    const w = start()
    w.raw += c
    w.text += c
    if ('*?[{}'.includes(c) || (c === '~' && w.raw === '~')) w.dynamic = true
    i++
  }
  if (!endCommand(false) || needCommand) return null
  return [...out, ...inner]
}

/** A rule's command prefix as words; null when it is not one plain command. */
export function prefixWords(pattern: string): string[] | null {
  if (/[\r\n]/.test(pattern) || /[;&]$/.test(pattern.trim())) return null
  const parsed = parseShell(pattern.trim())
  if (!parsed || parsed.length !== 1) return null
  const [only] = parsed
  if (!only!.words.length || only!.redirects.length || only!.words.some(w => w.dynamic)) return null
  return only!.words.map(w => w.text)
}

const startsWith = (cmd: SimpleCommand, prefix: string[]) =>
  cmd.words.length >= prefix.length && prefix.every((p, i) => !cmd.words[i]!.dynamic && cmd.words[i]!.text === p)

/** Quote a word for a command line, when it needs it. */
export const shellQuote = (w: string) => (/^[\w@%+=:,./-]+$/.test(w) ? w : `'${w.replace(/'/g, `'\\''`)}'`)

/* ------------------------------------------------------------------ */
/* Paths                                                               */
/* ------------------------------------------------------------------ */

const isWindowsPath = (p: string) => /^[A-Za-z]:[\\/]/.test(p) || p.startsWith('\\\\')

/**
 * `path` relative to `root`, with forward slashes, when it lies inside it (`..` and `.` resolved; the
 * root itself does not count). Null when it is outside, or cannot be told without running a shell
 * (`~`, `$VAR`). Purely lexical: links are followed by the caller (`fs_inside`).
 */
export function insideRoot(path: string, root: string, base = root): string | null {
  if (!path || !root || /^~|\$|\0/.test(path)) return null
  const win = isWindowsPath(root)
  // Drive-relative paths, device paths, alternate streams and trailing dots/spaces
  // have special resolution rules on Windows.
  if (win && ((/^[\\/]/.test(path) && !isWindowsPath(path)) || /:/.test(path.replace(/^[a-z]:[\\/]/i, ''))
    || path.split(/[\\/]/).some(s => s !== '.' && s !== '..' && /[. ]$/.test(s)))) return null
  // On POSIX a backslash is part of a name, and a name with one is odd enough to ask about.
  if (!win && (path.includes('\\') || root.includes('\\'))) return null
  const norm = (p: string) => (win ? p.replace(/\\/g, '/') : p)
  const absolute = win ? isWindowsPath(path) : path.startsWith('/')
  const full = absolute ? norm(path) : `${norm(base).replace(/\/+$/, '')}/${norm(path)}`
  const resolve = (p: string): string[] | null => {
    const parts: string[] = []
    for (const seg of p.split('/')) {
      if (!seg || seg === '.') continue
      if (seg === '..') {
        if (!parts.length) return null
        parts.pop()
      }
      else parts.push(seg)
    }
    return parts
  }
  const segs = resolve(full)
  const rootSegs = resolve(norm(root))
  if (!segs || !rootSegs || segs.length <= rootSegs.length) return null
  const same = (a: string, b: string) => (win ? a.toLowerCase() === b.toLowerCase() : a === b)
  if (!rootSegs.every((s, i) => same(s, segs[i]!))) return null
  return segs.slice(rootSegs.length).join('/')
}

const KEY_EXTENSIONS = ['pem', 'key', 'p12', 'pfx', 'crt', 'cer', 'der', 'p8', 'jks', 'keystore', 'ppk', 'gpg']
const PROTECTED_DIRS = new Set(['.git', '.ssh', '.gnupg', '.claude', '.codex', '.opencode'])
const PROTECTED_FILES = new Set(['.mcp.json', 'opencode.json', 'opencode.jsonc'])

/**
 * Why a path inside the project may never be allowed by a rule, or null: git's own files, env files,
 * keys and certificates, SSH and GPG folders, and the agents' own settings (where a rule could grant
 * the agent more: hooks, permissions, MCP servers).
 */
export function protectedPath(rel: string): 'git' | 'env' | 'key' | 'agent' | null {
  const segs = rel.toLowerCase().split('/')
  const name = segs[segs.length - 1] ?? ''
  if (segs.includes('.git')) return 'git'
  if (segs.some(s => s.startsWith('.env') || s.endsWith('.env'))) return 'env'
  if (segs.includes('.ssh') || segs.includes('.gnupg')) return 'key'
  const ext = name.includes('.') ? name.slice(name.lastIndexOf('.') + 1) : ''
  if (KEY_EXTENSIONS.includes(ext) || /^id_(rsa|dsa|ecdsa|ed25519)(_sk)?(\.pub)?$/.test(name)) return 'key'
  if (segs.some(s => PROTECTED_DIRS.has(s)) || PROTECTED_FILES.has(name)) return 'agent'
  return null
}

/** A glob relative to the project as a regular expression: `**` any folders, `*` and `?` within a name. */
export function globRegex(pattern: string, ignoreCase = false): RegExp {
  let p = pattern.trim().replace(/\\/g, '/').replace(/^\.\//, '')
  if (p.endsWith('/')) p += '**'
  const segs = p.split('/').filter(Boolean)
  let re = ''
  segs.forEach((seg, i) => {
    const last = i === segs.length - 1
    if (seg === '**') {
      re += last ? '.*' : '(?:[^/]+/)*'
      return
    }
    re += seg.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*').replace(/\?/g, '[^/]')
    if (!last) re += '/'
  })
  return new RegExp(`^${re}$`, ignoreCase ? 'i' : '')
}

/* ------------------------------------------------------------------ */
/* Hosts and MCP tools                                                 */
/* ------------------------------------------------------------------ */

const HOST = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/

/** A host name as rules compare it (lower case, no trailing dot), or null when it isn't one. */
export function cleanHost(host: string): string | null {
  const h = host.trim().toLowerCase().replace(/\.$/, '')
  return h.length <= 253 && HOST.test(h) ? h : null
}

/** The host of an http(s) URL, or null. */
export function urlHost(url: string): string | null {
  try {
    const u = new URL(url)
    return u.protocol === 'http:' || u.protocol === 'https:' ? cleanHost(u.hostname) : null
  } catch {
    return null
  }
}

function hostMatches(host: string, pattern: string): boolean {
  const p = pattern.trim().toLowerCase().replace(/\.$/, '')
  if (p.startsWith('*.')) return host.endsWith(p.slice(1)) && host.length > p.length - 1
  return host === p
}

const MCP_NAME = /^[\w.-]{1,64}$/

/* ------------------------------------------------------------------ */
/* Rules                                                               */
/* ------------------------------------------------------------------ */

/** What is wrong with a rule's pattern, or null: the key of a message (`approvalRules.problem.*`). */
export function ruleProblem(r: Pick<ApprovalRule, 'kind' | 'pattern' | 'server' | 'tool'>): 'command' | 'path' | 'domain' | 'mcp' | null {
  switch (r.kind) {
    case 'command':
      return prefixWords(r.pattern) ? null : 'command'
    case 'edit':
    case 'create': {
      const p = r.pattern.trim().replace(/\\/g, '/')
      if (!p || p.startsWith('/') || /^[A-Za-z]:/.test(p) || p.startsWith('~') || p.includes('$')) return 'path'
      return p.split('/').some(s => s === '..') ? 'path' : null
    }
    case 'fetch': {
      const p = r.pattern.trim().toLowerCase()
      return cleanHost(p.startsWith('*.') ? p.slice(2) : p) ? null : 'domain'
    }
    case 'search':
      return null
    case 'mcp':
      return MCP_NAME.test(r.server ?? '') && (r.tool === '*' || MCP_NAME.test(r.tool ?? '')) ? null : 'mcp'
  }
}

/** A rule as one line of text: the command prefix, the glob, the domain, `server · tool`. */
export function ruleText(r: Pick<ApprovalRule, 'kind' | 'pattern' | 'server' | 'tool'>): string {
  if (r.kind === 'mcp') return `${r.server ?? ''} · ${r.tool === '*' ? '*' : r.tool ?? ''}`
  return r.pattern.trim()
}

/** Rules as storage had them, kept only when every field is sound (data from older builds, other windows). */
export function cleanRules(raw: unknown): ApprovalRule[] {
  if (!Array.isArray(raw)) return []
  const seen = new Set<string>()
  const out: ApprovalRule[] = []
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue
    const { id, action, kind, pattern, server, tool } = r as Record<string, unknown>
    if (typeof id !== 'string' || !id || seen.has(id)) continue
    if (action !== 'allow' && action !== 'deny') continue
    if (!RULE_KINDS.includes(kind as RuleKind)) continue
    const rule: ApprovalRule = {
      id, action, kind: kind as RuleKind,
      pattern: kind === 'search' || kind === 'mcp' ? '' : typeof pattern === 'string' ? pattern.trim() : '',
      ...(kind === 'mcp' ? { server: typeof server === 'string' ? server : '', tool: typeof tool === 'string' ? tool : '' } : {}),
    }
    if (ruleProblem(rule)) continue
    seen.add(id)
    out.push(rule)
    if (out.length >= MAX_RULES) break
  }
  return out
}

/** The same rule (kind, action and what it matches): adding it again changes nothing. */
export const sameRule = (a: ApprovalRule | RuleDraft & { action: RuleAction }, b: ApprovalRule | RuleDraft & { action: RuleAction }) =>
  a.action === b.action && a.kind === b.kind && ruleText(a) === ruleText(b)

/* ------------------------------------------------------------------ */
/* Deciding                                                            */
/* ------------------------------------------------------------------ */

interface Scoped { rule: ApprovalRule; scope: RuleScope }

const refOf = ({ rule, scope }: Scoped): RuleRef => ({ id: rule.id, scope, action: rule.action, kind: rule.kind, text: ruleText(rule) })

/** Project rules first, so a project's rule is the one named when both match. */
const ordered = (sets: RuleSets, action: RuleAction): Scoped[] => [
  ...sets.project.filter(r => r.action === action).map(rule => ({ rule, scope: 'project' as const })),
  ...sets.global.filter(r => r.action === action).map(rule => ({ rule, scope: 'global' as const })),
]

const commandMatch = (cmd: SimpleCommand, rules: Scoped[]) => rules.find(s => s.rule.kind === 'command' && startsWith(cmd, prefixWords(s.rule.pattern) ?? ['\0']))

/**
 * For a command that could not be split, the pieces a deny rule is still checked against: deny is the
 * safe direction, so a rough split will do.
 */
const roughPieces = (command: string): string[][] =>
  command.split(/&&|\|\||[;|&\n`()]|\$\(/).map(s => s.trim().split(/\s+/).map(w => w.replace(/^['"]|['"]$/g, ''))).filter(w => w[0])

const pathMatch = (rel: string, kinds: RuleKind[], rules: Scoped[], ignoreCase: boolean) =>
  rules.find(s => kinds.includes(s.rule.kind) && globRegex(s.rule.pattern, ignoreCase).test(rel))

const mcpMatch = (server: string, tool: string, rules: Scoped[]) =>
  rules.find(s => s.rule.kind === 'mcp' && s.rule.server === server && (s.rule.tool === '*' || s.rule.tool === tool))

const dedupe = (list: Scoped[]): RuleRef[] => {
  const seen = new Set<string>()
  return list.filter(s => !seen.has(s.rule.id) && seen.add(s.rule.id)).map(refOf)
}

/** Commands that change the folder later commands of the line run in. */
const MOVES = new Set(['cd', 'pushd', 'popd', 'command', 'builtin', 'eval', 'source', '.'])

/**
 * Whether the rules decide `ask` for a run in `root` (its folder: the project, or the chat's worktree),
 * and which rules did. Null: no rule decides, ask the user. Only in Ask first and Accept edits.
 */
export function decideApproval(ask: ApprovalAsk | undefined, sets: RuleSets, root: string, mode: PermissionMode): RuleDecision | null {
  if (!ask || !rulesApply(mode) || !root) return null
  const deny = ordered(sets, 'deny')
  const allow = ordered(sets, 'allow')
  const ignoreCase = isWindowsPath(root)
  const denied = (hits: Array<Scoped | undefined>): RuleDecision | null => {
    const found = hits.filter((h): h is Scoped => !!h)
    return found.length ? { action: 'deny', rules: dedupe(found) } : null
  }
  const allowed = (hits: Array<Scoped | undefined>): RuleDecision | null =>
    hits.length && hits.every(h => !!h) ? { action: 'allow', rules: dedupe(hits as Scoped[]) } : null

  switch (ask.kind) {
    case 'command': {
      const parsed = parseShell(ask.command)
      if (!parsed) {
        const pieces = roughPieces(ask.command)
        return denied(pieces.map(words => deny.find(s => s.rule.kind === 'command' && (prefixWords(s.rule.pattern) ?? ['\0']).every((p, i) => words[i] === p))))
      }
      const no = denied(parsed.map(c => commandMatch(c, deny)))
      if (no) return no
      if (!parsed.length || isWindowsPath(root)) return null
      // Commands run where the CLI says; outside the run's folder, no rule speaks for them.
      if (ask.cwd && !commandFolder(ask.cwd, root)) return null
      const base = ask.cwd || root
      const moves = parsed.some(c => MOVES.has(c.words[0]?.text ?? ''))
      const hits: Array<Scoped | undefined> = []
      let redirect = 0
      for (const c of parsed) {
        hits.push(commandMatch(c, allow))
        for (const r of c.redirects) {
          if (r.dup) continue
          const t = r.target
          if (!t || t.dynamic) return null
          if (t.text === '/dev/null') continue
          // Input from a file is a read; a file written after `cd` is somewhere else than it says.
          if (r.dir === '<' || moves) return null
          const rel = insideRoot(t.text, root, base)
          if (!rel) return null
          const blocked = denied([pathMatch(rel, ['edit', 'create'], deny, ignoreCase)])
          if (blocked) return blocked
          if (protectedPath(rel)) return null
          const create = ask.redirectCreates?.[redirect++]
          hits.push(pathMatch(rel, [create ? 'create' : 'edit'], allow, ignoreCase))
        }
      }
      return allowed(hits)
    }
    case 'write': {
      if (!ask.files.length) return null
      const rels = ask.files.map(f => ({ ...f, rel: insideRoot(f.path, root) }))
      // A deny on a path covers editing and creating alike.
      const no = denied(rels.map(f => (f.rel ? pathMatch(f.rel, ['edit', 'create'], deny, ignoreCase) : undefined)))
      if (no) return no
      if (rels.some(f => !f.rel || protectedPath(f.rel))) return null
      return allowed(rels.map(f => pathMatch(f.rel!, [f.create ? 'create' : 'edit'], allow, ignoreCase)))
    }
    case 'fetch': {
      const host = ask.url === undefined ? cleanHost(ask.host) : urlHost(ask.url)
      if (!host) return null
      const match = (rules: Scoped[]) => rules.find(s => s.rule.kind === 'fetch' && hostMatches(host, s.rule.pattern))
      return denied([match(deny)]) ?? allowed([match(allow)])
    }
    case 'search': {
      const match = (rules: Scoped[]) => rules.find(s => s.rule.kind === 'search')
      return denied([match(deny)]) ?? allowed([match(allow)])
    }
    case 'mcp':
      if (!MCP_NAME.test(ask.server) || !MCP_NAME.test(ask.tool)) return null
      return denied([mcpMatch(ask.server, ask.tool, deny)]) ?? allowed([mcpMatch(ask.server, ask.tool, allow)])
    default:
      return null
  }
}

// The parser handles POSIX commands only. An explicit cwd has to be absolute:
// otherwise we cannot tell which folder a redirect will use.
function commandFolder(cwd: string, root: string): boolean {
  if (!cwd.startsWith('/') || cwd.includes('\\') || cwd.split('/').includes('..')) return false
  return cwd.replace(/\/+$/, '') === root.replace(/\/+$/, '') || insideRoot(cwd, root) !== null
}

/**
 * The files an allow decision lets the agent write, absolute, for the caller to check where links lead
 * (`fs_inside`): an edit's files, a command's redirect targets.
 */
export function writtenPaths(ask: ApprovalAsk, root: string): string[] {
  const abs = (p: string, base: string) => (isWindowsPath(p) || p.startsWith('/') ? p : `${base.replace(/[\\/]+$/, '')}/${p}`)
  if (ask.kind === 'write') return ask.files.map(f => abs(f.path, root))
  if (ask.kind !== 'command') return []
  const parsed = parseShell(ask.command) ?? []
  return parsed.flatMap(c => c.redirects)
    .filter(r => !r.dup && r.dir === '>' && r.target && r.target.text !== '/dev/null')
    .map(r => abs(r.target!.text, ask.cwd || root))
}

/* ------------------------------------------------------------------ */
/* What "Always allow" proposes                                        */
/* ------------------------------------------------------------------ */

/** Commands that run another command: the whole line is proposed, not a prefix that would allow anything. */
const WRAPPERS = new Set(['sudo', 'doas', 'su', 'env', 'xargs', 'sh', 'bash', 'zsh', 'dash', 'fish', 'eval', 'exec', 'nohup', 'timeout', 'nice', 'ionice', 'watch', 'command', 'builtin', 'source', '.', 'ssh', 'parallel', 'find'])
/** Interpreters: with an option first (`node -e …`), the whole line. */
const INTERPRETERS = new Set(['node', 'python', 'python3', 'ruby', 'perl', 'php', 'deno', 'bun', 'lua', 'pwsh', 'powershell'])
/** Subcommands that name what they run next: `npm run build`, not `npm run`. */
const RUNNERS = new Set(['run', 'run-script', 'exec', 'x', 'dlx', 'tool'])

/** The prefix "Always allow" proposes for one command. */
export function suggestPrefix(cmd: SimpleCommand): string {
  const words = cmd.words.map(w => w.text)
  const [w0, w1, w2] = words
  if (!w0) return ''
  const program = w0.slice(w0.lastIndexOf('/') + 1)
  const plain = (i: number) => !!words[i] && !words[i]!.startsWith('-') && !cmd.words[i]!.dynamic
  let take: string[]
  if (WRAPPERS.has(program)) take = words
  else if (plain(1)) take = RUNNERS.has(w1!) && plain(2) ? [w0, w1!, w2!] : [w0, w1!]
  else take = INTERPRETERS.has(program) && w1 ? words : [w0]
  // Never truncate an interpreter or wrapper at a dynamic argument into a blanket allow.
  if (take === words && cmd.words.some(w => w.dynamic)) return ''
  return take.map(shellQuote).join(' ')
}

export interface Proposal {
  /** One rule per thing the request does that no allow rule covers yet. */
  drafts: RuleDraft[]
  /**
   * Why no rule may allow this request, when none may: it can't be split, it writes outside the
   * folder or to a protected file, or it is a kind rules never decide.
   */
  blocked?: 'unclear' | 'outside' | 'protected' | 'kind'
}

/** What "Always allow" proposes for a pending request, given the rules there are. */
export function proposeRules(ask: ApprovalAsk | undefined, sets: RuleSets, root: string): Proposal {
  if (!ask) return { drafts: [], blocked: 'kind' }
  const allow = ordered(sets, 'allow')
  const ignoreCase = isWindowsPath(root)
  const drafts: RuleDraft[] = []
  const add = (d: RuleDraft) => { if (!drafts.some(x => x.kind === d.kind && ruleText(x) === ruleText(d))) drafts.push(d) }
  const folderGlob = (rel: string) => (rel.includes('/') ? `${rel.slice(0, rel.lastIndexOf('/'))}/**` : rel)
  switch (ask.kind) {
    case 'command': {
      const parsed = parseShell(ask.command)
      if (!parsed?.length || isWindowsPath(root)) return { drafts, blocked: 'unclear' }
      let redirect = 0
      if (ask.cwd && !commandFolder(ask.cwd, root)) return { drafts, blocked: 'outside' }
      const moves = parsed.some(c => MOVES.has(c.words[0]?.text ?? ''))
      for (const c of parsed) {
        if (!c.words.length) return { drafts: [], blocked: 'unclear' }
        if (!commandMatch(c, allow)) {
          const pattern = suggestPrefix(c)
          if (!pattern || /[\r\n]/.test(pattern)) return { drafts: [], blocked: 'unclear' }
          add({ kind: 'command', pattern })
        }
        for (const r of c.redirects) {
          if (r.dup || r.target?.text === '/dev/null') continue
          if (!r.target || r.target.dynamic || r.dir === '<' || moves) return { drafts: [], blocked: 'unclear' }
          const rel = insideRoot(r.target.text, root, ask.cwd || root)
          if (!rel) return { drafts: [], blocked: 'outside' }
          if (protectedPath(rel)) return { drafts: [], blocked: 'protected' }
          const kind = ask.redirectCreates?.[redirect++] ? 'create' : 'edit'
          if (!pathMatch(rel, [kind], allow, ignoreCase)) add({ kind, pattern: folderGlob(rel) })
        }
      }
      return { drafts }
    }
    case 'write': {
      for (const f of ask.files) {
        const rel = insideRoot(f.path, root)
        if (!rel) return { drafts: [], blocked: 'outside' }
        if (protectedPath(rel)) return { drafts: [], blocked: 'protected' }
        const kind = f.create ? 'create' : 'edit'
        if (!pathMatch(rel, [kind], allow, ignoreCase)) add({ kind, pattern: folderGlob(rel) })
      }
      return { drafts }
    }
    case 'fetch': {
      const host = ask.url === undefined ? cleanHost(ask.host) : urlHost(ask.url)
      return host ? { drafts: [{ kind: 'fetch', pattern: host }] } : { drafts, blocked: 'unclear' }
    }
    case 'search':
      return { drafts: [{ kind: 'search', pattern: '' }] }
    case 'mcp':
      return MCP_NAME.test(ask.server) && MCP_NAME.test(ask.tool)
        ? { drafts: [{ kind: 'mcp', pattern: '', server: ask.server, tool: ask.tool }] }
        : { drafts, blocked: 'unclear' }
    default:
      return { drafts, blocked: 'kind' }
  }
}

/** Check a batch before saving anything. The user can change a suggested pattern, and
 * the rules may have changed in another window while the question was open. */
export function draftProblem(ask: ApprovalAsk | undefined, drafts: RuleDraft[], sets: RuleSets, scope: RuleScope, root: string): 'limit' | 'mismatch' | null {
  const list = [...sets[scope]]
  for (const draft of drafts) {
    const rule: ApprovalRule = { ...draft, action: 'allow', id: `draft-${list.length}` }
    if (ruleProblem(rule)) return 'mismatch'
    if (!list.some(r => sameRule(r, rule))) list.push(rule)
  }
  if (list.length > MAX_RULES) return 'limit'
  return decideApproval(ask, { ...sets, [scope]: list }, root, 'ask')?.action === 'allow' ? null : 'mismatch'
}

/** A loaded `ask` from a saved chat, kept only when it has the shape of one (data from older builds, other devices). */
export function cleanAsk(raw: unknown): ApprovalAsk | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const a = raw as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' ? v : null)
  switch (a.kind) {
    case 'command': {
      const command = str(a.command)
      if (command === null) return undefined
      const cwd = str(a.cwd)
      return { kind: 'command', command, ...(cwd ? { cwd } : {}) }
    }
    case 'write': {
      if (!Array.isArray(a.files)) return undefined
      const files = a.files.flatMap((f: any) => (typeof f?.path === 'string' ? [{ path: f.path as string, create: f.create === true }] : []))
      return { kind: 'write', files }
    }
    case 'read':
      return Array.isArray(a.paths) ? { kind: 'read', paths: a.paths.filter((p): p is string => typeof p === 'string') } : undefined
    case 'fetch': {
      const host = str(a.host)
      const url = str(a.url)
      return host === null ? undefined : { kind: 'fetch', host, ...(url ? { url } : {}) }
    }
    case 'search': {
      const query = str(a.query)
      return query === null ? undefined : { kind: 'search', query }
    }
    case 'mcp': {
      const server = str(a.server)
      const tool = str(a.tool)
      return server === null || tool === null ? undefined : { kind: 'mcp', server, tool }
    }
    case 'plan': case 'permissions': case 'other':
      return { kind: a.kind }
    default:
      return undefined
  }
}

/** A loaded rule reference from a saved chat, or undefined. */
export function cleanRuleRefs(raw: unknown): RuleRef[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const refs = raw.flatMap((r: any): RuleRef[] => (
    r && typeof r.id === 'string' && (r.scope === 'project' || r.scope === 'global') && (r.action === 'allow' || r.action === 'deny')
    && RULE_KINDS.includes(r.kind) && typeof r.text === 'string'
      ? [{ id: r.id, scope: r.scope, action: r.action, kind: r.kind, text: r.text }]
      : []))
  return refs.length ? refs : undefined
}

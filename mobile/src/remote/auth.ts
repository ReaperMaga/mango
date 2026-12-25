import type { AgentId } from '~/types/chat'
import { shortVersion } from '~/utils/agentCli'

/**
 * Whether the agent CLIs in an environment are signed in: the desktop's `auth.rs` (`claude auth
 * status`, `codex login status`), run inside the instance and read here. Only what the CLIs print
 * is used; no credential file is opened, so no token reaches the phone.
 */
export interface AgentAuth {
  agent: AgentId
  installed: boolean
  /** What its CLI says its version is, the number alone. */
  version: string | null
  loggedIn: boolean
  /** The account email, when the CLI says one. */
  account: string | null
  /** "max", "pro", … when the CLI says one. */
  plan: string | null
  /** The organization, when it says more than the email. */
  organization: string | null
  /** How it signs in: "claude.ai", "ChatGPT", "API key". */
  method: string | null
  /** The CLI's first line, for when nothing else parses. */
  detail: string | null
  /** OpenCode only: an OpenCode Go entry is connected, so its subscription's models work. */
  opencodeGo?: boolean
}

const AGENTS_WITH_STATUS: AgentId[] = ['claude', 'codex', 'opencode']

/**
 * Runs in the instance (`sh -c`): for each CLI that is installed, its status command between
 * markers, its version first. `timeout` stops a CLI that waits on something; the exit code follows its output.
 */
export const AUTH_SCRIPT = [
  'if command -v timeout >/dev/null 2>&1; then T="timeout 10"; V="timeout 3"; else T=""; V=""; fi',
  'if command -v claude >/dev/null 2>&1; then echo "@@claude"; echo "@@version $($V claude --version 2>/dev/null </dev/null | head -n 1)"; $T claude auth status 2>/dev/null </dev/null; echo "@@exit $?"; fi',
  'if command -v codex >/dev/null 2>&1; then echo "@@codex"; echo "@@version $($V codex --version 2>/dev/null </dev/null | head -n 1)"; $T codex login status 2>&1 </dev/null; echo "@@exit $?"; fi',
  // OpenCode 2.x reads its sign-ins as JSON and alone (no background service); 1.x prints text. Same switch as the login.
  'if command -v opencode >/dev/null 2>&1; then echo "@@opencode"; v=$($T opencode --version 2>/dev/null </dev/null | head -n 1); echo "@@version $v"; case "$v" in 0.*|1.*) $T opencode auth list 2>&1 </dev/null ;; *) $T opencode auth list --standalone --format json 2>/dev/null </dev/null ;; esac; echo "@@exit $?"; fi',
  'exit 0',
].join('\n')

const firstLine = (s: string): string | null => s.split('\n').map(l => l.trim()).find(Boolean) ?? null

const blank = (agent: AgentId): AgentAuth => ({
  agent, installed: false, version: null, loggedIn: false, account: null, plan: null, organization: null, method: null, detail: null,
})

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() ? v.trim() : null)

/** `claude auth status` prints JSON (`loggedIn`, `email`, `subscriptionType`, …); older builds print a sentence. */
export function parseClaude(stdout: string, into: AgentAuth): void {
  let json: unknown = null
  try { json = JSON.parse(stdout) } catch { /* a sentence */ }
  if (json && typeof json === 'object') {
    const v = json as Record<string, unknown>
    into.loggedIn = v.loggedIn === true
    into.account = text(v.email)
    into.plan = text(v.subscriptionType)
    into.method = text(v.authMethod)
    const org = text(v.orgName)
    // A personal account is named "<email>'s Organization": that adds nothing.
    into.organization = org && !(into.account && org.startsWith(into.account)) ? org : null
    return
  }
  const lower = stdout.toLowerCase()
  into.loggedIn = lower.includes('logged in') && !lower.includes('not logged in')
  into.detail = firstLine(stdout)
}

/** `codex login status` prints "Logged in using ChatGPT" or "Not logged in", and exits non-zero when signed out. */
export function parseCodex(ok: boolean, output: string, into: AgentAuth): void {
  const line = firstLine(output) ?? ''
  const lower = line.toLowerCase()
  into.loggedIn = ok && lower.includes('logged in') && !lower.includes('not logged in')
  if (into.loggedIn) into.method = line.split('using ')[1]?.trim().replace(/\.$/, '') || null
  into.detail = line || null
}

// eslint-disable-next-line no-control-regex
const ANSI = /\u001B\[[0-9;?]*[ -/]*[@-~]/g

/** Provider names from OpenCode 1.x's `auth list`: lines like `●  Anthropic oauth`; the last word is the kind or variable. */
export function opencodeProvidersV1(stdout: string): string[] {
  const names: string[] = []
  for (const line of stdout.replace(ANSI, '').split('\n')) {
    const rest = line.trim()
    if (!rest.startsWith('\u25cf')) continue
    const words = rest.slice(1).split(/\s+/).filter(Boolean)
    const name = (words.length > 1 ? words.slice(0, -1) : words).join(' ')
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

/** Provider names from OpenCode 2.x's `auth list --format json`: `[{id, name, connections}]`; null when it is not that. */
export function opencodeProvidersV2(stdout: string): string[] | null {
  let json: unknown
  try { json = JSON.parse(stdout) } catch { return null }
  if (!Array.isArray(json)) return null
  const names: string[] = []
  for (const item of json) {
    const v = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>
    const id = text(v.id) ?? ''
    const name = id === 'opencode-go' ? 'OpenCode Go' : text(v.name) ?? id
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

/** The OpenCode Go entry: "OpenCode Go" in the text list, `opencode-go` as an id. */
export const isOpencodeGo = (name: string): boolean => name.replace(/[^\p{L}\p{N}]/gu, '').toLowerCase() === 'opencodego'

/**
 * OpenCode works without any sign-in (it ships free models), so an installed one is usable:
 * `loggedIn` only says it can run. The providers it is connected to go in `account`. `output` is
 * what `auth list` printed (JSON from 2.x, text from 1.x); when it cannot be read, nothing is claimed.
 */
export function parseOpencode(ok: boolean, output: string, into: AgentAuth): void {
  into.loggedIn = true
  into.method = 'opencode'
  const providers = !ok ? null : output.trim().startsWith('[') ? opencodeProvidersV2(output.trim()) : opencodeProvidersV1(output)
  if (!providers) return
  into.opencodeGo = providers.some(isOpencodeGo)
  into.account = providers.length ? providers.join(', ') : 'Free models only'
  into.detail = into.account
}

/** The script's output as one entry per installed CLI (an agent that did not answer is not installed). */
export function parseAuthOutput(stdout: string): AgentAuth[] {
  const found = new Map<AgentId, AgentAuth>()
  let current: AgentAuth | null = null
  let body: string[] = []
  for (const line of stdout.split('\n')) {
    const mark = /^@@(\w+)(?: (\d+))?\s*$/.exec(line)
    if (mark && (AGENTS_WITH_STATUS as string[]).includes(mark[1]!) && mark[2] === undefined) {
      current = { ...blank(mark[1] as AgentId), installed: true }
      found.set(current.agent, current)
      body = []
    } else if (mark && mark[1] === 'exit' && current) {
      const output = body.join('\n')
      if (current.agent === 'claude') parseClaude(output, current)
      else if (current.agent === 'opencode') parseOpencode(mark[2] === '0', output, current)
      else parseCodex(mark[2] === '0', output, current)
      if (!current.loggedIn && !current.detail) current.detail = firstLine(output)
      current = null
    } else if (current && !body.length && line.startsWith('@@version ')) {
      current.version = shortVersion(line.slice(10).trim() || null)
    } else if (current) {
      body.push(line)
    }
  }
  // Every agent is always listed: one that is not installed says so.
  return AGENTS_WITH_STATUS.map(a => found.get(a) ?? blank(a))
}

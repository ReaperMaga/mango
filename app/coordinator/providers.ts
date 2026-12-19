/**
 * A provider persona's environment in the coordinator: Claude Code with the provider's endpoint, models and key, as
 * `agent_spawn` sets it on the desktop (`src-tauri/src/agent_proc.rs`, `providers.rs`'s `run_env`): the inherited
 * Anthropic settings removed first (`CLEARED`), then the provider's variables, then the key under the variable the
 * preset names, last; and the same variables minus the key as `--settings`, which ranks above any settings file's `env`.
 * The coordinator always runs in Full auto, where the desktop does not scrub the key from tools either.
 *
 * The values come from the handoff line the backend writes on stdin (never from a file or argv). The key is never
 * logged, written or put on a command line; it lives in this process's memory and the child's environment only.
 */

/** One provider in the handoff: its name, its variables (no key), the key and the variable it goes in. */
export interface HandoffProvider {
  name: string
  env: Record<string, string>
  key: string
  /** Where the key goes (`ANTHROPIC_AUTH_TOKEN` or `ANTHROPIC_API_KEY`); missing: `ANTHROPIC_AUTH_TOKEN`. */
  keyVar?: string
  /** Inherited variables to remove first; missing: `CLEARED` below. */
  remove?: string[]
  /** `--settings` for Claude Code, as the backend built it (`env` as settings, no key); missing: built from `env`. */
  settings?: string
}

export interface Handoff { v: 1; providers: Record<string, HandoffProvider> }

/** `providers.rs`'s `CLEARED`, for a handoff that does not list them. */
export const CLEARED = [
  'ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL', 'ANTHROPIC_MODEL', 'ANTHROPIC_SMALL_FAST_MODEL',
  'ANTHROPIC_DEFAULT_FABLE_MODEL', 'ANTHROPIC_DEFAULT_OPUS_MODEL', 'ANTHROPIC_DEFAULT_SONNET_MODEL', 'ANTHROPIC_DEFAULT_HAIKU_MODEL',
  'ANTHROPIC_CUSTOM_HEADERS', 'ANTHROPIC_BETAS', 'CLAUDE_CODE_SUBAGENT_MODEL', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_USE_FOUNDRY', 'CLAUDE_CODE_EFFORT_LEVEL', 'CLAUDE_CODE_AUTO_COMPACT_WINDOW', 'CLAUDE_CODE_MAX_CONTEXT_TOKENS',
  'API_TIMEOUT_MS', 'CLAUDE_CODE_SUBPROCESS_ENV_SCRUB',
]

const KEY_VARS = new Set(['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY'])
const VAR = /^[A-Z][A-Z0-9_]{0,63}$/

/** The handoff line, checked: anything else is no provider. Never throws, never echoes what it read. */
export function parseHandoff(line: string): Handoff {
  const out: Handoff = { v: 1, providers: {} }
  let v: any
  try { v = JSON.parse(line) } catch { return out }
  if (!v || typeof v !== 'object' || typeof v.providers !== 'object' || !v.providers) return out
  for (const [id, p] of Object.entries(v.providers as Record<string, any>)) {
    if (!/^[a-z0-9-]{1,32}$/.test(id) || !p || typeof p !== 'object' || typeof p.key !== 'string' || !p.key || p.key.length > 1024) continue
    const env: Record<string, string> = {}
    for (const [k, val] of Object.entries(p.env && typeof p.env === 'object' ? p.env : {})) {
      if (VAR.test(k) && typeof val === 'string' && !KEY_VARS.has(k)) env[k] = val
    }
    const keyVar = typeof p.keyVar === 'string' && KEY_VARS.has(p.keyVar) ? p.keyVar : 'ANTHROPIC_AUTH_TOKEN'
    const remove = Array.isArray(p.remove) ? p.remove.filter((x: unknown): x is string => typeof x === 'string' && VAR.test(x)) : CLEARED
    // The backend's own settings line, used as it is when it holds no key (it never should).
    const settings = typeof p.settings === 'string' && p.settings.length < 64 * 1024 && !p.settings.includes(p.key) ? p.settings : undefined
    out.providers[id] = { name: typeof p.name === 'string' ? p.name.slice(0, 40) : id, env, key: p.key, keyVar, remove, ...(settings ? { settings } : {}) }
  }
  return out
}

/** The child's environment and the extra arguments for a provider run (the key only in the environment). */
export function providerSpawn(base: Record<string, string | undefined>, p: HandoffProvider): { env: Record<string, string>; args: string[] } {
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(base)) if (typeof v === 'string') env[k] = v
  for (const k of [...(p.remove ?? CLEARED), ...CLEARED]) delete env[k]
  Object.assign(env, p.env)
  env[p.keyVar ?? 'ANTHROPIC_AUTH_TOKEN'] = p.key
  return { env, args: ['--settings', p.settings ?? JSON.stringify({ env: p.env })] }
}

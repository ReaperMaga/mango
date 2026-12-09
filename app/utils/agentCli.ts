import type { AgentId } from '~/types/chat'

/**
 * The command-line tool behind each agent: its binary and how to sign in to
 * and out of it. Installing is the backend's business (`setup_install`).
 */
export interface AgentCli {
  bin: string
  login: string[]
  /** The command that signs out; null when the CLI has none for the agent as a whole (opencode's takes a provider). */
  logout: string | null
  /** Works without signing in: signing in only connects a provider, and is offered as that. */
  optionalSignIn?: boolean
}
export const AGENT_CLI: Partial<Record<AgentId, AgentCli>> = {
  claude: { bin: 'claude', login: ['claude', 'auth', 'login'], logout: 'claude auth logout' },
  codex: { bin: 'codex', login: ['codex', 'login'], logout: 'codex logout' },
  // Ships free models: usable as installed. `auth login` adds a provider's key; `auth logout` asks which one.
  opencode: { bin: 'opencode', login: ['opencode', 'auth', 'login'], logout: null, optionalSignIn: true },
}

/** OpenCode's own subscription (Go): its models are `opencode-go/<model>`, the provider id is `opencode-go`. */
export const OPENCODE_GO = { provider: 'opencode-go', subscribeUrl: 'https://opencode.ai/console', docsUrl: 'https://opencode.ai/docs/go/' }

/**
 * The command that signs in to one provider of OpenCode (an API key typed at the CLI's own prompt), or with no
 * provider `auth login`, which asks. The argv differs by version: v1 (prints "1.19.6") takes `-p <id>`, v2
 * (prints "opencode v2.4.6") the id as an argument and `--standalone` (v1 rejects it). One place, so a correction is one edit.
 */
export function opencodeLogin(version: string | null, provider?: string): string[] {
  const base = ['opencode', 'auth', 'login']
  const v2 = Number(shortVersion(version)?.split('.')[0]) >= 2
  if (!provider) return v2 ? [...base, '--standalone'] : base
  return v2 ? [...base, provider, '--standalone'] : [...base, '-p', provider]
}

/**
 * An environment's sign-in that is typed in its terminal rather than finished on a page: OpenCode asks for an API key,
 * or for a provider to pick, and prints no sign-in link. Those show the terminal from the start.
 */
export const typedSignIn = (tool: string): boolean => tool === 'opencode' || tool === 'opencode-go'

/** Whether OpenCode's Go subscription is connected, as the backend's status says. */
export const goConnected = (status: { opencodeGo?: boolean } | null | undefined): boolean => status?.opencodeGo === true

/** CLIs print versions in their own formats ("2.1.3 (Claude Code)", "git version 2.47.1.windows.1"): keep the number. */
export function shortVersion(version: string | null): string | null {
  return version?.match(/\d+\.\d+(?:\.\d+)?(?:-[\w.]+)?/)?.[0] ?? version
}

/** Copy text, with a fallback for webviews without the async clipboard. */
export async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;opacity:0;pointer-events:none'
    document.body.appendChild(ta)
    ta.select()
    try { document.execCommand('copy') } catch { /* nothing else to try */ }
    ta.remove()
  }
}

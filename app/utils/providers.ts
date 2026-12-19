import type { AgentUsage } from '~/agents/types'
import type { AgentId, CliAgentId, ProviderId } from '~/types/chat'
import type { CustomProvider, ProviderBalance, ProviderInfo } from '~/types/ipc'
import { PROVIDER_IDS } from '../types/chat.ts'
import { t } from '../i18n/index.ts'

/**
 * Anthropic-compatible providers as the interface shows them: which are ready to run, which agents a
 * project offers, a balance as a line of text. Pure, so `tests/providers.test.ts` runs it in plain Node.
 * The keys themselves never reach the webview's state: only whether one is saved (`keySet`).
 */

/** The agent CLIs, always offered (whether they are installed is shown beside them). */
export const CLI_AGENT_IDS: readonly CliAgentId[] = ['claude', 'codex', 'opencode']
/** The CLIs that report a plan's limits: OpenCode only with an OpenCode account (Go's allowance). */
export const USAGE_AGENT_IDS: readonly CliAgentId[] = ['claude', 'codex', 'opencode']
/**
 * Providers: their key lives in this computer's keychain, so they run in remote environments only when the user
 * allows it per provider ("Use in remote environments"). Prefer `runsRemotely`, which knows that choice.
 */
export const localOnly = (agent: AgentId): boolean => (PROVIDER_IDS as readonly string[]).includes(agent)

/**
 * Whether `agent` may run in a remote project (`env://…`): a CLI always; a provider only when it is in
 * `allowedRemote` (the providers the user let run in remote environments, `ProviderInfo.remote`). The one place
 * that decides it: the store's `providers.canRunIn(agent, projectPath)` wraps it with the saved choices.
 */
export const runsRemotely = (agent: AgentId, allowedRemote: readonly ProviderId[]): boolean =>
  !localOnly(agent) || (allowedRemote as readonly string[]).includes(agent)

/** A provider a chat can run: its key is saved, and a custom one has its endpoint and models. */
export function providerReady(info: Pick<ProviderInfo, 'id' | 'keySet' | 'custom'> | null | undefined): boolean {
  if (!info?.keySet) return false
  if (info.id !== 'custom') return true
  return !!info.custom?.baseUrl && info.custom.models.length > 0
}

/**
 * The agents to offer for a project: the CLIs, and the providers that are ready; in a remote project (`remote`)
 * only those of them the user allows there (`allowedRemote`, see `runsRemotely`). `current` (the chat's own
 * agent) stays listed even when it no longer would be, so the picker can show what the chat runs.
 */
export function offeredAgents(ready: readonly ProviderId[], remote: boolean, current?: AgentId | null, allowedRemote: readonly ProviderId[] = []): AgentId[] {
  const fits = (id: AgentId) => !remote || runsRemotely(id, allowedRemote)
  const ids: AgentId[] = [...CLI_AGENT_IDS.filter(fits), ...PROVIDER_IDS.filter(id => ready.includes(id) && fits(id))]
  if (current && !ids.includes(current)) ids.push(current)
  return ids
}

/** A model list as typed: one per line or separated by commas, trimmed, each once. */
export function parseModels(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of text.split(/[\n,]/)) {
    const id = raw.trim()
    if (id && !seen.has(id)) {
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

/** A custom provider as a form edits it: the models as text. */
export function customDraft(c: CustomProvider | null): { name: string; baseUrl: string; models: string; fastModel: string; apiKeyHeader: boolean } {
  return { name: c?.name ?? '', baseUrl: c?.baseUrl ?? '', models: (c?.models ?? []).join('\n'), fastModel: c?.fastModel ?? '', apiKeyHeader: c?.apiKeyHeader ?? false }
}

/** The form's values as the backend takes them; it checks the address and the models itself. */
export function customFromDraft(d: ReturnType<typeof customDraft>): CustomProvider {
  return { name: d.name.trim(), baseUrl: d.baseUrl.trim(), models: parseModels(d.models), fastModel: d.fastModel.trim(), apiKeyHeader: d.apiKeyHeader }
}

/** "platform.deepseek.com" from a link, for "Top up on …"; '' when it is no link. */
export function siteOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const SYMBOLS: Record<string, string> = { CNY: '¥', USD: '$', EUR: '€' }

/** An amount as the provider wrote it, with its currency's sign: "¥110.00", "12.5 GBP". */
export function money(amount: string, currency: string): string {
  const sign = SYMBOLS[currency.toUpperCase()]
  return sign ? `${sign}${amount}` : `${amount} ${currency}`.trim()
}

/** "¥110.00 left" (every currency the account holds, the first leading), null when the provider said none. */
export function balanceText(balance: ProviderBalance | null | undefined): string | null {
  const shown = (balance?.balances ?? []).filter(b => b.total.trim())
  if (!shown.length) return null
  return t('agents.providers.left', { amount: shown.map(b => money(b.total.trim(), b.currency)).join(' + ') })
}

/**
 * What the usage views show for a provider: how it bills, and its balance (one billed per token) or where
 * its plan's usage is (a coding plan's limits are on the provider's site; there is no way to read them here).
 */
export function providerUsage(info: Pick<ProviderInfo, 'billing' | 'manageUrl'>, balance: ProviderBalance | null): AgentUsage {
  const plan = info.billing === 'tokens' ? t('agents.providers.billing.tokens') : t('agents.providers.billing.plan')
  const site = siteOf(info.manageUrl)
  if (info.billing === 'plan') {
    return { plan, windows: [], note: site ? t('agents.providers.usageOnSite', { site }) : t('agents.providers.usageElsewhere') }
  }
  const text = balanceText(balance)
  if (!text) return { plan, windows: [], note: t('agents.providers.perToken') }
  return { plan, windows: [], balance: { text, low: balance?.available === false }, ...(balance?.available === false ? { note: t('agents.providers.balanceLow') } : {}) }
}

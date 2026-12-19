import type { AuthStatus, CustomProvider, ProviderBalance, ProviderInfo } from '~/types/ipc'
import type { ProviderId } from '~/types/chat'

/**
 * The browser preview's providers (`providers_list`, `provider_key_*`, `provider_custom_save`,
 * `provider_balance`): in memory, with the backend's checks, so Settings > Agents behaves as in the app.
 * A key typed here is only remembered as "saved", never kept.
 */
type Fixed = Omit<ProviderInfo, 'keySet' | 'custom' | 'remote'>

const FIXED: Fixed[] = [
  { id: 'deepseek', name: 'DeepSeek', billing: 'tokens', baseUrl: 'https://api.deepseek.com/anthropic', keyUrl: 'https://platform.deepseek.com/api_keys', manageUrl: 'https://platform.deepseek.com/top_up' },
  { id: 'zai', name: 'GLM Coding Plan', billing: 'plan', baseUrl: 'https://api.z.ai/api/anthropic', keyUrl: 'https://z.ai/manage-apikey/apikey-list', manageUrl: 'https://z.ai/subscribe' },
  { id: 'kimi', name: 'Kimi Code', billing: 'plan', baseUrl: 'https://api.kimi.com/coding', keyUrl: 'https://www.kimi.com/code', manageUrl: 'https://www.kimi.com/membership' },
  { id: 'minimax', name: 'MiniMax', billing: 'plan', baseUrl: 'https://api.minimax.io/anthropic', keyUrl: 'https://platform.minimax.io/user-center/basic-information/interface-key', manageUrl: 'https://platform.minimax.io/subscribe/coding-plan' },
  { id: 'custom', name: 'Custom provider', billing: 'tokens', baseUrl: '', keyUrl: '', manageUrl: '' },
]

const keys = new Set<ProviderId>()
/** Allowed in remote environments (`provider_remote_set`). */
const remote = new Set<ProviderId>()
let custom: CustomProvider | null = null

const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

export function mockProvidersList(): ProviderInfo[] {
  return FIXED.map(p => ({
    ...p,
    ...(p.id === 'custom' ? { name: custom?.name || p.name, baseUrl: custom?.baseUrl ?? '' } : {}),
    keySet: keys.has(p.id),
    remote: remote.has(p.id),
    custom: p.id === 'custom' && custom ? { ...custom, models: [...custom.models] } : null,
  }))
}

export async function mockProviderKeySave(provider: ProviderId, key: string) {
  await wait(220)
  const k = key.trim()
  if (!k) throw new Error('Paste the key first.')
  if (/\s/.test(k) || k.length > 512) throw new Error('That does not look like a key: it has spaces or line breaks in it.')
  keys.add(provider)
}

export async function mockProviderRemoteSet(provider: ProviderId, allowed: boolean) {
  await wait(100)
  if (allowed) remote.add(provider)
  else remote.delete(provider)
}

export async function mockProviderKeyClear(provider: ProviderId) {
  await wait(120)
  keys.delete(provider)
}

export async function mockProviderCustomSave(c: CustomProvider): Promise<CustomProvider> {
  await wait(200)
  const baseUrl = c.baseUrl.trim().replace(/\/+$/, '')
  let url: URL
  try { url = new URL(baseUrl) } catch { throw new Error('The base URL must be a full address, like https://api.example.com/anthropic.') }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) throw new Error('The base URL must use https (http only for localhost).')
  if (/\/v1$/.test(url.pathname.replace(/\/+$/, ''))) throw new Error('Leave /v1 off the base URL: Claude Code adds /v1/messages itself.')
  const models = c.models.map(m => m.trim()).filter(Boolean)
  if (!models.length) throw new Error('Add at least one model.')
  if (models.some(m => /\s/.test(m))) throw new Error('A model id cannot have spaces in it.')
  custom = { name: c.name.trim(), baseUrl, models, fastModel: c.fastModel.trim(), apiKeyHeader: c.apiKeyHeader }
  return { ...custom, models: [...models] }
}

export async function mockProviderBalance(provider: ProviderId): Promise<ProviderBalance | null> {
  await wait(350)
  if (provider !== 'deepseek' || !keys.has(provider)) return null
  return { available: true, balances: [{ currency: 'CNY', total: '110.00', granted: '10.00', toppedUp: '100.00' }] }
}

/** `agent_auth_status` for a provider: Claude Code's install, and whether a key is saved. */
export function mockProviderAuth(provider: ProviderId, claudeInstalled: boolean): AuthStatus {
  const set = keys.has(provider)
  const billing = FIXED.find(p => p.id === provider)?.billing
  return {
    agent: provider, installed: claudeInstalled, loggedIn: set, account: null,
    plan: set ? (billing === 'plan' ? 'Coding plan' : 'Pay as you go') : null, organization: null,
    method: set ? 'API key' : null, detail: set ? null : 'No key saved',
  }
}

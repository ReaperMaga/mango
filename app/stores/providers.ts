import { defineStore } from 'pinia'
import { reactive } from 'vue'
import { AGENTS, setCustomProvider, type AgentId, type ProviderId } from '~/types/chat'
import type { CustomProvider, ProviderBalance, ProviderInfo } from '~/types/ipc'
import { call } from '~/composables/useBackend'
import { releaseAgents } from '~/agents'
import { isEnvPath } from '~/utils/envPath'
import { offeredAgents, providerReady } from '~/utils/providers'

/**
 * Anthropic-compatible providers (DeepSeek, the coding plans, a custom endpoint): each is Claude Code run
 * against the provider's endpoint, as an agent of its own beside Claude Code on its own subscription.
 * The backend owns endpoints and keys (the OS keychain): this store holds what `providers_list` says,
 * whether a key is saved and never the key. A key goes to the backend once, on save, and is not kept.
 */

// The custom provider's name and models follow what the user set up: reactive, so every view that reads
// the registry (`AGENTS.custom`) follows too.
AGENTS.custom = reactive(AGENTS.custom)

export const useProviders = defineStore('providers', {
  state: () => ({
    list: [] as ProviderInfo[],
    loaded: false,
    loadError: null as string | null,
  }),

  getters: {
    info: s => (id: ProviderId): ProviderInfo | null => s.list.find(p => p.id === id) ?? null,
    /** Ready to run: a key is saved (and the custom one is set up). */
    ready(): (id: ProviderId) => boolean {
      return id => providerReady(this.info(id))
    },
    readyIds(): ProviderId[] {
      return this.list.filter(p => providerReady(p)).map(p => p.id)
    },
    /** The agents to offer in the project at `where` (null: this computer); `current` stays listed. */
    offered(): (where: string | null, current?: AgentId | null) => AgentId[] {
      return (where, current) => offeredAgents(this.readyIds, isEnvPath(where ?? ''), current)
    },
  },

  actions: {
    async load(force = false) {
      if (this.loaded && !force) return
      try {
        this.list = await call('providers_list')
        this.loaded = true
        this.loadError = null
        setCustomProvider(this.info('custom')?.custom ?? null)
      } catch (e) {
        this.loadError = e instanceof Error ? e.message : String(e)
      }
    },

    /**
     * Saves `provider`'s key in the keychain. Processes kept for its chats started with the old key (or
     * none): they end, and the next message starts one with this key. Rejects with the backend's message.
     */
    async saveKey(provider: ProviderId, key: string) {
      await call('provider_key_save', { provider, key })
      await releaseAgents(p => p.agent === provider)
      await this.load(true)
    },

    /** Takes `provider`'s key out of the keychain; its kept processes end first. */
    async clearKey(provider: ProviderId) {
      await releaseAgents(p => p.agent === provider)
      await call('provider_key_clear', { provider })
      await this.load(true)
    },

    /** Saves the custom endpoint (checked by the backend) and returns it as saved. */
    async saveCustom(custom: CustomProvider): Promise<CustomProvider> {
      const saved = await call('provider_custom_save', { custom })
      await releaseAgents(p => p.agent === 'custom')
      await this.load(true)
      return saved
    },

    /** The provider's prepaid balance (DeepSeek), null when it has none to tell or no key is saved. */
    balance(provider: ProviderId): Promise<ProviderBalance | null> {
      return call('provider_balance', { provider })
    },
  },
})

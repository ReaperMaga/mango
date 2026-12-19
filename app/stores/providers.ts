import { defineStore } from 'pinia'
import { reactive } from 'vue'
import { AGENTS, setCustomProvider, type AgentId, type ProviderId } from '~/types/chat'
import type { CustomProvider, ProviderBalance, ProviderInfo } from '~/types/ipc'
import { call, onWindows, postWindows } from '~/composables/useBackend'
import { releaseAgents } from '~/agents'
import { isEnvPath } from '~/utils/envPath'
import { offeredAgents, providerReady, runsRemotely } from '~/utils/providers'

/**
 * Anthropic-compatible providers (DeepSeek, the coding plans, a custom endpoint): each is Claude Code run
 * against the provider's endpoint, as an agent of its own beside Claude Code on its own subscription.
 * The backend owns endpoints and keys (the OS keychain): this store holds what `providers_list` says,
 * whether a key is saved and never the key. A key goes to the backend once, on save, and is not kept.
 */

// The custom provider's name and models follow what the user set up: reactive, so every view that reads
// the registry (`AGENTS.custom`) follows too.
AGENTS.custom = reactive(AGENTS.custom)

/**
 * Other windows keep processes of their own: a key or endpoint changed here must end theirs too, or a removed key
 * would go on being used there (and their lists would go stale).
 */
const WINDOW_INST = Math.random().toString(36).slice(2)
interface Changed { t: 'providers'; inst: string; id: ProviderId }
let listening = false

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
    /** The providers the user lets run in remote environments ("Use in remote environments"). */
    remoteIds(): ProviderId[] {
      return this.list.filter(p => p.remote).map(p => p.id)
    },
    /**
     * Whether `agent` may run in the project at `projectPath` (null: this computer): anywhere here; in a remote
     * project a CLI always, a provider only when allowed there. Every "can it run there" question asks this.
     */
    canRunIn(): (agent: AgentId, projectPath: string | null | undefined) => boolean {
      return (agent, projectPath) => !isEnvPath(projectPath ?? '') || runsRemotely(agent, this.remoteIds)
    },
    /** The agents to offer in the project at `where` (null: this computer); `current` stays listed. */
    offered(): (where: string | null, current?: AgentId | null) => AgentId[] {
      return (where, current) => offeredAgents(this.readyIds, isEnvPath(where ?? ''), current, this.remoteIds)
    },
  },

  actions: {
    async load(force = false) {
      this._listen()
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
      this._announce(provider)
      await this.load(true)
    },

    /** Takes `provider`'s key out of the keychain; its kept processes end first. */
    async clearKey(provider: ProviderId) {
      await releaseAgents(p => p.agent === provider)
      await call('provider_key_clear', { provider })
      this._announce(provider)
      await this.load(true)
    },

    /**
     * Lets `provider` run in remote environments, or not ("Use in remote environments", off by default): its key then
     * goes to the environment with each run there, over SSH, for that run's process only. Rejects with the backend's message.
     */
    async setRemote(provider: ProviderId, allowed: boolean) {
      await call('provider_remote_set', { provider, allowed })
      this._announce(provider)
      await this.load(true)
    },

    /** Saves the custom endpoint (checked by the backend) and returns it as saved. */
    async saveCustom(custom: CustomProvider): Promise<CustomProvider> {
      const saved = await call('provider_custom_save', { custom })
      await releaseAgents(p => p.agent === 'custom')
      this._announce('custom')
      await this.load(true)
      return saved
    },

    /** A change to `id` made here: other windows end their processes for it and read the list again. */
    _announce(id: ProviderId) {
      void postWindows({ t: 'providers', inst: WINDOW_INST, id } satisfies Changed).catch(() => {})
    },

    _listen() {
      if (listening) return
      listening = true
      void onWindows((m) => {
        const msg = m as Partial<Changed> | null
        if (msg?.t !== 'providers' || msg.inst === WINDOW_INST || typeof msg.id !== 'string') return
        const id = msg.id
        void releaseAgents(p => p.agent === id).finally(() => this.load(true))
      })
    },

    /** The provider's prepaid balance (DeepSeek), null when it has none to tell or no key is saved. */
    balance(provider: ProviderId): Promise<ProviderBalance | null> {
      return call('provider_balance', { provider })
    },
  },
})

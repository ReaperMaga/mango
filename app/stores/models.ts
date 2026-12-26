import { defineStore } from 'pinia'
import { AGENTS, isProvider, type AgentId, type AgentModel } from '~/types/chat'
import { listAgentModels } from '~/agents'
// Makes the custom provider's entry in AGENTS reactive before any list here reads it.
import '~/stores/providers'
import { modelTitle, readableModel } from '~/utils/modelNames'
import { withKnownModels } from '~/utils/modelLists'
import { placeKey } from '~/utils/envPath'
import { t } from '~/i18n'

/**
 * The models each agent CLI offers, as the CLI itself reports them (with the
 * effort levels each accepts). Read without running a turn, cached on disk so
 * the picker is complete at once on the next launch, and refreshed now and
 * then. Until a CLI has answered, the built-in list in AGENTS stands in.
 *
 * Lists are kept per place (`placeKey`): this computer, or each remote environment.
 * A remote project's CLI runs in its instance, signed in on its own, so it may offer
 * other models than the one here. Every getter takes `where`, a project path (or
 * null for this computer).
 */

/** Versioned: v2 kept one list per agent (this computer's) and is read as `local`; v3 lists predate OpenCode's effort levels; v4 asked Codex without the models it hides from its own picker. */
const KEY = 'mango.models.v5'
const OLD_KEY = 'mango.models.v2'
/** How long a list is trusted before the next look (opening the picker refreshes a stale one). */
const FRESH_MS = 30 * 60 * 1000

type Lists = Partial<Record<AgentId, AgentModel[]>>
type Times = Partial<Record<AgentId, number>>
interface Cached { lists: Record<string, Lists>; fetchedAt: Record<string, Times> }

const isList = (list: unknown): list is AgentModel[] =>
  Array.isArray(list) && list.every((m: AgentModel) => typeof m?.id === 'string' && typeof m?.label === 'string')

function readLists(raw: any): Lists {
  const lists: Lists = {}
  for (const id of Object.keys(AGENTS) as AgentId[]) {
    const list = raw?.[id]
    if (isList(list)) lists[id] = list.map(tidy)
  }
  return lists
}

function load(): Cached {
  try {
    localStorage.removeItem('mango.models')
    // A v3 list has no effort levels and a v4 one lacks Codex's hidden models: ask again
    // rather than keep either for half an hour.
    localStorage.removeItem('mango.models.v3')
    localStorage.removeItem('mango.models.v4')
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      const lists: Cached['lists'] = {}
      for (const [place, l] of Object.entries(raw.lists ?? {})) lists[place] = readLists(l)
      const fetchedAt = raw.fetchedAt && typeof raw.fetchedAt === 'object' ? raw.fetchedAt : {}
      return { lists, fetchedAt }
    }
    // An older build's lists were all asked of this computer's CLIs.
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? '{}') ?? {}
    return { lists: { local: readLists(old.lists) }, fetchedAt: { local: old.fetchedAt ?? {} } }
  } catch {
    return { lists: {}, fetchedAt: {} }
  }
}

/** Codex reports some names in lower case ("gpt-5.4"), and a name may be a raw id: show them like the others. */
const tidy = (m: AgentModel): AgentModel => ({ ...m, label: modelTitle(m.label.replace(/^gpt(?=-)/, 'GPT')) })

/** Hints of the built-in models (AGENTS); a list from the CLI carries its own. */
const HINTS: Record<string, string> = {
  'fable': 'fable', 'opus': 'opus', 'sonnet': 'sonnet', 'haiku': 'haiku',
  'gpt-6.3-astra': 'gpt63astra', 'gpt-6.2-sol': 'gpt62sol', 'gpt-6.2-astra': 'gpt62astra',
  'gpt-5.5': 'gpt55', 'gpt-5.4': 'gpt54', 'gpt-5.4-mini': 'gpt54mini',
  'deepseek-flash[1m]': 'deepseekFlash', 'deepseek-v4-pro[1m]': 'deepseekPro',
  'glm-5.4[1m]': 'mostCapable', 'glm-5.3[1m]': 'previous', 'glm-5.3-flash[1m]': 'fastest',
  'k3.1-pro': 'mostCapable', 'k3': 'previous', 'kimi-for-coding': 'kimiCoding',
  'MiniMax-M3.1-Flash[1m]': 'minimaxFlash',
}

/** A model in the interface language: Mango's own words ("Default", the built-in hints); the CLI's stay as they are. */
function shown(agent: AgentId, m: AgentModel, builtIn: boolean): AgentModel {
  // The custom provider's ids are the user's: a preset's words about the same id may not hold for that endpoint.
  if (m.id !== 'default') return builtIn && agent !== 'custom' && HINTS[m.id] ? { ...m, hint: t(`chat.models.${HINTS[m.id]}`) } : m
  // The custom provider before it is set up: the backend runs the first model the user gives it.
  if (agent === 'custom') return { ...m, label: t('chat.models.default'), hint: t('chat.models.customFirst') }
  const name = AGENTS[agent].name
  const choice = `${name}'s choice: `
  const hint = m.hint === `Whatever ${name} is configured to use`
    ? t('chat.models.configured', { agent: name })
    : m.hint?.startsWith(choice) ? t('chat.models.choice', { agent: name, model: m.hint.slice(choice.length) }) : m.hint
  return { ...m, label: m.label === 'Default' ? t('chat.models.default') : m.label, hint }
}

/** Lookups running, by place and agent. */
const inflight = new Map<string, Promise<void>>()

export const useModels = defineStore('models', {
  state: () => load(),

  getters: {
    /** Models to offer for `agent` in the project at `where`, 'default' first. */
    list: s => (agent: AgentId, where: string | null): AgentModel[] => {
      const live = s.lists[placeKey(where)]?.[agent]
      if (!live?.length) return AGENTS[agent].models.map(m => shown(agent, m, true))
      // A model Mango knows may be missing from an older CLI's catalog (or one it cached before
      // that model existed): offer it beside the CLI's own list (utils/modelLists.ts).
      return withKnownModels(
        live.map(m => shown(agent, m, false)),
        AGENTS[agent].models.map(m => shown(agent, m, true)),
      )
    },
    find(): (agent: AgentId, id: string, where: string | null) => AgentModel | null {
      return (agent, id, where) => {
        const listed = this.list(agent, where).find(m => m.id === id)
        if (listed) return listed
        const own = AGENTS[agent].models.find(m => m.id === id)
        return own ? shown(agent, own, true) : null
      }
    },
    label(): (agent: AgentId, id: string, where: string | null) => string {
      return (agent, id, where) => {
        const label = this.find(agent, id, where)?.label ?? modelTitle(id)
        // OpenCode names its models by their id, `provider/model`.
        return agent === 'opencode' && label === id && id.includes('/') ? readableModel(id) : label
      }
    },
    /** Effort levels `model` accepts; empty when there is nothing to choose. */
    efforts(): (agent: AgentId, id: string, where: string | null) => string[] {
      return (agent, id, where) => this.find(agent, id, where)?.efforts ?? []
    },
  },

  actions: {
    persist() {
      try {
        localStorage.setItem(KEY, JSON.stringify({ lists: this.lists, fetchedAt: this.fetchedAt }))
        localStorage.removeItem(OLD_KEY)
      } catch { /* not persisted */ }
    },

    /** A CLI was updated: its catalog may have changed, so the picker asks again (in every place). */
    forget(agent: AgentId) {
      for (const lists of Object.values(this.lists)) delete lists[agent]
      for (const times of Object.values(this.fetchedAt)) delete times[agent]
      this.persist()
    },

    /**
     * Ask the CLI for its models, where the project at `cwd` runs it (the open project; a remote
     * one asks inside its environment). Quietly keeps the last list when the CLI is missing,
     * signed out or slow.
     */
    refresh(agent: AgentId, cwd: string | null, force = false): Promise<void> {
      // A provider's list is fixed (or the user's own): Claude Code would answer with Anthropic's.
      if (!cwd || isProvider(agent)) return Promise.resolve()
      return this._fetch(agent, cwd, force)
    },

    /**
     * This computer's list when it has none yet, asked in the CLI's home folder: no project needed
     * (Ask Mango runs here). Without a project OpenCode lists no effort levels, so a list a local
     * project already fetched (with them) is kept and refreshed by `refresh` as usual.
     */
    refreshHere(agent: AgentId): Promise<void> {
      if (isProvider(agent) || this.lists.local?.[agent]?.length) return Promise.resolve()
      return this._fetch(agent, '', true, false)
    },

    /** `stamp`: count the list as fresh (a list without effort levels is not, so a project asks again). */
    _fetch(agent: AgentId, cwd: string, force: boolean, stamp = true): Promise<void> {
      const place = placeKey(cwd)
      if (!force && Date.now() - (this.fetchedAt[place]?.[agent] ?? 0) < FRESH_MS) return Promise.resolve()
      const key = `${place}\n${agent}`
      const running = inflight.get(key)
      if (running) return running
      const job = listAgentModels(agent, cwd)
        .then((models) => {
          if (!models?.length) return
          ;(this.lists[place] ??= {})[agent] = models.map(tidy)
          ;(this.fetchedAt[place] ??= {})[agent] = stamp ? Date.now() : 0
          this.persist()
        })
        .catch(() => { /* keep what we have */ })
        .finally(() => inflight.delete(key))
      inflight.set(key, job)
      return job
    },
  },
})

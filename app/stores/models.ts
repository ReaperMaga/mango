import { defineStore } from 'pinia'
import { AGENTS, isProvider, type AgentId, type AgentModel } from '~/types/chat'
import { listAgentModels } from '~/agents'
// Makes the custom provider's entry in AGENTS reactive before any list here reads it.
import '~/stores/providers'
import { modelTitle, readableModel } from '~/utils/modelNames'
import { withKnownModels } from '~/utils/modelLists'
import { placeKey } from '~/utils/envPath'
import { Lookups } from '~/utils/modelLookups'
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
 *
 * What runs when nothing is chosen, a model and the effort of each, is kept per project: a project's
 * own settings (`.claude/settings.json`, `opencode.json`) may name others than the account's.
 */

/** Versioned: v2 kept one list per agent (this computer's) and is read as `local`; v3 lists predate OpenCode's effort levels; v4 asked Codex without the models it hides from its own picker; v5 lists were not in order of age. */
const KEY = 'mango.models.v6'
const OLD_KEY = 'mango.models.v2'
/** How long an answer is trusted before the next look, while it is only shown. */
const FRESH_MS = 30 * 60 * 1000
/** Somebody opens the models: the CLI's own settings may have changed meanwhile (`/model` in a terminal). */
const OPENED_MS = 5 * 60 * 1000
/** What was said in a folder is forgotten when nobody asked there for so long: worktrees come and go. */
const KEEP_MS = 7 * 24 * 60 * 60 * 1000

type Lists = Partial<Record<AgentId, AgentModel[]>>
type Times = Partial<Record<AgentId, number>>
/** What a CLI said in one folder, by the settings there: its "Default" (`runs`: the listed model that is, when it told), the effort each model runs at when none is chosen, and when it was asked. */
interface Said { own?: AgentModel; efforts: Record<string, string>; at: number }
interface Cached { lists: Record<string, Lists>; fetchedAt: Record<string, Times>; said: Record<string, Partial<Record<AgentId, Said>>> }

const isModel = (m: any): m is AgentModel => typeof m?.id === 'string' && typeof m?.label === 'string'
const isList = (list: unknown): list is AgentModel[] => Array.isArray(list) && list.every(isModel)

function readLists(raw: any): Lists {
  const lists: Lists = {}
  for (const id of Object.keys(AGENTS) as AgentId[]) {
    const list = raw?.[id]
    if (isList(list)) lists[id] = list.map(tidy)
  }
  return lists
}

function readSaid(raw: any): Cached['said'] {
  const out: Cached['said'] = {}
  for (const [folder, by] of Object.entries(raw && typeof raw === 'object' ? raw : {})) {
    const kept = Object.entries(by ?? {}).filter(([id, x]: [string, any]) => id in AGENTS && x?.efforts && Date.now() - x.at < KEEP_MS)
    if (kept.length) out[folder] = Object.fromEntries(kept.map(([id, x]: [string, any]) => [id, { ...(isModel(x.own) ? { own: x.own } : {}), efforts: x.efforts, at: x.at }]))
  }
  return out
}

function load(): Cached {
  try {
    localStorage.removeItem('mango.models')
    // A v3 list has no effort levels, a v4 one lacks Codex's hidden models and a v5 one is not
    // in order: ask again rather than keep any of them for half an hour.
    for (const v of ['v3', 'v4', 'v5']) localStorage.removeItem(`mango.models.${v}`)
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    if (raw && typeof raw === 'object') {
      const lists: Cached['lists'] = {}
      for (const [place, l] of Object.entries(raw.lists ?? {})) lists[place] = readLists(l)
      const fetchedAt = raw.fetchedAt && typeof raw.fetchedAt === 'object' ? raw.fetchedAt : {}
      return { lists, fetchedAt, said: readSaid(raw.said) }
    }
    // An older build's lists were all asked of this computer's CLIs.
    const old = JSON.parse(localStorage.getItem(OLD_KEY) ?? '{}') ?? {}
    return { lists: { local: readLists(old.lists) }, fetchedAt: { local: old.fetchedAt ?? {} }, said: {} }
  } catch {
    return { lists: {}, fetchedAt: {}, said: {} }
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

const lookups = new Lookups()

export const useModels = defineStore('models', {
  state: () => ({
    ...load(),
    /** Rises when what an agent said may no longer hold (`forget`): whoever shows its models asks again. */
    changes: 0,
  }),

  getters: {
    /** Models to offer for `agent` in the project at `where`: 'default' first, then the newest. */
    list: s => (agent: AgentId, where: string | null): AgentModel[] => {
      const live = s.lists[placeKey(where)]?.[agent]
      const known = AGENTS[agent].models.map(m => shown(agent, m, true))
      if (!live?.length) return known
      // The list is the place's, and may have been read in another project: what runs by default there says nothing about here.
      const said = s.said[where ?? '']?.[agent]
      const { runs, ...own } = said?.own ?? AGENTS[agent].models[0]!
      // A model Mango knows may be missing from an older CLI's catalog (or one it cached before
      // that model existed): offer it beside the CLI's own list (utils/modelLists.ts).
      const models = withKnownModels(live.map(m => shown(agent, m.id === 'default' ? own : { ...m, defaultEffort: said?.efforts[m.id] }, false)), known)
      const running = models.find(m => m.id === runs)
      return running
        ? models.map(m => (m.id === 'default' ? { ...m, hint: t('chat.models.choice', { agent: AGENTS[agent].name, model: running.label }), runs } : m))
        : models
    },
    /** As `list`, without the models only Mango knows: a question runs none that the CLI does not list itself. */
    listed(): (agent: AgentId, where: string | null) => AgentModel[] {
      return (agent, where) => {
        const own = this.lists[placeKey(where)]?.[agent]
        return this.list(agent, where).filter(m => m.id === 'default' || !own?.length || own.some(x => x.id === m.id))
      }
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
    /** The model `id` stands for in the project at `where`: for 'default' the one that runs there, when the CLI said. */
    real(): (agent: AgentId, id: string, where: string | null) => string {
      return (agent, id, where) => (id === 'default' && this.find(agent, id, where)?.runs) || id
    },
    /** As `label`, but "Default" by the name of the model it runs, where that is known: for what runs next. What ran already keeps `label`. */
    name(): (agent: AgentId, id: string, where: string | null) => string {
      return (agent, id, where) => this.label(agent, this.real(agent, id, where), where)
    },
    /** Effort levels `model` accepts; empty when there is nothing to choose. */
    efforts(): (agent: AgentId, id: string, where: string | null) => string[] {
      return (agent, id, where) => this.find(agent, id, where)?.efforts ?? []
    },
  },

  actions: {
    persist() {
      try {
        localStorage.setItem(KEY, JSON.stringify({ lists: this.lists, fetchedAt: this.fetchedAt, said: this.said }))
        localStorage.removeItem(OLD_KEY)
      } catch { /* not persisted */ }
    },

    /**
     * Its CLI was updated, or an account signed in or out: its models may be others now, in every place. What it said
     * still shows until it has answered again.
     */
    forget(agent: AgentId) {
      for (const times of Object.values(this.fetchedAt)) delete times[agent]
      for (const by of Object.values(this.said)) if (by[agent]) by[agent].at = 0
      lookups.forgive()
      this.changes++
      this.persist()
    },

    /** A worktree is its project once more: until a CLI has answered there, what it said in the project stands in. */
    inherit(worktree: string, project: string) {
      if (worktree === project) return
      for (const [id, said] of Object.entries(this.said[project] ?? {}) as Array<[AgentId, Said]>) (this.said[worktree] ??= {})[id] ??= { ...said, at: 0 }
    },

    /**
     * Ask the CLI for its models, where the project at `cwd` runs it (a remote one asks inside its environment), unless it
     * was lately; `opened`: somebody opens them. Quietly keeps the last list when the CLI is missing, signed out or slow.
     */
    refresh(agent: AgentId, cwd: string | null, opened = false): Promise<void> {
      // A provider's list is fixed (or the user's own): Claude Code would answer with Anthropic's.
      if (!cwd || isProvider(agent)) return Promise.resolve()
      return this._fetch(agent, cwd, opened)
    },

    /**
     * As `refresh`, with no project: this computer's CLI is asked in its home folder, for what holds in every project
     * (Settings, Ask Mango).
     */
    refreshHere(agent: AgentId, opened = false): Promise<void> {
      return isProvider(agent) ? Promise.resolve() : this._fetch(agent, '', opened)
    },

    /** `cwd`: '' for no project. */
    _fetch(agent: AgentId, cwd: string, opened: boolean): Promise<void> {
      const place = placeKey(cwd)
      // Fresh for this folder: what runs by default in another one says nothing about this one.
      const said = this.said[cwd]?.[agent]?.at ?? 0
      const asked = cwd ? Math.min(this.fetchedAt[place]?.[agent] ?? 0, said) : said
      if (Date.now() - asked < (opened ? OPENED_MS : FRESH_MS)) return Promise.resolve()
      return lookups.ask(`${place}\n${agent}`, cwd, async () => {
        const models = await listAgentModels(agent, cwd)
        if (!models?.length) return false
        const at = Date.now()
        // Without a project an older OpenCode lists no effort levels: such a list is better than none, and the next project asks again.
        // Codex's models are the account's, the same with a project and without.
        const whole = !!cwd || agent === 'codex'
        if (whole || !this.lists[place]?.[agent]?.length) {
          ;(this.lists[place] ??= {})[agent] = models.map(({ runs: _, defaultEffort: _e, ...m }) => tidy(m))
          ;(this.fetchedAt[place] ??= {})[agent] = whole ? at : 0
        }
        ;(this.said[cwd] ??= {})[agent] = {
          own: models.find(m => m.id === 'default'),
          efforts: Object.fromEntries(models.flatMap(m => (m.defaultEffort ? [[m.id, m.defaultEffort]] : []))),
          at,
        }
        this.persist()
        return true
      })
    },
  },
})

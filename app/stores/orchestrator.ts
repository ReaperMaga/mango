import { defineStore } from 'pinia'
import type { AgentId, Message, Thread } from '~/types/chat'
import type { Orchestration, OrchestrationNote, OrchestrationSettings, Persona, PersonaRole } from '~/types/orchestration'
import type { ChatRow } from '~/types/ipc'
import {
  CASTING, MAX_TEAM, clampParallel, clampRounds, demoOrchestration, newOrchestration, newPersona, normalizeOrchestration,
  parseTeam, pause as pauseRun, personaOf, repairPrompt, resume as resumeRun, settle, startRun, statsOf as statsOfRun,
  firstJobLead, systemPromptFor, teamPrompt, teamProblems, titleOf, type OrchestrationStats, type PersonaTemplate, type TeamProblem,
} from '~/utils/orchestration'
import { createControl, drive, drivenRuns, noteText, type Control, type DriveEnd, type TurnResult } from '~/utils/orchestrationEngine'
import { isBusy, useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { useWindows } from '~/stores/windows'
import { call } from '~/composables/useBackend'
import { notifyRun } from '~/composables/notify'
import { t } from '~/i18n'

/**
 * The Orchestrator: per project, a team of personas that builds software from a goal (`utils/orchestration.ts`
 * holds the logic and the state machine, `types/orchestration.ts` the record). This store keeps the runs, edits
 * drafts, and runs the engine: it sends each job's prompt into the persona's chat, waits for the turn, parses
 * the reply and applies it.
 *
 * What may change when:
 * - `draft`: everything (title, goal, settings, the team).
 * - `paused` and `failed`: the title, the settings (lowering `reviewRounds` closes phases that are then finished, see
 *   `settle`), and a persona's name, focus, brief, agent, model and effort. Not the goal (the plan was made for it)
 *   and not the team's make-up (roles, adding, removing): tasks and review rounds refer to its personas.
 * - `running` and `done`: the title only.
 */

/** What `update` takes. */
export type OrchestrationPatch = Partial<Pick<Orchestration, 'title' | 'goal'>> & { settings?: Partial<OrchestrationSettings> }

/** What a persona edit takes. `role` only while a draft. */
export type PersonaPatch = Partial<Pick<Persona, 'name' | 'role' | 'focus' | 'brief' | 'agent' | 'model' | 'effort'>>

const editable = (o: Orchestration) => o.status === 'draft' || o.status === 'paused' || o.status === 'failed'

/** What `generateTeam` takes. `merge`: `replace` the team (the default), or `add` the generated personas to it (its lead stays the one). */
export interface GenerateTeamOptions {
  description: string
  count: number
  agent: AgentId
  model: string
  effort?: string | null
  merge?: 'replace' | 'add'
}

/*
 * The engine's state in this window (not reactive, not saved): each driven run's Pause/Stop control and the chats whose
 * job turn has started. `drivenRuns` (utils/orchestrationEngine.ts) lists the runs driven here.
 *
 * Windows (`stores/windows.ts`): every window reads every run, but a run is driven and saved only by the window that
 * owns its project (`mayWrite`), and its project cannot move to another window while it is driven (its chats count
 * as busy, `threads.isBusyChat`), so two windows never drive one run and a window never overwrites one being driven
 * elsewhere. Start, Resume and team generation read the saved runs again first (`load`: a newer saved copy wins).
 */
const controls = new Map<string, Control>()
const startedChats = new Map<string, Set<string>>()
/** The "Team setup" chat whose turn is writing a run's team now. */
const casting = new Map<string, string>()

/*
 * Saving (`orchestrations_save`, a table in the chat history's SQLite file): debounced and incremental, as chats are
 * (`utils/chatHistory.ts`). `saved` is each run's JSON as last read or written; only runs whose JSON differs go out.
 */
const SAVE_MS = 400
const saved = new Map<string, string>()
const dirty = new Set<string>()
/** Runs deleted in this window: only those rows are deleted. */
const removed = new Set<string>()
let sweep = false
let timer: ReturnType<typeof setTimeout> | null = null
let queue: Promise<void> = Promise.resolve()
let reported = false
let listening = false

/** This window may drive and save the run: it owns the run's project (`utils/windows.ts`). */
const mayWrite = (o: Orchestration) => useWindows().owns({ projectPath: o.projectPath, rootId: `run:${o.id}` })

export const useOrchestrator = defineStore('orchestrator', {
  state: () => ({
    runs: [] as Orchestration[],
    /** Run ids whose team is being generated (`generateTeam`). */
    generating: {} as Record<string, boolean>,
    /** Run ids asked to pause: no new job starts, and the run is paused once the turns still going have ended. */
    pausing: {} as Record<string, boolean>,
    /** Why the last `generateTeam` of a run failed, in the person's language; cleared when another starts. */
    generateError: {} as Record<string, string>,
    loaded: false,
  }),

  getters: {
    byId: s => (id: string | null | undefined): Orchestration | null => s.runs.find(o => o.id === id) ?? null,
    /** A project's runs that are not archived, newest first. */
    forProject: s => (path: string): Orchestration[] =>
      s.runs.filter(o => o.projectPath === path && !o.archived).sort((a, b) => b.createdAt - a.createdAt),
    /** The run a project shows: its newest that is not archived. */
    current(): (path: string) => Orchestration | null {
      return path => this.forProject(path)[0] ?? null
    },
    archivedFor: s => (path: string): Orchestration[] =>
      s.runs.filter(o => o.projectPath === path && o.archived).sort((a, b) => b.createdAt - a.createdAt),
    /** The project has the Orchestrator on: a run that is not archived. */
    isOn(): (path: string) => boolean {
      return path => !!this.current(path)
    },
    /** The team's chats that exist, in the team's order. */
    chatsOf(): (id: string) => Thread[] {
      return (id) => {
        const o = this.byId(id)
        if (!o) return []
        const threads = useThreads()
        return o.personas
          .map(p => threads.byId(o.chats[p.id]) ?? threads.threads.find(t => t.team?.run === o.id && t.team.persona === p.id) ?? null)
          .filter((t): t is Thread => !!t)
      }
    },
    statsOf(): (id: string) => OrchestrationStats | null {
      return (id) => {
        const o = this.byId(id)
        return o ? statsOfRun(o, this.chatsOf(id)) : null
      }
    },
    problemsOf(): (id: string) => TeamProblem[] {
      return (id) => {
        const o = this.byId(id)
        return o ? teamProblems(o) : []
      }
    },
    /** The run's note (why it paused or failed) in the person's language, or null when it has none. */
    noteOf(): (id: string) => string | null {
      return (id) => {
        const o = this.byId(id)
        if (!o?.note) return null
        const c = o.noteCode
        if (!c) return o.note
        const persona = personaOf(o, c.persona)?.name || t('orchestrator.engine.someone')
        switch (c.code) {
          case 'turnError': return c.detail
            ? t('orchestrator.engine.notes.turnError', { persona, detail: c.detail.replace(/\.$/, '') })
            : t('orchestrator.engine.notes.turnErrorPlain', { persona })
          case 'turnStopped': return t('orchestrator.engine.notes.turnStopped', { persona })
          case 'unreadable': return t('orchestrator.engine.notes.unreadable', { persona, tag: c.tag ?? '' })
          default: return t(`orchestrator.engine.notes.${c.code}`)
        }
      }
    },
    /** A team chat's standing instructions for its agent (`systemPromptFor`), '' for any other chat. */
    teamSystemPrompt(): (threadId: string) => string {
      return (threadId) => {
        const team = useThreads().byId(threadId)?.team
        const o = team ? this.byId(team.run) : null
        const p = o ? personaOf(o, team!.persona) : undefined
        return o && p ? systemPromptFor(o, p) : ''
      }
    },
    /** The run and persona a chat belongs to, or null. */
    runOfChat(): (threadId: string) => { run: Orchestration; persona: Persona } | null {
      return (threadId) => {
        const team = useThreads().byId(threadId)?.team
        const run = team ? this.byId(team.run) : this.runs.find(o => Object.values(o.chats).includes(threadId)) ?? null
        if (!run) return null
        const personaId = team?.persona ?? Object.keys(run.chats).find(k => run.chats[k] === threadId)
        const persona = run.personas.find(p => p.id === personaId)
        return persona ? { run, persona } : null
      }
    },
  },

  actions: {
    /** Turns the Orchestrator on for a project: its current run, or a new draft. */
    enable(projectPath: string): Orchestration {
      return this.current(projectPath) ?? this.newRun(projectPath)
    },

    /**
     * A project shows one run: before another takes its place, the ones in view are put away (archived; a draft
     * nobody wrote in is dropped). A run that is working cannot be put away: it is returned, and stays the one shown.
     */
    _shelve(projectPath: string): Orchestration | null {
      const open = this.runs.filter(o => o.projectPath === projectPath && !o.archived)
      const working = open.find(o => o.status === 'running' || drivenRuns.has(o.id) || this.generating[o.id])
      if (working) return working
      for (const o of open) {
        if (o.status === 'draft' && !o.goal.trim() && !o.title.trim() && !Object.keys(o.chats).length) this.remove(o.id)
        else this.archive(o.id)
      }
      return null
    },

    /** A new draft for the project (with only the lead), on the project's chat defaults and mode. */
    newRun(projectPath: string): Orchestration {
      const working = this._shelve(projectPath)
      if (working) return working
      const defaults = useThreads().defaultsFor(projectPath)
      const ws = useWorkspace()
      const mode = ws.projectPrefs[projectPath]?.mode ?? ws.defaultMode
      const o = newOrchestration(projectPath, { agent: defaults.agent, model: defaults.model, effort: defaults.effort, mode })
      this.runs.push(o)
      this.persist(o.id)
      return this.byId(o.id) ?? o
    },

    /** Title, goal and settings, as far as the run's status allows (see the top of the file). False when nothing could change. */
    update(id: string, patch: OrchestrationPatch): boolean {
      const o = this.byId(id)
      if (!o) return false
      let changed = false
      if (patch.title !== undefined) { o.title = patch.title.slice(0, 200); changed = true }
      if (patch.goal !== undefined && o.status === 'draft') { o.goal = patch.goal; changed = true }
      if (patch.settings && editable(o)) {
        const s = patch.settings
        if (s.mode !== undefined) o.settings.mode = s.mode
        if (s.reviewRounds !== undefined) o.settings.reviewRounds = clampRounds(s.reviewRounds)
        if (s.parallel !== undefined) o.settings.parallel = clampParallel(s.parallel)
        if (s.commit !== undefined) o.settings.commit = s.commit
        if (o.status !== 'draft') settle(o)
        changed = true
      }
      if (!changed) return false
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /** Adds a persona (drafts only), optionally from a template. The second lead is refused: a team has one. */
    addPersona(id: string, role: PersonaRole, template?: string | PersonaTemplate): Persona | null {
      const o = this.byId(id)
      if (!o || o.status !== 'draft') return null
      if (role === 'lead' && o.personas.some(p => p.role === 'lead')) return null
      const lead = o.personas.find(p => p.role === 'lead')
      const defaults = lead ?? useThreads().defaultsFor(o.projectPath)
      const p = newPersona(role, { agent: defaults.agent, model: defaults.model, effort: defaults.effort }, template)
      o.personas.push(p)
      o.updatedAt = Date.now()
      this.persist(id)
      return o.personas[o.personas.length - 1] ?? p
    },

    /** Edits a persona. The role changes only in a draft; nothing changes while running or done. */
    updatePersona(id: string, personaId: string, patch: PersonaPatch): boolean {
      const o = this.byId(id)
      const p = o?.personas.find(x => x.id === personaId)
      if (!o || !p || !editable(o)) return false
      const { role, ...rest } = patch
      if (role !== undefined && o.status === 'draft') p.role = role
      Object.assign(p, rest)
      // Edited by hand: the interface stops translating the template's name and focus.
      if (patch.name !== undefined || patch.focus !== undefined) delete p.template
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /** Removes a persona (drafts only). */
    removePersona(id: string, personaId: string): boolean {
      const o = this.byId(id)
      if (!o || o.status !== 'draft') return false
      const at = o.personas.findIndex(p => p.id === personaId)
      if (at < 0) return false
      o.personas.splice(at, 1)
      delete o.chats[personaId]
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /** Moves a persona to `index` in the team's order (any status: the order is only how it is shown and listed). */
    movePersona(id: string, personaId: string, index: number) {
      const o = this.byId(id)
      if (!o) return
      const from = o.personas.findIndex(p => p.id === personaId)
      if (from < 0) return
      const [p] = o.personas.splice(from, 1)
      o.personas.splice(Math.max(0, Math.min(o.personas.length, index)), 0, p!)
      o.updatedAt = Date.now()
      this.persist(id)
    },

    /** Replaces the whole team (drafts only): a generated one, or a template team. */
    setTeam(id: string, personas: Persona[]): boolean {
      const o = this.byId(id)
      if (!o || o.status !== 'draft') return false
      o.personas = personas
      o.chats = {}
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /** Puts a run away (not while it runs). Its chats stay as they are. */
    archive(id: string): boolean {
      const o = this.byId(id)
      if (!o || o.status === 'running') return false
      o.archived = true
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    unarchive(id: string) {
      const o = this.byId(id)
      if (!o) return
      delete o.archived
      o.updatedAt = Date.now()
      this.persist(id)
    },

    /** Deletes a run for good (not while it runs). `removeChats`: its team's chats go too. */
    remove(id: string, opts: { removeChats?: boolean } = {}): boolean {
      const at = this.runs.findIndex(o => o.id === id)
      const o = this.runs[at]
      if (!o || o.status === 'running' || drivenRuns.has(id) || this.generating[id]) return false
      // The team's chats: deleted with it, or kept as ordinary chats. One the person is busy in is kept.
      const threads = useThreads()
      const ids = new Set([...Object.values(o.chats), ...threads.threads.filter(x => x.team?.run === id).map(x => x.id)])
      for (const chatId of ids) {
        const chat = threads.byId(chatId)
        if (!chat || (chat.team && chat.team.run !== id)) continue
        if (opts.removeChats && !isBusy(chat)) threads.remove(chatId)
        else if (chat.team) { delete chat.team; threads.persist(chatId) }
      }
      this.runs.splice(at, 1)
      delete this.generating[id]
      delete this.generateError[id]
      delete this.pausing[id]
      removed.add(id)
      this.persist(id)
      return true
    },

    /** The browser preview's sample: a run in the middle of its third phase. */
    loadDemo(projectPath: string): Orchestration {
      const working = this._shelve(projectPath)
      if (working) return working
      const now = Date.now()
      const o = demoOrchestration(projectPath, now)
      o.id = `o-demo-${now.toString(36)}`
      // Shown, not run: it waits paused until the person resumes it (in the preview, the simulated team goes on).
      pauseRun(o, undefined, now)
      // Each persona's chat, simulated, with the jobs it did so far.
      const threads = useThreads()
      o.chats = {}
      for (const p of o.personas) {
        const chat = threads.createTeamChat(projectPath, { run: o.id, persona: p.id, title: p.name, agent: p.agent, model: p.model, effort: p.effort ?? null, mode: o.settings.mode })
        chat.simulated = true
        chat.messages.push(...demoMessages(o, p, now))
        chat.updatedAt = chat.messages.at(-1)?.createdAt ?? now
        threads.persist(chat.id)
        o.chats[p.id] = chat.id
      }
      this.runs.push(o)
      this.persist(o.id)
      return this.byId(o.id) ?? o
    },

    // ------------------------------------------------------------------------------------------------
    // The engine's part: loading and saving, generating a team, and driving runs (`utils/orchestrationEngine.ts`).

    /**
     * Reads the saved runs (through `normalizeOrchestration`, so a run saved as running comes back paused) and starts
     * saving. Read again later (Start, Resume, generating), a saved copy newer than the one here replaces it, unless
     * this window drives that run.
     */
    async load() {
      let rows: string[] = []
      try {
        rows = await call('orchestrations_load', {})
      } catch (e) {
        console.error('Mango could not read the orchestrations:', e)
      }
      for (const json of rows) {
        let o: Orchestration | null = null
        try { o = normalizeOrchestration(JSON.parse(json)) } catch { /* a damaged row is skipped */ }
        if (!o || removed.has(o.id)) continue
        const at = this.runs.findIndex(x => x.id === o.id)
        if (at >= 0 && (drivenRuns.has(o.id) || this.runs[at]!.updatedAt >= o.updatedAt)) continue
        if (at >= 0) this.runs[at] = o
        else this.runs.push(o)
        // As read: a run that loading changed (one that was running) is saved again by the window that owns it.
        saved.set(o.id, json)
        dirty.add(o.id)
      }
      if (!listening && typeof window !== 'undefined') {
        listening = true
        // Closing or reloading: send what is pending.
        window.addEventListener('beforeunload', () => { void this._flush() })
        document.addEventListener('visibilitychange', () => { if (document.hidden) void this._flush() })
      }
      this.loaded = true
      this._schedule()
    },

    /** Saves one run (`id`) or all of them (none given: also how removals reach the disk). */
    persist(id?: string) {
      if (id) dirty.add(id)
      else sweep = true
      this._schedule()
    },

    _schedule() {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => { void this._flush() }, SAVE_MS)
    },

    /** Saves what is pending now (nothing before the saved runs were read: a save must not overwrite them). */
    _flush(): Promise<void> {
      if (timer) { clearTimeout(timer); timer = null }
      if (!this.loaded) return queue
      const ids = sweep ? new Set([...this.runs.map(o => o.id), ...removed]) : new Set(dirty)
      for (const id of ids) dirty.delete(id)
      sweep = false
      const upsert: ChatRow[] = []
      const remove: string[] = []
      for (const id of ids) {
        const o = this.byId(id)
        if (!o) {
          if (removed.has(id)) { remove.push(id); saved.delete(id) }
          continue
        }
        if (!mayWrite(o)) continue
        const data = JSON.stringify(o)
        if (saved.get(id) === data) continue
        upsert.push({ id, projectPath: o.projectPath, updatedAt: o.updatedAt, data })
        saved.set(id, data)
      }
      if (!upsert.length && !remove.length) return queue
      queue = queue.then(() => call('orchestrations_save', { upsert, remove }).then(
        () => { for (const id of remove) removed.delete(id) },
        (e) => {
          // Sent again with the next save.
          for (const r of upsert) { saved.delete(r.id); dirty.add(r.id) }
          for (const id of remove) dirty.add(id)
          if (!reported) { reported = true; console.error('Mango could not save the orchestrations:', e) }
        },
      ))
      return queue
    },

    /**
     * Has an agent write a team for the user's description (`teamPrompt`, `parseTeam`, one repair ask) in the run's
     * "Team setup" chat (persona id `casting`, so the person can read what was asked and answered), then replaces the
     * team with it or adds it (`opts.merge`; the team keeps exactly one lead, and at most `MAX_TEAM`). While it runs,
     * `generating[id]` is true. False when it failed, with the reason in `generateError[id]` (nothing changed then).
     */
    async generateTeam(id: string, opts: GenerateTeamOptions): Promise<boolean> {
      if (this.generating[id]) return false
      await this.load()
      const o = this.byId(id)
      if (!o) return false
      const failWith = (reason: string) => { this.generateError[id] = reason; return false }
      if (o.status !== 'draft' || !mayWrite(o)) return failWith(t('orchestrator.engine.generate.notDraft'))
      if (opts.merge === 'add' && o.personas.length >= MAX_TEAM) return failWith(t('orchestrator.engine.generate.full'))
      delete this.generateError[id]
      this.generating[id] = true
      try {
        const threads = useThreads()
        const want = { title: t('orchestrator.engine.castingTitle'), agent: opts.agent, model: opts.model, effort: opts.effort ?? null, mode: 'ask' as const }
        let chat = threads.byId(o.chats[CASTING])
        if (chat?.team?.run !== o.id) chat = null
        if (!chat) chat = threads.createTeamChat(o.projectPath, { run: o.id, persona: CASTING, ...want })
        else threads.syncTeamChat(chat.id, want)
        o.chats[CASTING] = chat.id
        this.persist(id)
        const chatId = chat.id
        const ask = async (prompt: string) => {
          try {
            return await threads.runJob(chatId, prompt, { onStart: () => casting.set(id, chatId) })
          } finally {
            casting.delete(id)
          }
        }
        const defaults = { agent: opts.agent, model: opts.model, effort: opts.effort ?? null }
        const read = (r: TurnResult) => parseTeam(r.text, defaults) ?? (r.full ? parseTeam(r.full, defaults) : null)
        const failed = (r: TurnResult) => failWith(r.status === 'stopped'
          ? t('orchestrator.engine.generate.stopped')
          : r.error ? t('orchestrator.engine.generate.failed', { detail: r.error }) : t('orchestrator.engine.generate.failedPlain'))
        let r = await ask(teamPrompt(opts.description, opts.count))
        if (r.status !== 'done') return failed(r)
        let team = read(r)
        if (!team) {
          r = await ask(repairPrompt('mango-team'))
          if (r.status !== 'done') return failed(r)
          team = read(r)
        }
        if (!team) return failWith(t('orchestrator.engine.generate.unreadable'))
        const now = this.byId(id)
        if (!now || now.status !== 'draft') return failWith(t('orchestrator.engine.generate.notDraft'))
        if (opts.merge === 'add') {
          const names = new Set(now.personas.map(p => p.name.trim().toLowerCase()))
          const room = Math.max(0, MAX_TEAM - now.personas.length)
          const added = team.filter(p => p.role !== 'lead' || now.personas.every(x => x.role !== 'lead')).slice(0, room)
          for (const p of added) {
            let name = p.name
            for (let n = 2; names.has(name.trim().toLowerCase()); n++) name = `${p.name} ${n}`
            names.add(name.trim().toLowerCase())
            now.personas.push({ ...p, name })
          }
          now.updatedAt = Date.now()
          this.persist(id)
        } else {
          this.setTeam(id, team)
          // The setup chat stays the run's.
          now.chats[CASTING] = chatId
          this.persist(id)
        }
        return true
      } finally {
        delete this.generating[id]
      }
    },

    /**
     * Starts a draft that has no `teamProblems` (anything else is refused, unchanged). Resolves once it runs: the team
     * works in the background, and the run's status says how it goes.
     */
    async start(id: string) {
      await this.load()
      const o = this.byId(id)
      if (!o || o.status !== 'draft' || teamProblems(o).length || drivenRuns.has(id) || this.generating[id] || !mayWrite(o)) return
      startRun(o)
      this.persist(id)
      void this._drive(id)
    },

    /**
     * Asks the run to pause: nothing new starts, the turns still going finish and their results count, then it is
     * paused (`pausing[id]` meanwhile).
     */
    async pause(id: string) {
      const o = this.byId(id)
      if (!o) return
      const control = controls.get(id)
      if (control) {
        this.pausing[id] = true
        control.pause()
        return
      }
      // Saved as running but driven nowhere here (cannot normally be): just pause it.
      if (o.status === 'running' && mayWrite(o)) {
        pauseRun(o)
        this.persist(id)
      }
    },

    /** Goes on from the record (`resume`, then the same loop as `start`), after a pause, a stop, a failure or a restart. */
    async resume(id: string) {
      await this.load()
      const o = this.byId(id)
      if (!o || (o.status !== 'paused' && o.status !== 'failed') || drivenRuns.has(id) || !mayWrite(o)) return
      resumeRun(o)
      this.persist(id)
      void this._drive(id)
    },

    /** The person stops the run: its turns end now, their results are dropped, and it pauses, marked as stopped. */
    async stop(id: string) {
      const threads = useThreads()
      // Writing a team stops too.
      const writing = casting.get(id)
      if (writing) threads.stop(writing)
      const o = this.byId(id)
      if (!o) return
      const control = controls.get(id)
      if (control) {
        control.stop()
        for (const chatId of startedChats.get(id) ?? []) threads.stop(chatId)
        return
      }
      if (o.status === 'running' && mayWrite(o)) {
        const code: OrchestrationNote = { code: 'stopped' }
        pauseRun(o, noteText(code, () => ''), Date.now(), true, code)
        this.persist(id)
      }
    },

    /** Drives a running run in this window until it is done, paused or failed, then tells the person when it was not them. */
    async _drive(id: string) {
      const o = this.byId(id)
      if (!o || o.status !== 'running' || drivenRuns.has(id)) return
      const control = createControl()
      const started = new Set<string>()
      controls.set(id, control)
      startedChats.set(id, started)
      drivenRuns.add(id)
      let end: DriveEnd
      try {
        end = await drive(o, {
          control,
          save: () => this.persist(id),
          runTurn: (persona, prompt) => this._turn(id, persona, prompt, control, started),
        })
      } catch (e) {
        // The engine itself never throws; this is the last line.
        console.error('The Orchestrator stopped on an error:', e)
        if (o.status === 'running') pauseRun(o, `Mango hit an error: ${e instanceof Error ? e.message : String(e)}`)
        end = { kind: 'paused', by: 'engine' }
      } finally {
        controls.delete(id)
        startedChats.delete(id)
        drivenRuns.delete(id)
        delete this.pausing[id]
        this.persist(id)
      }
      try {
        const title = titleOf(o) || 'Mango'
        if (end.kind === 'done') notifyRun('done', title)
        else if (end.kind === 'failed') notifyRun('failed', title, this.noteOf(id) ?? undefined)
        else if (end.kind === 'paused' && end.by === 'engine') notifyRun('paused', title, this.noteOf(id) ?? undefined)
      } catch { /* a notification never breaks a run */ }
    },

    /** One turn of a run's job in the persona's chat (made on first need, following the persona). */
    async _turn(runId: string, personaId: string, prompt: string, control: Control, started: Set<string>): Promise<TurnResult> {
      const o = this.byId(runId)
      const p = o ? personaOf(o, personaId) : undefined
      if (!o || !p) return { status: 'error', text: '', error: 'This persona is no longer in the team' }
      const chat = this._chatFor(o, p)
      // A conversation that starts here gets what its standing instructions had to cut (a long brief or goal).
      const lead = chat.sessionId ? '' : firstJobLead(o, p)
      if (lead) prompt = `${lead}\n\n${prompt}`
      try {
        return await useThreads().runJob(chat.id, prompt, { cancelled: () => control.stopping, onStart: () => started.add(chat.id) })
      } finally {
        started.delete(chat.id)
      }
    },

    /**
     * The persona's chat in the run: the one it has, else a new one (also when the person deleted it). It follows the
     * persona's name, agent, model and effort and the run's mode (edited while paused).
     */
    _chatFor(o: Orchestration, p: Persona): Thread {
      const threads = useThreads()
      let chat = threads.byId(o.chats[p.id])
      if (chat?.team?.run !== o.id || chat.team.persona !== p.id) chat = null
      chat ??= threads.threads.find(x => x.team?.run === o.id && x.team.persona === p.id) ?? null
      const want = { title: p.name, agent: p.agent, model: p.model, effort: p.effort ?? null, mode: o.settings.mode }
      if (!chat) chat = threads.createTeamChat(o.projectPath, { run: o.id, persona: p.id, ...want })
      else threads.syncTeamChat(chat.id, want)
      if (o.chats[p.id] !== chat.id) {
        o.chats[p.id] = chat.id
        this.persist(o.id)
      }
      return chat
    },
  },
})

/** The demo's chats: each persona's jobs so far, as Mango sent them and the simulated persona answered. */
function demoMessages(o: Orchestration, p: Persona, now: number): Message[] {
  const out: Message[] = []
  let at = (o.startedAt ?? now) + 60_000
  const turn = (ask: string, reply: string, minutes: number) => {
    out.push({ id: `m-${o.id}-${p.id}-${out.length}`, role: 'user', parts: [{ type: 'text', text: ask }], createdAt: at, fromAgent: true })
    at += minutes * 60_000
    out.push({
      id: `m-${o.id}-${p.id}-${out.length}`, role: 'agent', createdAt: at, outcome: 'done', elapsedMs: minutes * 60_000,
      parts: [{ type: 'text', text: reply }],
      usage: { input: 40_000 + 9_000 * minutes, output: 1_200 + 300 * minutes, costUsd: Math.round((0.12 + 0.05 * minutes) * 100) / 100 },
    })
    at += 60_000
  }
  const n = o.phases.length
  o.phases.forEach((ph, i) => {
    const head = `Phase ${i + 1} of ${n}: ${ph.title}\nGoal of the phase: ${ph.goal}`
    if (p.role === 'lead') {
      if (i === 0) turn('Plan the work for the team\'s goal.', `Five phases, each leaving the app working.\n\n${o.phases.map((x, k) => `${k + 1}. ${x.title}`).join('\n')}`, 4)
      if (ph.tasks?.length) turn(`${head}\n\nSplit this phase into tasks for the workers.`, ph.tasks.map(x => `- ${personaOf(o, x.persona)?.name}: ${x.title}`).join('\n'), 2)
      if (ph.summary) turn(`${head}\n\nThe workers finished their tasks. Check their work, integrate it and finish the phase.`, ph.summary, 18)
      for (const r of ph.rounds) if (r.fixed) turn(`The reviewers asked for changes in phase ${i + 1} of ${n}: ${ph.title}`, r.fixed, 12)
    } else if (p.role === 'worker') {
      for (const task of ph.tasks ?? []) {
        if (task.persona !== p.id || !task.report) continue
        turn(`${head}\n\nYour task: ${task.title}\n${task.brief}`, task.report, 22)
      }
    } else {
      ph.rounds.forEach((r, k) => {
        const v = r.reviews.find(x => x.persona === p.id)
        if (!v) return
        const findings = v.findings.map(f => `- **${f.severity}**: ${f.title}${f.where ? ` (\`${f.where}\`)` : ''}`).join('\n')
        turn(`Review phase ${i + 1} of ${n}: ${ph.title}${k ? `\n\nThis is round ${k + 1}.` : ''}`, `${v.summary}${findings ? `\n\n${findings}` : ''}`, 6)
      })
    }
  })
  // Never in the future: the demo's run started hours ago.
  return out.every(m => m.createdAt <= now) ? out : out.map(m => ({ ...m, createdAt: Math.min(m.createdAt, now) }))
}

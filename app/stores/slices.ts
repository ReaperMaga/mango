/**
 * The Orchestrator's runs of slices (`types/slices.ts`) on this computer: saving them, mirroring a remote project's into its
 * environment, driving local ones (`slices/engine.ts`) and handing remote ones to the coordinator there. The runs of the
 * lead, worker and reviewer team are `stores/orchestrator.ts`: same table, same shared folder, and each leaves the other's alone.
 *
 * What can go wrong is in plain modules, tested in Node: `sliceSaves.ts` (the table), `sliceEngines.ts` (one engine for a run),
 * `sliceDriver.ts` (turns and the disk), `sliceHeld.ts` (runs a coordinator has). This file wires them to the rest of Mango.
 *
 * What holds:
 * - The record of a run driven here is changed in place, never replaced.
 * - A run in `held` belongs to the coordinator in its environment: here it is only read, and what the person does is sent.
 * - Whatever is awaited can change a run, so every decision is made after the last wait.
 */

import { toRaw, watch } from 'vue'
import type { DiskOps, Look, TurnJob } from '~/slices/contract'
import { LIMITS } from '~/slices/contract'
import { act as applyAction, pauseRun, resumeRun, startRun } from '~/slices/apply'
import { newRun, refusedIn, restoreRun, settingsOf, touch } from '~/slices/record'
import { needsOf } from '~/slices/view'
import { simulatedDriver, type SimulatedJob } from '~/slices/simulated'
import { notifyNeed, notifySlices } from '~/composables/notify'
import { call, isTauri } from '~/composables/useBackend'
import { t } from '~/i18n'
import { releaseAgents } from '~/agents'
import { useAgentCalls } from '~/stores/agentCalls'
import { useFiles } from '~/stores/files'
import { useGit } from '~/stores/git'
import { useModels } from '~/stores/models'
import { useOrchestrator } from '~/stores/orchestrator'
import { useProviders } from '~/stores/providers'
import { isBusy, useThreads } from '~/stores/threads'
import { useWindows } from '~/stores/windows'
import { useWorkspace } from '~/stores/workspace'
import { AGENTS, cliOf, isProvider, type AgentId, type Attachment, type ProviderId, type Thread } from '~/types/chat'
import type { CoordinatorCheck } from '~/types/ipc'
import type { RunSource } from '~/types/orchestrationSource'
import type { Choice, RunAction, SliceRun, SliceSettings } from '~/types/slices'
import { makeThumb } from '~/utils/attachments'
import { canDelegate, sliceDraft } from '~/utils/chatOrchestrator'
import { blankDraft } from '~/utils/currentRun'
import { isEnvPath, parseEnvPath } from '~/utils/envPath'
import { cleanExcerpt, normalizeSource } from '~/utils/orchestrationSource'
import { drivenRuns } from '~/utils/orchestrationEngine'
import { attachRemoteSlices, flushDriver, noteRunsSaved, syncRunsOf } from '~/utils/remoteRuns'
import { readSavedRuns } from '~/utils/savedRuns'
import { simulatedReplies } from '~/utils/simulatedReplies'
import type { DemoState } from '~/utils/sliceDemo'
import { sleepFor, windowDriver, type Chats } from '~/utils/sliceDriver'
import { createEngines } from '~/utils/sliceEngines'
import { createHeld } from '~/utils/sliceHeld'
import { actionText, chatPart, isBlank, isUnfinished, mainBranch, reviewerFor, type ChatPart } from '~/utils/sliceRules'
import { createSaves } from '~/utils/sliceSaves'

/** What a draft can be given. */
export interface DraftPatch {
  title?: string
  goal?: string
  attachments?: Attachment[]
  /** Null: the draft is no longer about it, nor about what its chat had said. */
  source?: RunSource | null
  chatContext?: string
  settings?: Partial<SliceSettings>
}

type Busy = 'starting' | 'pausing' | 'stopping' | 'sending'

/** A run Mango closed on goes on by itself this long after the start, once the window has settled. */
const GO_ON_MS = 5000
/** A hand-over does not wait longer than this for this computer's disk. */
const DISK_MS = 20_000
/** How often to look whether a coordinator that was told to stop has let go of its run, a second apart. */
const LEAVES = 15
/** Files that are in an environment already (`attachment_put_remote`) lie here. */
const THERE = '/.local/share/mango/attachments/'

/** A run that comes to rest for the person says so itself, a moment after the slice it rests for. */
const TELL_MS = 3000

/** Being handed to the coordinator: the copy sent names it as the driver. */
const handing = new Set<string>()
/** Start, Resume or an action that hands a run over: one at a time for each run. */
const starts = new Map<string, Promise<unknown>>()
/** Resume was asked for while its coordinator still paused it. */
const goOnAfter = new Set<string>()
/** The standing instructions of a chat's next turns (`TurnJob.system`). */
const systems = new Map<string, string>()
/** What looks brought, by project: `looks` is made from both, and from what the draft uses now. */
const folders = new Map<string, Look & { error?: string }>()
const checks = new Map<string, CoordinatorCheck>()
/** Messages on their way to a coordinator, by run. */
const sending = new Map<string, number>()
const held = createHeld()
/** What of each run is known to need the person: only what comes up while it is looked after is news. */
const known = new Map<string, Set<string>>()
let attached = false
let watching = false

const uid = (p: string) => `${p}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`
const messageOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).trim() || '?'
/** Somebody's reason inside a sentence of Mango's. */
const reason = (e: unknown): string => messageOf(e).replace(/[^.!?]$/, '$&.')
const owns = (run: SliceRun): boolean => useWindows().owns({ projectPath: run.projectPath, rootId: `run:${run.id}` })
const remote = (run: SliceRun): boolean => isEnvPath(run.projectPath)
const cloned = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const agentsOf = (run: SliceRun): AgentId[] => [...new Set([run.settings.builder, run.settings.reviewer, run.settings.planner].flatMap(c => (c ? [c.agent] : [])))]
/** The run as its environment has it, or as it is here: never with something only shown on top. */
const copyOf = (id: string): SliceRun | undefined => held.copy(id) ?? useSlices().byId(id)

const saves = createSaves({
  run: copyOf,
  owns,
  held: id => !!useSlices().held[id],
  write: (upsert, remove) => call('orchestrations_save', { upsert, remove }),
  saved: (changed, removed) => noteRunsSaved(changed.filter(r => !isBlank(r)), removed),
  trouble(id, detail) {
    const { trouble } = useSlices()
    if (detail === null) delete trouble[id]
    else trouble[id] = t('sliceStore.notSaved', { detail: reason(detail) })
  },
  later(ms, work) {
    const timer = setTimeout(work, ms)
    return () => clearTimeout(timer)
  },
})

const engines = createEngines({
  run: id => useSlices().byId(id),
  mine: run => owns(run) && !remote(run) && !saves.removed(run.id),
  driver: run => driverFor(run),
  now: () => Date.now(),
  save: changed,
  driving(id, on) {
    if (on) drivenRuns.add(id)
    else drivenRuns.delete(id)
    delete useSlices().busy[id]
  },
  ended(run) {
    if (run.status !== 'paused' || run.rest?.reason === 'gone') notifySlices(run)
  },
})

/** A run changed that is driven here. */
function changed(id: string): void {
  saves.mark(id)
  noteNeeds(id)
}

/** A slice that waits for the person while the others go on: said once, by the window that has the project. */
function noteNeeds(id: string): void {
  const run = useSlices().byId(id)
  if (!run) return void known.delete(id)
  const wants = (r: SliceRun) => needsOf(r).filter(n => !n.quiet)
  const before = known.get(id)
  known.set(id, new Set(wants(run).map(n => n.key)))
  const news = before && wants(run).filter(n => !before.has(n.key)).map(n => n.key)
  if (!news?.length || run.status !== 'running') return
  setTimeout(() => {
    const now = useSlices().byId(id)
    const need = now?.status === 'running' && owns(now) ? wants(now).find(n => news.includes(n.key)) : undefined
    if (now && need) notifyNeed(now, need)
  }, TELL_MS)
}

/** The chats of a run driven here (`Chats` in `utils/sliceDriver.ts`). */
function chatsOf(run: SliceRun): Chats {
  const threads = useThreads()
  const mine = (): Thread[] => threads.threads.filter(x => x.team?.run === run.id)
  const at = (id: string): Thread => {
    const chat = threads.byId(id)
    if (!chat) throw new Error('Its chat was deleted.')
    return chat
  }
  return {
    open(job) {
      const { agent, model, effort } = job.choice
      const want = { title: job.title, agent, model, effort, mode: job.mode }
      const known = threads.byId(run.chats[job.who])
      let chat = known?.team?.run === run.id && known.team.persona === job.who ? known : mine().find(x => x.team!.persona === job.who)
      if (chat) threads.syncTeamChat(chat.id, want)
      else chat = threads.createTeamChat(run.projectPath, { run: run.id, persona: job.who, ...want })
      if (run.chats[job.who] !== chat.id) {
        run.chats[job.who] = chat.id
        touch(run, Date.now())
        saves.mark(run.id)
      }
      if ('reply' in job) simulatedReplies.set(chat.id, job as SimulatedJob)
      return chat.id
    },
    busy: id => isBusy(at(id)),
    folder: id => at(id).worktree || run.projectPath,
    async move(id, path, branch) {
      threads.startFreshConversation(id, '')
      await threads.moveToWorktree(id, path, branch)
    },
    instruct: (id, system) => { systems.set(id, system) },
    show: (id, note) => threads.showWords(id, note),
    run: (id, prompt, { fresh, ...turn }) => threads.runJob(id, prompt, { ...turn, afterStop: true, ...(fresh ? { fresh: '' } : {}) }),
    steer: (id, prompt, note) => threads.steerTurn(id, prompt, note),
    stop: id => threads.stop(id),
    async release(gone) {
      const ids = new Set(mine().filter(x => x.worktree && gone.includes(x.worktree)).map(x => x.id))
      await releaseAgents(p => ids.has(p.chat))
    },
    folders: () => [...new Set(mine().flatMap(x => (x.worktree ? [x.worktree] : [])))],
    forget: folder => threads.forgetWorktree(run.projectPath, folder),
  }
}

function driverFor(run: SliceRun) {
  const path = run.projectPath
  const save = () => changed(run.id)
  const checkpoint = () => saves.checkpoint(run.id)
  const driver = windowDriver(run, {
    chats: chatsOf(run),
    mine: () => useSlices().byId(run.id) === run && owns(run),
    call: (id, request) => call('slice_op', { path, id, request }),
    cancel: (id) => { void call('slice_op_cancel', { id }).catch(() => {}) },
    around: (paths, work) => useFiles().aroundChange(paths, work),
    refresh: () => { void useGit().refresh(path) },
    async keepPicture(name, data) {
      const info = await call('attachment_save', { name, data })
      return { ...info, thumb: await makeThumb(info.mime, data) }
    },
    save,
    checkpoint,
    now: () => Date.now(),
    sleep: sleepFor,
    // What an agent, Git or a command said stands after the colon, and in no log.
    log: line => console.warn(`The Orchestrator: ${import.meta.dev ? line : line.split(':')[0]}`),
  })
  if (isTauri()) return driver
  return simulatedDriver(run, { save, checkpoint, branch: useSlices().looks[path]?.branch ?? undefined, chat: { turn: (job: TurnJob, signal) => driver.turn(job, signal), steer: driver.steer } })
}

/** Why the agents of a run cannot work where its project is; null: nothing is known to be in the way. */
function agentProblem(run: SliceRun): string | null {
  const check = checks.get(run.projectPath)
  if (remote(run) && check && !check.nodeOk) return t('sliceStore.noNode')
  for (const agent of agentsOf(run)) {
    const cli = cliOf(agent)
    if (!useProviders().canRunIn(agent, run.projectPath)) return t('sliceStore.noProvider', { agent: AGENTS[agent].name })
    const missing = remote(run) ? check && !check.clis[cli] : isTauri() && useWorkspace().agents.find(a => a.id === cli)?.installed === false
    if (missing) return t('sliceStore.noAgent', { agent: AGENTS[cli].name })
  }
  return null
}

function folderProblem(look: Look & { error?: string }): string | null {
  if (look.error) return look.error
  switch (look.problem) {
    case 'no-git': return t('sliceStore.folder.noGit')
    case 'empty': return t('sliceStore.folder.empty')
    case 'busy': return t('sliceStore.folder.busy')
    case 'git': return t('sliceStore.folder.git')
    default: return null
  }
}

const lookAt = (path: string): Promise<Look> =>
  call('slice_op', { path, id: uid('s'), request: { op: 'look', run: 'look' } }) as Promise<DiskOps['look']['result']>

/** Files named in an environment have to be there. New paths for the ones that are not yet. */
async function carried<T extends Attachment>(files: T[] | undefined, projectPath: string): Promise<T[] | undefined> {
  const at = parseEnvPath(projectPath)
  if (!at || !files?.some(f => !f.path.includes(THERE))) return files
  return await Promise.all(files.map(async f => f.path.includes(THERE) ? f
    : { ...f, path: await call('attachment_put_remote', { hostId: at.hostId, instance: at.instance, path: f.path }) }))
}

export const useSlices = defineStore('slices', {
  state: () => ({
    runs: [] as SliceRun[],
    loaded: false,
    /** Something about a run that is not in its record: it cannot be saved, its environment cannot be reached. By run. */
    trouble: {} as Record<string, string>,
    /** What was asked for and has not happened yet, by run. */
    busy: {} as Record<string, Busy | undefined>,
    /** What project folders are like, as last looked at (`look`). `error`: why it cannot be said, or what is missing there. */
    looks: {} as Record<string, (Look & { error?: string }) | undefined>,
    /** What the tool window shows the details of, by run: a slice, a check (on top of the slice it was opened from), what happened. */
    selected: {} as Record<string, { slice?: string; check?: string; events?: true } | undefined>,
    /** Runs the coordinator in their environment has: only read here. */
    held: {} as Record<string, true>,
  }),
  getters: {
    byId: state => (id: string | undefined): SliceRun | undefined => state.runs.find(r => r.id === id),
    /** The run a project's Orchestrator tab shows: the newest that is not put away. */
    current: state => (projectPath: string): SliceRun | undefined =>
      state.runs.filter(r => r.projectPath === projectPath && !r.archived).sort((a, b) => b.createdAt - a.createdAt)[0],
    /** Put away, newest first. */
    earlier: state => (projectPath: string): SliceRun[] =>
      state.runs.filter(r => r.projectPath === projectPath && r.archived).sort((a, b) => b.updatedAt - a.updatedAt),
    /** The run and the part (`slices/contract.ts`) a chat belongs to. */
    ofChat: state => (chatId: string): { run: SliceRun; who: string } | undefined => {
      for (const run of state.runs) for (const [who, id] of Object.entries(run.chats)) if (id === chatId) return { run, who }
      return undefined
    },
    /** What the person can write in a chat of a run. Undefined: it belongs to none. */
    chatPart(): (chatId: string) => ChatPart | undefined {
      return (chatId) => {
        const of = this.ofChat(chatId)
        return of && (this.held[of.run.id] ? { writes: false } : chatPart(of.run, of.who))
      }
    },
    /** Nobody writes in this chat here. */
    chatReadOnly(): (chatId: string) => boolean {
      return chatId => this.chatPart(chatId)?.writes === false
    },
  },
  actions: {
    /* ---------- reading and saving ---------- */

    /** Reads the saved runs. Once, when the window starts, and again when it takes a project over from another window. */
    async load(): Promise<void> {
      const missing = new Set(this.runs.map(r => r.id).filter(id => saves.known(id)))
      let rows: string[] = []
      try {
        rows = await readSavedRuns('slices')
      } catch (e) {
        console.error('Mango could not read the runs of the Orchestrator:', e)
        missing.clear()
      }
      for (const json of rows) {
        let run: SliceRun | null = null
        try { run = restoreRun(JSON.parse(json)) } catch { /* a damaged row is left alone */ }
        // Which run a damaged row was cannot be said.
        if (run) missing.delete(run.id)
        else missing.clear()
        if (!run || saves.removed(run.id)) continue
        const here = this.byId(run.id)
        if (here && (engines.has(run.id) || this.held[run.id] || here.seq >= run.seq)) continue
        saves.read(run.id, json)
        this._put(run)
        // Whether its coordinator is still there says the first look at the environment. Until then it is its.
        if (remote(run) && isUnfinished(run)) this._hold(run)
      }
      // The table had these and has them no more: another window deleted them.
      for (const id of missing) {
        if (engines.has(id) || this.held[id]) continue
        this._forget(id)
        saves.forget(id)
      }
      this.loaded = true
      this._cutOff()
      if (attached) return
      attached = true
      this._attach()
      window.addEventListener('beforeunload', () => { void saves.flush() })
      document.addEventListener('visibilitychange', () => { if (document.hidden) void saves.flush() })
    },

    _put(run: SliceRun): void {
      const at = this.runs.findIndex(r => r.id === run.id)
      if (at < 0) this.runs.push(run)
      else if (toRaw(this.runs[at]) !== toRaw(run)) this.runs[at] = run
    },

    _touched(run: SliceRun): void {
      touch(run, Date.now())
      saves.mark(run.id)
    },

    /** Local runs saved at work that nobody drives were cut off when their window closed: at that time, not now. */
    _cutOff(): void {
      for (const run of this.runs) {
        if (run.status !== 'running' || remote(run) || engines.has(run.id) || !owns(run)) continue
        pauseRun(run, 'closed', run.updatedAt)
        saves.mark(run.id)
      }
    },

    /** What Mango closed on goes on by itself, once its project is open. Called when all chats are here. */
    reopen(): void {
      const ws = useWorkspace()
      if (!watching) {
        watching = true
        watch(() => ws.openProjects.map(p => p.path).join('\n'), () => this.reopen())
      }
      this._cutOff()
      for (const run of this.runs) if (this._mayGoOn(run)) setTimeout(() => { void this._goOn(run.id) }, GO_ON_MS)
    },
    _mayGoOn(run: SliceRun | undefined): boolean {
      return !!run && run.status === 'paused' && run.rest?.reason === 'closed' && !run.archived && !remote(run) && !engines.has(run.id) && owns(run)
        && Date.now() - run.rest.at < LIMITS.goesOnMs && useWorkspace().openProjects.some(p => p.path === run.projectPath)
    },
    async _goOn(id: string): Promise<void> {
      await useThreads().whenLoaded()
      const run = this.byId(id)
      if (!run || !this._mayGoOn(run) || this._otherAtWork(run) || !resumeRun(run, Date.now())) return
      saves.mark(id)
      engines.keep(id)
    },

    /** This window owns more than before (another one closed): what that one saved is read. */
    async reclaim(): Promise<void> {
      if (!this.loaded) return
      await this.load()
      this.reopen()
    },

    /* ---------- the environment's copies ---------- */

    _attach(): void {
      attachRemoteSlices({
        byId: id => copyOf(id) ?? null,
        runs: () => this.runs.filter(r => !isBlank(r)).map(r => copyOf(r.id) ?? r),
        handing: id => handing.has(id),
        adopt: (run, how) => this._adopt(run, how),
        setHeld: (id, how) => {
          const run = this.byId(id)
          if (!run) return
          if (!how.held) this._release(id, how.gone)
          else if (isUnfinished(run) && !this.held[id]) this._hold(run)
        },
        drop: (ids) => {
          for (const id of ids) {
            this._forget(id)
            saves.remove(id)
          }
        },
        stay: (ids) => { for (const id of ids) saves.back(id) },
      })
    },

    _hold(run: SliceRun): void {
      this.held[run.id] = true
      this._put(held.take(run, Date.now()))
    },

    /** A copy read from the environment, at least as new as the one here. */
    _adopt(run: SliceRun, { held: driven, gone }: { held: boolean; gone: boolean }): void {
      const { id, projectPath } = run
      if (saves.removed(id)) return
      const before = this.byId(id)
      const news = !!before && !!this.held[id] && before.status !== run.status && !this.busy[id]
      if (driven) this._hold(run)
      saves.imported(id)
      // A draft made here before the runs there were known must not hide them.
      for (const r of this.runs.filter(r => r.projectPath === projectPath && r.id !== id && isBlank(r))) if (!run.archived) this._drop(r.id)
      if (driven) {
        if (run.status !== 'running' && this.busy[id] !== 'sending') delete this.busy[id]
      } else this._release(id, gone, run)
      const now = this.byId(id)
      if (news && now && (isUnfinished(now) || now.status === 'done')) notifySlices(now)
      noteNeeds(id)
    },

    /** No coordinator has the run. `gone`: it went away without a word. `last`: the copy just read, if there is one. */
    _release(id: string, gone: boolean, last?: SliceRun): void {
      const stands = held.release(id, last)
      if (stands) this._put(stands)
      const was = !!this.held[id]
      delete this.held[id]
      if (this.busy[id] !== 'starting') delete this.busy[id]
      const run = this.byId(id)
      if (!run || handing.has(id)) return
      if (run.status === 'running' && remote(run) && owns(run)) {
        pauseRun(run, 'gone', Date.now())
        saves.mark(id)
        if (was && gone) notifySlices(run)
      }
      if (goOnAfter.delete(id) && run.status === 'paused') void this.resume(id).catch((e) => { this.trouble[id] = messageOf(e) })
    },

    _forget(id: string): void {
      held.release(id)
      this.runs = this.runs.filter(r => r.id !== id)
      delete this.held[id]
      delete this.trouble[id]
      delete this.busy[id]
      delete this.selected[id]
    },
    /** The run is gone from here, from the table and from its environment. */
    _drop(id: string): void {
      this._forget(id)
      saves.remove(id)
    },

    /* ---------- a draft ---------- */

    /** The project's draft: the one there is, or a new one with the settings and commands of its last run. With a run that is not put away yet: that one. */
    draft(projectPath: string, patch: DraftPatch = {}): SliceRun {
      const open = this.current(projectPath)
      if (open) {
        if (open.status === 'draft' && Object.keys(patch).length) this.edit(open.id, patch)
        return open
      }
      const last = this.runs.filter(r => r.projectPath === projectPath).sort((a, b) => b.createdAt - a.createdAt)[0]
      const { source, settings, ...rest } = patch
      const id = uid('o')
      this.runs.push(newRun({
        id, projectPath, ...rest, ...(source ? { source } : {}),
        settings: { ...(last ? { ...cloned(last.settings), newBranch: null } : this._settings(projectPath)), ...settings, ...(isEnvPath(projectPath) ? { mode: 'auto' as const } : {}) },
        setup: last?.setup, project: last?.project.filter(p => p.state !== 'broken').map(p => p.command), refused: refusedIn(last),
      }, Date.now()))
      saves.mark(id)
      return this.byId(id)!
    },

    /** A draft made from a chat (`/orchestrator`, or its agent's tool). Rejects with a sentence when the project has something open. */
    fromChat(chat: Thread, goal: string, attachments: Attachment[] = [], context?: string): SliceRun {
      const ws = useWorkspace()
      const path = chat.projectPath
      if (ws.chatOrchestrator === 'off' || !canDelegate(chat)) throw new Error(t('agents.orch.disabled'))
      if (goal.length > LIMITS.words) throw new Error(t('agents.orch.long'))
      if (!goal || attachments.length > 10) throw new Error(t('agents.orch.goal'))
      if (!this.loaded || !useWindows().owns({ projectPath: path, rootId: chat.id }) || !ws.openProjects.some(p => p.path === path)) throw new Error(t('agents.orch.window'))
      const open = this.current(path)
      if (olderAtWork(path) || (open && !isBlank(open) && open.status !== 'done')) throw new Error(t('agents.orch.conflict'))
      if (open?.status === 'done' && !this.putAway(open.id)) throw new Error(t('agents.orch.conflict'))
      const { builder, mode, ...from } = sliceDraft(chat, goal, isEnvPath(path))
      const { reviewer } = this._settings(path, builder)
      return this.draft(path, { ...from, attachments, ...(context ? { chatContext: context } : {}), settings: { builder, reviewer, planner: null, mode } })
    },

    /** An issue, a failed job or a plugin's text joins the draft's goal. False: the project has a run, or it is too much. */
    importDraft(projectPath: string, input: { title: string; goal: string; source: RunSource; attachments?: Attachment[] }): boolean {
      const source = normalizeSource(input.source)
      const open = this.current(projectPath)
      if (!projectPath || !source || !input.goal.trim() || olderAtWork(projectPath)) return false
      if (open && !owns(open)) return false
      const before = open?.status === 'draft' ? open : undefined
      const goal = [before?.goal.trim(), input.goal.trim()].filter(Boolean).join('\n\n')
      const attachments = [...new Map([...(before?.attachments ?? []), ...(input.attachments ?? [])].map(f => [f.id, f])).values()]
      if (goal.length > LIMITS.words || attachments.length > 10) return false
      if (open && !before && !this.putAway(open.id)) return false
      this.draft(projectPath, { goal, source, attachments, title: before?.title || cleanExcerpt(input.title, LIMITS.title) })
      return true
    },

    /** What a project's first run starts with. */
    _settings(projectPath: string, choice?: Choice): SliceSettings {
      const { agent, model, effort } = choice ?? useThreads().defaultsFor(projectPath)
      const ws = useWorkspace()
      const mode = isEnvPath(projectPath) ? 'auto' : ws.projectPrefs[projectPath]?.mode ?? ws.defaultMode
      const builder = { agent, model, effort: effort ?? null }
      const reviewer = reviewerFor(builder, useAgentCalls().callable(projectPath).map(a => a.id), a => useModels().list(a, projectPath))
      return { builder, reviewer, planner: null, atOnce: 3, askFirst: true, newBranch: null, mode: mode === 'plan' ? 'ask' : mode }
    },

    /** Changes a draft. */
    edit(id: string, patch: DraftPatch): void {
      const run = this.byId(id)
      if (!run || run.status !== 'draft' || !owns(run)) return
      if (patch.title !== undefined) run.title = patch.title
      if (patch.goal !== undefined) run.goal = patch.goal
      if (patch.attachments !== undefined) run.attachments = patch.attachments.map(a => ({ ...a }))
      if (patch.chatContext !== undefined) run.chatContext = patch.chatContext
      if (patch.source) run.source = { ...patch.source }
      else if (patch.source === null) {
        delete run.source
        delete run.chatContext
      }
      if (patch.settings) run.settings = settingsOf({ ...cloned(run.settings), ...patch.settings, ...(remote(run) ? { mode: 'auto' } : {}) })
      this._touched(run)
      if (patch.settings) this._showLook(run.projectPath)
    },

    /** Looks at the project folder again (`looks`), and at whether what the draft needs is there. */
    async look(projectPath: string): Promise<void> {
      const at = parseEnvPath(projectPath)
      const [look, check] = await Promise.all([
        lookAt(projectPath).catch((e): Look & { error: string } => ({ branch: null, commit: null, dirty: 0, error: messageOf(e) })),
        at ? call('coordinator_check', { hostId: at.hostId, instance: at.instance, dir: at.dir }).catch(() => null) : null,
      ])
      folders.set(projectPath, look)
      if (check) checks.set(projectPath, check)
      this._showLook(projectPath)
    },
    _showLook(projectPath: string): void {
      const look = folders.get(projectPath)
      const run = this.current(projectPath)
      const error = run?.status === 'draft' ? agentProblem(run) : null
      if (look) this.looks[projectPath] = error ? { ...look, error } : { ...look }
    },

    /* ---------- at work ---------- */

    /** One Start, Resume or hand-over of a run at a time. Whoever asks meanwhile gets the same answer. */
    _once<T>(id: string, work: () => Promise<T>): Promise<T> {
      const going = starts.get(id)
      if (going) return going as Promise<T>
      this.busy[id] = 'starting'
      delete this.trouble[id]
      const run = work().finally(() => {
        starts.delete(id)
        if (this.busy[id] === 'starting') delete this.busy[id]
      })
      starts.set(id, run)
      return run
    },

    /** Another run of the project, of either kind, works or waits for the person. */
    _otherAtWork(run: Pick<SliceRun, 'id' | 'projectPath'>): boolean {
      return this.runs.some(r => r.projectPath === run.projectPath && r.id !== run.id && !r.archived && (isUnfinished(r) || engines.has(r.id) || handing.has(r.id)))
        || useOrchestrator().runs.some(o => o.projectPath === run.projectPath && !o.archived && (o.status === 'running' || drivenRuns.has(o.id)))
    },

    /** The run as it is after the last wait, or why this window cannot make it go on. */
    _ready(id: string): SliceRun {
      const run = this.byId(id)
      if (!run) throw new Error(t('sliceStore.chat.past'))
      if (run.archived) throw new Error(t('sliceStore.archived'))
      if (!owns(run)) throw new Error(t('sliceStore.elsewhere'))
      if (this._otherAtWork(run)) throw new Error(t('sliceStore.another'))
      return run
    },

    /** A draft starts: the planner goes to work. Rejects with a sentence for the person. */
    start(id: string): Promise<void> {
      return this._once(id, async () => {
        const before = this.byId(id)
        if (!before || before.status !== 'draft') return
        if (!before.goal.trim()) throw new Error(t('sliceStore.noGoal'))
        await useThreads().whenLoaded()
        if (remote(before)) await syncRunsOf(before.projectPath).catch(() => {})
        await this.look(before.projectPath)
        const run = this._ready(id)
        const look = this.looks[run.projectPath]
        const problem = agentProblem(run) ?? (look && folderProblem(look))
        if (problem) throw new Error(problem)
        if (remote(run)) await this._handOver(id, r => startRun(r, Date.now()))
        else if (startRun(run, Date.now())) {
          saves.mark(id)
          engines.keep(id)
        }
      })
    },

    /** Shows the details of a slice, of a check or what happened beside the page; null: of nothing. */
    select(id: string, what: { slice?: string; check?: string; events?: true } | null): void { this.selected[id] = what ?? undefined },

    /** Something the person does (`RunAction`), here or through the coordinator's inbox. False: it does not fit any more. */
    async act(id: string, action: RunAction): Promise<boolean> {
      const run = this.byId(id)
      if (!run || run.archived) return false
      if (this.held[id]) return await this._send(id, action)
      if (!owns(run)) throw new Error(t('sliceStore.elsewhere'))
      if (remote(run)) {
        // Another device may have handed it over, or it is just being handed over from here.
        await starts.get(id)?.catch(() => {})
        if (this.held[id]) return await this._send(id, action)
        const would = cloned(run)
        if (!applyAction(would, action, Date.now())) return false
        if (would.status === 'running') return await this._once(id, () => this._handOver(id, r => applyAction(r, action, Date.now())))
      }
      if (!applyAction(run, action, Date.now())) return false
      saves.mark(id)
      if (engines.has(id)) engines.poke(id)
      else if (run.status === 'running') void useThreads().whenLoaded().then(() => engines.keep(id))
      return true
    },

    /** Words for a slice's builder, or for the whole run. */
    async say(id: string, text: string, more: { slice?: string; attachments?: Attachment[] } = {}): Promise<boolean> {
      return await this.act(id, { kind: 'say', id: uid('n'), text, ...more })
    },

    /** Agents finish their turns, then the run rests. */
    async pause(id: string): Promise<void> { await this._rest(id, 'pause') },
    /** Everything ends now. */
    async stop(id: string): Promise<void> { await this._rest(id, 'stop') },
    /** The window closes or hides: runs driven here rest as when Mango closes, and go on by themselves when their project opens again. */
    async close(): Promise<void> {
      await engines.close()
      await saves.flush()
    },
    async _rest(id: string, how: 'pause' | 'stop'): Promise<void> {
      await starts.get(id)?.catch(() => {})
      const run = this.byId(id)
      if (!run) return
      const busy: Busy = how === 'pause' ? 'pausing' : 'stopping'
      goOnAfter.delete(id)
      if (this.held[id]) {
        const at = parseEnvPath(run.projectPath)!
        this.busy[id] = busy
        try {
          await call('coordinator_control', { hostId: at.hostId, instance: at.instance, runId: id, command: how })
        } catch (e) {
          delete this.busy[id]
          throw new Error(t('sliceStore.notSent', { detail: reason(e) }))
        }
        this._lookSoon(run.projectPath)
        return
      }
      if (how === 'pause' ? engines.pause(id) : engines.stop(id)) this.busy[id] = busy
      else if (run.status === 'running' && owns(run)) {
        pauseRun(run, how === 'pause' ? 'person' : 'stopped', Date.now())
        saves.mark(id)
      }
    },

    /** Goes on from the record. */
    async resume(id: string): Promise<void> {
      if (this.byId(id)?.archived) throw new Error(t('sliceStore.archived'))
      // It rests first and goes on by itself then. After a Pause nobody sees that: the agents finish what they are at anyway.
      const pausing = this.busy[id] === 'pausing'
      if (engines.again(id)) {
        if (pausing) delete this.busy[id]
        return
      }
      if (this.held[id]) {
        // Its coordinator is still coming to rest, or waits for the person: then this is a word to try again.
        if (pausing || this.busy[id] === 'stopping') goOnAfter.add(id)
        // Its copy here may be behind.
        else if (!await this._send(id, { kind: 'now' })) this._lookSoon(this.byId(id)!.projectPath)
        if (pausing) delete this.busy[id]
        return
      }
      await this._once(id, async () => {
        const before = this.byId(id)
        if (!before || (before.status !== 'paused' && before.status !== 'waiting')) return
        await useThreads().whenLoaded()
        if (remote(before)) await syncRunsOf(before.projectPath).catch(() => {})
        if (this.held[id]) return
        const run = this._ready(id)
        if (remote(run)) await this._handOver(id, r => resumeRun(r, Date.now()))
        else if (resumeRun(run, Date.now())) {
          saves.mark(id)
          engines.keep(id)
        }
      })
    },

    /**
     * Gives a remote project's run to a new coordinator there. `change` makes it `running`; it is tried on a copy first, so that
     * nothing is touched when it does not fit. Rejects with a sentence, and the run rests again.
     */
    async _handOver(id: string, change: (run: SliceRun) => boolean): Promise<boolean> {
      const first = this.byId(id)
      const at = parseEnvPath(first?.projectPath)
      if (!first || !at) return false
      if (!change(cloned(first))) return false
      const env = { hostId: at.hostId, instance: at.instance }
      try {
        checks.set(first.projectPath, await call('coordinator_check', { ...env, dir: at.dir }))
      } catch (e) {
        throw new Error(t('sliceStore.notChecked', { detail: reason(e) }))
      }
      if (await call('coordinator_alive', { ...env, runId: id }).catch(() => false)) {
        await syncRunsOf(first.projectPath).catch(() => {})
        // It waits there and this did not know: the person's action can go to it.
        throw new Error(t('sliceStore.stillThere'))
      }
      const files = await carried(first.attachments, first.projectPath)
      const run = this._ready(id)
      if (this.held[id] || run !== first) throw new Error(t('sliceStore.stillThere'))
      const problem = agentProblem(run)
      if (problem) throw new Error(problem)
      if (!change(run)) return false
      if (files) run.attachments = files
      handing.add(id)
      this._touched(run)
      try {
        for (const note of run.notes) if (note.attachments && !note.taken) note.attachments = await carried(note.attachments, run.projectPath)
        await Promise.race([saves.checkpoint(id), sleepFor(DISK_MS).then(() => { throw new Error(this.trouble[id] ?? '') })])
        // The copy naming the coordinator is there before the coordinator reads it.
        await flushDriver(run, true)
        const providers = agentsOf(run).filter((a): a is ProviderId => isProvider(a))
        await call('coordinator_start', { ...env, dir: at.dir, runId: id, providers })
        if (this.byId(id) === run) this._hold(toRaw(run))
        this._lookSoon(run.projectPath)
        return true
      } catch (e) {
        const text = t('sliceStore.notStarted', { detail: reason(e) })
        // Only this window's own copy: one its coordinator has by now is left as it was read.
        if (this.byId(id) === run && !this.held[id]) {
          pauseRun(run, 'gone', Date.now())
          saves.mark(id)
          this.trouble[id] = text
        }
        throw new Error(text)
      } finally {
        handing.delete(id)
      }
    },

    /** Hands an action to the coordinator that has the run, and shows it here at once. */
    async _send(id: string, action: RunAction): Promise<boolean> {
      const run = this.byId(id)
      const at = parseEnvPath(run?.projectPath)
      if (!run || !at) return false
      const top = held.add(id, cloned(action), Date.now())
      if (!top) return false
      this._put(top.shown)
      sending.set(id, (sending.get(id) ?? 0) + 1)
      const resting = this.busy[id]
      if (!resting) this.busy[id] = 'sending'
      try {
        const sent = 'attachments' in action ? { ...action, attachments: await carried(action.attachments, run.projectPath) } : action
        await call('coordinator_message', {
          hostId: at.hostId, instance: at.instance, runId: id,
          message: { id: uid('a'), text: actionText(sent), payload: { kind: 'slices', action: cloned(sent) } },
        })
        const shown = held.sent(id, top.key, Date.now())
        if (shown && this.held[id]) this._put(shown)
        this._lookSoon(run.projectPath)
        return true
      } catch (e) {
        const shown = held.drop(id, top.key)
        if (shown && this.held[id]) this._put(shown)
        throw new Error(t('sliceStore.notSent', { detail: reason(e) }))
      } finally {
        const left = (sending.get(id) ?? 1) - 1
        if (left) sending.set(id, left)
        else {
          sending.delete(id)
          if (this.busy[id] === 'sending') delete this.busy[id]
        }
      }
    },

    /** Its coordinator answers within seconds: look sooner than the next minute. */
    _lookSoon(projectPath: string): void {
      for (const ms of [1500, 4000, 9000]) setTimeout(() => { void syncRunsOf(projectPath).catch(() => {}) }, ms)
    },

    /* ---------- one after another ---------- */

    /** Puts a run that is over or paused away. `asked`: also one that waits for the person. False, and nothing is changed: it cannot go. */
    putAway(id: string, asked = false): boolean {
      const run = this.byId(id)
      if (!run || run.archived || !(run.status === 'done' || run.status === 'paused' || (asked && run.status === 'waiting'))) return false
      if (this.held[id] || engines.has(id) || starts.has(id) || !owns(run)) return false
      run.archived = true
      this._touched(run)
      return true
    },
    /** The person starts something new: the current run is put away, also one that waits for them, and there is a new draft. */
    async next(projectPath: string): Promise<SliceRun> {
      const run = this.current(projectPath)
      if (run?.status === 'waiting' && this.held[run.id]) await this._leave(run)
      if (run && run.status !== 'draft' && this.current(projectPath)?.id === run.id && !this.putAway(run.id, true)) throw new Error(t('sliceStore.working'))
      return this.draft(projectPath)
    },
    /** The coordinator that waits for the person ends, and nobody has the run any more. */
    async _leave({ id, projectPath }: SliceRun): Promise<void> {
      await this._rest(id, 'stop')
      for (let i = 0; i < LEAVES && this.held[id]; i++) {
        await syncRunsOf(projectPath).catch(() => {})
        if (this.held[id]) await sleepFor(1000)
      }
    },
    /** An earlier run is the project's current one again. It starts nothing: a paused one waits for Resume. */
    async restore(id: string): Promise<void> {
      await useThreads().whenLoaded()
      const before = this.byId(id)
      if (before && remote(before)) await syncRunsOf(before.projectPath).catch(() => {})
      const run = this.byId(id)
      if (!run?.archived) return
      if (!owns(run)) throw new Error(t('sliceStore.elsewhere'))
      if (this._otherAtWork(run)) throw new Error(t('sliceStore.another'))
      // All in one go: at no moment is there none, or two.
      for (const other of this.runs.filter(r => r.projectPath === run.projectPath && r.id !== id && !r.archived)) {
        if (isBlank(other)) this._drop(other.id)
        else {
          other.archived = true
          this._touched(other)
        }
      }
      delete run.archived
      this._touched(run)
    },
    /** Rejects when somebody works on the run in its environment, or when that cannot be said: another device may have made it go on. */
    async _nobodyThere({ id, projectPath }: SliceRun): Promise<void> {
      const { hostId, instance } = parseEnvPath(projectPath)!
      const [there] = await Promise.all([
        call('coordinator_alive', { hostId, instance, runId: id }).catch((e) => { throw new Error(t('sliceStore.notChecked', { detail: reason(e) })) }),
        syncRunsOf(projectPath).catch(() => {}),
      ])
      if (there || this.held[id]) throw new Error(t('sliceStore.stillThere'))
    },
    /** Deletes a run with its copies and its chats. */
    async remove(id: string): Promise<void> {
      const threads = useThreads()
      await threads.whenLoaded()
      const before = this.byId(id)
      if (before && remote(before)) await this._nobodyThere(before)
      const run = this.byId(id)
      if (!run) return
      if (run.status === 'running' || this.held[id] || engines.has(id) || starts.has(id)) throw new Error(t('sliceStore.working'))
      if (!owns(run)) throw new Error(t('sliceStore.elsewhere'))
      const chats = () => threads.threads.filter(x => x.team?.run === id)
      if (run.target || Object.keys(run.folders).length || chats().some(x => x.worktree)) {
        for (const chat of chats()) if (isBusy(chat)) threads.stop(chat.id)
        await releaseAgents(p => threads.byId(p.chat)?.team?.run === id)
        try {
          await call('slice_op', { path: run.projectPath, id: uid('s'), request: { op: 'tidy', run: id, keep: [] } })
        } catch (e) {
          // With the project gone, or no repository any more, there are no copies either.
          const look = await lookAt(run.projectPath).catch(() => null)
          if (look && !look.problem) throw e instanceof Error ? e : new Error(messageOf(e))
        }
        if (this.byId(id) !== run || engines.has(id) || this.held[id]) return
        for (const folder of new Set(chats().flatMap(x => x.worktree ?? []))) threads.forgetWorktree(run.projectPath, folder)
      }
      for (const chat of chats()) {
        systems.delete(chat.id)
        threads.remove(chat.id)
      }
      this._drop(id)
    },

    /** Pushes the run's branch and opens a pull request for it; its address. */
    async pullRequest(id: string): Promise<string> {
      const run = this.byId(id)
      const branch = run?.target?.branch
      if (!run || !branch) throw new Error(t('sliceStore.pull.none'))
      const path = run.projectPath
      const look = await lookAt(path)
      const problem = folderProblem(look)
      if (problem) throw new Error(problem)
      if (look.branch !== branch) throw new Error(t('sliceStore.pull.other', { branch }))
      const base = mainBranch(await call('git_branch_list', { path }))
      if (!base) throw new Error(t('sliceStore.pull.base'))
      if (base === branch) throw new Error(t('sliceStore.pull.same', { branch }))
      const item = await call('gh_pr_create', { path, base })
      void useGit().refresh(path)
      return item.url
    },

    /* ---------- its chats ---------- */

    /** The standing instructions of a run's chat, '' for any other. */
    systemPrompt(chatId: string): string { return systems.get(chatId) ?? '' },

    /** What the person writes in a chat of a run. Null: it went on its way; else why it did not. */
    async write(chatId: string, text: string, attachments: Attachment[]): Promise<string | null> {
      const of = this.ofChat(chatId)
      const part = this.chatPart(chatId)
      if (!of || !part?.writes) return t('sliceStore.chat.readOnly')
      const id = uid('n')
      try {
        if (!await this.act(of.run.id, { kind: 'say', id, text, attachments, ...(part.slice ? { slice: part.slice } : {}) })) return t('sliceStore.chat.past')
      } catch (e) {
        return t('sliceStore.chat.refused', { detail: reason(e) })
      }
      // With no turn going on they stand there at once; else when its agent got them, or with its next turn.
      const chat = useThreads().byId(chatId)
      const note = this.byId(of.run.id)?.notes.find(n => n.id === id)
      if (note && chat && !isBusy(chat)) useThreads().showWords(chatId, note)
      return null
    },

    /* ---------- the preview ---------- */

    /** The browser preview's sample: a run in the middle of its slices, paused until the person resumes it. Another `state` takes the place of what is there. */
    async loadDemo(projectPath: string, state?: DemoState): Promise<SliceRun> {
      const run = this.current(projectPath)
      if (state && run?.status === 'running') await this.stop(run.id)
      if (run && !isBlank(run) && !this.putAway(run.id, !!state)) return run
      const { demoRun, demoMessages } = await import('~/utils/sliceDemo')
      const now = Date.now()
      const demo = demoRun(uid('o-demo'), projectPath, now, state)
      const threads = useThreads()
      for (const who of Object.keys(demo.chats)) {
        const choice = who.includes(':') ? demo.settings.reviewer : demo.settings.builder
        const title = demo.slices.find(s => s.id === who.split(':')[0])?.title ?? demo.title
        const chat = threads.createTeamChat(projectPath, { run: demo.id, persona: who, title, ...choice, mode: demo.settings.mode })
        chat.simulated = true
        chat.messages.push(...demoMessages(demo, who, now))
        threads.persist(chat.id)
        demo.chats[who] = chat.id
      }
      for (const blank of this.runs.filter(r => r.projectPath === projectPath && isBlank(r))) this._drop(blank.id)
      this._put(demo)
      saves.mark(demo.id)
      return this.byId(demo.id)!
    },
  },
})

/** The older kind has something in this project that is not finished; a draft nobody wrote in is nothing. */
export const olderAtWork = (projectPath: string): boolean =>
  useOrchestrator().runs.some(o => o.projectPath === projectPath && !o.archived && o.status !== 'done' && !blankDraft(o))

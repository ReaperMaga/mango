import { canDelegate, chatRun } from '~/utils/chatOrchestrator'
import { defineStore } from 'pinia'
import { observeLegacyDispatch, signalRunSave } from '~/composables/runSignals'
import type { Attachment } from '~/types/chat'
import type { WorkerGroup, Phase, PhaseTask, Workflow, FeedbackItem, DecisionAction } from '~/types/orchestration'
import type { RunSource } from '~/types/orchestrationSource'
import { cleanExcerpt, normalizeSource } from '~/utils/orchestrationSource'
import { canRecheck, nextJob, parseReviewers, requestRecheck, reviewerPrompt, waitingMessages } from '~/utils/orchestration'
import { blankDraft, currentRun } from '~/utils/currentRun'
import { resumable } from '~/utils/orchestratorView'
import { setWorkerGroups, convertDraft, validateWorkflow } from '~/utils/runWorkflow'
import { enforcesReadOnly } from '~/utils/runCapabilities'
import { editPlan, invalidate } from '~/utils/runDecisions'
import { MAX_CI_WAIT_MS } from '~/utils/runRecord'
import { interrupted, LONG_WAITS, reopens } from '~/utils/runUnattended'
import { applyInboxAction, runContext, observedChecks, type InboxPayload } from '~/utils/runInbox'
import { matchingEvidence, observedResults, reusableEvidence, reusedResults, reuseNote, verifyCommands } from '~/utils/runEvidence'
import { workspaceSession, type WorkspaceRequest } from '~/utils/workerWorktrees'
import { useFiles } from '~/stores/files'
import { useGit } from '~/stores/git'
import type { AgentId, Message, ProviderId, Thread } from '~/types/chat'
import { cliOf, isProvider } from '~/types/chat'
import type { IssueRef, Orchestration, OrchestrationDefaults, OrchestrationNote, OrchestrationSettings, Persona, PersonaRole } from '~/types/orchestration'
import type { ChatRow } from '~/types/ipc'
import type { LinkedItem } from '~/types/chat'
import type { TrackerDeps } from '~/utils/orchestrationTracker'
import { refreshHosting } from '~/composables/hostingStatus'
import { managed, needsRepository, pinRepository, preparePolicy } from '~/utils/executionPolicy'
import { orchestratorTabId } from '~/utils/orchestratorTabs'
import { previewRepo } from '~/utils/mockWorkflow'
import { mockJobOf } from '~/utils/mockTeam'
import { useForge } from '~/stores/forge'
import { useProviders } from '~/stores/providers'
import {
  type EnvironmentCheck, AFTER_PHASES, CASTING, MAX_TEAM, addMessage, canMessage, clampParallel, leadOf, liveMessagePrompt, clampRounds, clampStrictness, demoOrchestration, newOrchestration, newPersona, normalizeOrchestration, repoText,
  type TrackerState, daybreakPause,
  pause as pauseRun, personaOf, repairPrompt, resume as resumeRun, settle, startRun, statsOf as statsOfRun,
  jobInput, withGoalAttachments, systemPromptFor, teamProblems, titleOf, type OrchestrationStats, type PersonaTemplate, type TeamProblem,
} from '~/utils/orchestration'
import { interruptAttempts, observeAnswer, type TurnObserver } from '~/utils/runObservations'
import { createControl, drive, drivenRuns, noteText, type Control, type DriveEnd, type TurnResult } from '~/utils/orchestrationEngine'
import { isBusy, useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { useWindows } from '~/stores/windows'
import { call, isTauri } from '~/composables/useBackend'
import { seedMockIssues } from '~/composables/mockGithub'
import { seedDemoScreens } from '~/utils/demoScreens'
import { notifyRun } from '~/composables/notify'
import { t } from '~/i18n'
import { attachRemoteRuns, flushDriver, noteRunsSaved, runsReadable, syncRunsOf } from '~/utils/remoteRuns'
import { ENVIRONMENT } from '~/utils/sharedRuns'
import { envOf } from '~/utils/envShared'
import { envPath, parseEnvPath } from '~/utils/envPath'
import { askTarget } from '~/utils/runWorkspace'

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
 * - Once started, the person may message the team (`sendMessage`), which may change the goal too: the
 *   lead takes it before the next job and may revise the phases not done yet (`nextJob`'s `steer`, `applySteer`).
 */

/** A message sent to a run's coordinator, shown until the run's saved copy has it. */
export interface OutboxMessage { id: string; text: string; at: number; goal?: true }

/** What `update` takes. */
export type OrchestrationPatch = Partial<Pick<Orchestration, 'title' | 'goal' | 'goalAttachments'>> & {
  settings?: Partial<OrchestrationSettings>; source?: RunSource | null; workflow?: Workflow | null
}

/** What a persona edit takes. `role` only while a draft; `strictness` counts for reviewers only. */
export type PersonaPatch = Partial<Pick<Persona, 'name' | 'role' | 'focus' | 'brief' | 'agent' | 'model' | 'effort' | 'strictness'>>

/**
 * Whether a project can plan on GitHub (`trackerState`). `repo`: its GitHub repository (`owner/repo`, or `host/owner/repo`
 * off github.com) when it has one. `canCreate`: with `no-repo`, a repository can be made for it here (`createRepository`):
 * it has no remote named `origin` (or is no git repository yet); false when a remote points somewhere Mango cannot plan on.
 * `detail`: for `error`, why (in the person's language).
 */
export interface TrackerInfo {
  state: TrackerState
  repo?: string
  canCreate?: boolean
  detail?: string
}

/**
 * What a project's environment has for a run driven there (`coordinatorState`): `checking` until `checkCoordinator` has
 * answered, `ready` with what it found (`check`; what is missing shows as `teamProblems`), `error` when it could not be
 * looked at (`detail`, in the person's language), `local` for a project on this computer.
 */
export interface CoordinatorInfo {
  state: 'checking' | 'ready' | 'error' | 'local'
  check?: EnvironmentCheck
  detail?: string
}

/** What `createRepository` answers. `problem` with `ok: true`: made, but the first push from a remote project's environment failed (what to do). */
export type CreateRepositoryResult = { ok: true; repo: string; url: string; problem?: string } | { ok: false; problem: string }

const editable = (o: Orchestration) => o.status === 'draft' || o.status === 'paused' || o.status === 'failed'

/** What `generateTeam` takes. `merge`: `replace` the team (the default), or `add` the generated personas to it (its lead stays the one). */
export interface GenerateTeamOptions {
  attachments?: Attachment[]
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
/** Runs this window is handing to their environment's coordinator: the copy it sends names `ENVIRONMENT` as driver. */
const handed = new Set<string>()
/** Each turn result's chat messages, for the checks it did or did not run (`reusedResults`). */
const turnsOf = new WeakMap<TurnResult, Message[]>()
/** The "Team setup" chat whose turn is writing a run's team now. */
const casting = new Map<string, string>()

/*
 * Saving (`orchestrations_save`, a table in the chat history's SQLite file): debounced and incremental, as chats are
 * (`utils/chatHistory.ts`). `saved` is each run's JSON as last read or written; only runs whose JSON differs go out.
 */
const SAVE_MS = 400
const saved = new Map<string, string>()
const dirty = new Set<string>()
const importedCopies = new Map<string, string>()
const saveErrors = new Set<string>()
/** Runs deleted in this window: only those rows are deleted. */
const removed = new Set<string>()
/** How long opening the Orchestrator waits for the environment's runs before it makes a draft. */
const LOOK_MS = 8000
let sweep = false
let timer: ReturnType<typeof setTimeout> | null = null
let queue: Promise<void> = Promise.resolve()
let reported = false
let listening = false
let remoteAttached = false
/** Before an interrupted run goes on by itself: the chats, the agents' CLIs and a reconnecting environment get ready. */
const REOPEN_DELAY_MS = 5000
/** Runs that could not go on by themselves yet (an environment out of reach): how often that was tried, and the next try. */
const reopening = new Map<string, { tries: number; timer?: ReturnType<typeof setTimeout> }>()

/**
 * This window may drive and save the run: it owns the run's project (`utils/windows.ts`), and no other computer drives
 * it (a remote project's run, `elsewhere`: see `utils/sharedRuns.ts`).
 */
const owns = (o: Orchestration) => useWindows().owns({ projectPath: o.projectPath, rootId: `run:${o.id}` })
const mayWrite = (o: Orchestration) => owns(o) && !useOrchestrator().elsewhere[o.id]

export const useOrchestrator = defineStore('orchestrator', {
  state: () => ({
    suggestions: {} as Record<string, Persona[]>,
    startErrors: {} as Record<string, string>,
    runs: [] as Orchestration[],
    /** Run ids whose team is being generated (`generateTeam`). */
    generating: {} as Record<string, boolean>,
    /** Projects whose environment is asked for runs before a draft is made (`enable`), by path. */
    looking: {} as Record<string, boolean>,
    /** Run ids asked to pause: no new job starts, and the run is paused once the turns still going have ended. */
    pausing: {} as Record<string, boolean>,
    /** Why the last `generateTeam` of a run failed, in the person's language; cleared when another starts. */
    generateError: {} as Record<string, string>,
    /** By project path: whether it can plan on GitHub, as last checked (`checkTracker`). */
    trackers: {} as Record<string, TrackerInfo>,
    /** Where gh's account can make a repository (`repoOwners`): null until read. `error`: why the last read failed. */
    owners: { list: null as string[] | null, loading: false, error: null as string | null },
    loaded: false,
    /**
     * Runs of remote projects that another computer drives now (`utils/remoteRuns.ts`): shown as running, with nothing to
     * do here but look; never driven, edited or saved here. Cleared when that computer goes quiet past the bound.
     */
    elsewhere: {} as Record<string, true>,
    /** Runs driven by the coordinator in their environment now (`settings.where`): read here, never written. */
    inEnvironment: {} as Record<string, true>,
    /** By project path: what its environment has for a run driven there (`checkCoordinator`). */
    coordinators: {} as Record<string, CoordinatorInfo>,
    /**
     * By run: messages sent to the coordinator in its environment that its saved copy does not show yet (`sendMessage`).
     * Not saved: the run's own `messages` take over once the sync brings them (`outboxOf`).
     */
    outbox: {} as Record<string, OutboxMessage[]>,
  }),

  getters: {
    byId: s => (id: string | null | undefined): Orchestration | null => s.runs.find(o => o.id === id) ?? null,
    /**
     * Another computer drives this run now (a remote project's): show it, offer no controls. True too while the
     * environment's coordinator drives it (`drivenByEnvironment` tells which).
     */
    drivenElsewhere: s => (id: string): boolean => !!s.elsewhere[id],
    /** The coordinator in the project's environment drives this run: running there, with Pause and Stop sent to it. */
    drivenByEnvironment: s => (id: string): boolean => !!s.inEnvironment[id],
    /** What the project's environment has for a run driven there, as last checked (`checkCoordinator`). */
    coordinatorState: s => (projectPath: string): CoordinatorInfo =>
      s.coordinators[projectPath] ?? (projectPath.startsWith('env://') ? { state: 'checking' } : { state: 'local' }),
    /**
     * A chat nobody may write in here: its run is driven by the environment's coordinator or by another computer, which
     * is in the middle of its conversation. The composer stays closed; the chat updates through the sync.
     */
    chatReadOnly(): (threadId: string) => boolean {
      return (threadId) => {
        const r = this.runOfChat(threadId)
        return !!r && (!!this.inEnvironment[r.run.id] || (!!this.elsewhere[r.run.id] && r.run.status === 'running'))
      }
    },
    /** A project's runs that are not archived, newest first. */
    forProject: s => (path: string): Orchestration[] =>
      s.runs.filter(o => o.projectPath === path && !o.archived).sort((a, b) => b.createdAt - a.createdAt),
    /** The run a project shows, of those not archived (`currentRun`). */
    current(): (path: string) => Orchestration | null {
      return path => currentRun(this.forProject(path))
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
    canSettleTeam(): (id: string) => boolean {
      return (id) => {
        const o = this.byId(id)
        if (!o || o.archived || o.status === 'draft' || o.status === 'running' || this.generating[id]
          || this.inEnvironment[id] || !mayWrite(o)) return false
        const chats = this.chatsOf(id)
        return chats.some(c => !c.archived) && !chats.some(isBusy)
      }
    },
    statsOf(): (id: string) => OrchestrationStats | null {
      return (id) => {
        const o = this.byId(id)
        // As shown: a turn the environment's coordinator (or another computer) has under way counts as one.
        const threads = useThreads()
        return o ? statsOfRun(o, this.chatsOf(id).map(t => threads.shown(t))) : null
      }
    },
    problemsOf(): (id: string) => TeamProblem[] {
      return (id) => {
        const o = this.byId(id)
        return o ? teamProblems(o, { tracker: this.trackerState(o.projectPath).state, environment: this.coordinatorState(o.projectPath).check ?? null, remoteProviders: useProviders().remoteIds }) : []
      }
    },
    /** Whether the project can plan on GitHub, as last checked; `checking` until `checkTracker` has answered. */
    trackerState: s => (projectPath: string): TrackerInfo => s.trackers[projectPath] ?? { state: 'checking' },
    /** Messages on their way to the run's coordinator, without those its saved copy already has. */
    outboxOf(): (id: string) => OutboxMessage[] {
      return (id) => {
        const have = new Set((this.byId(id)?.messages ?? []).map(m => m.id))
        return (this.outbox[id] ?? []).filter(m => !have.has(m.id))
      }
    },
    /**
     * The person can message the run's team from here: it has started, and this window drives it, may
     * resume it, or its environment's coordinator drives it. Not while another computer drives it.
     */
    canMessage(): (id: string) => boolean {
      return (id) => {
        const o = this.byId(id)
        return !!o && canMessage(o) && (!!this.inEnvironment[id] || !this.elsewhere[id])
      }
    },
    /** The lead's chat has a turn going now: Steer now can reach it. */
    leadWorking(): (id: string) => boolean {
      return (id) => {
        const o = this.byId(id)
        const lead = o ? leadOf(o) : undefined
        const chat = lead ? useThreads().byId(o!.chats[lead.id]) : null
        return !!chat && o!.status === 'running' && isBusy(chat)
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
        if (daybreakPause(o)) {
          const review = personaOf(o, c.persona)?.role === 'reviewer'
          return t('orchestrator.engine.notes.daybreak', { persona }) + (review
            ? ' ' + t(o.settings.continueBlockedReviews ? 'orchestrator.engine.notes.daybreakContinue' : 'orchestrator.engine.notes.daybreakOption')
            : '')
        }
        switch (c.code) {
          case 'daybreak': return t('orchestrator.engine.notes.daybreak', { persona })
          case 'turnError': return c.detail
            ? t('orchestrator.engine.notes.turnError', { persona, detail: c.detail.replace(/\.$/, '') })
            : t('orchestrator.engine.notes.turnErrorPlain', { persona })
          case 'turnStopped': return t('orchestrator.engine.notes.turnStopped', { persona })
          case 'workflow': return o.note
          case 'pushFailed': return t('orchestrator.engine.notes.pushFailed', { detail: c.detail ?? '' })
          case 'unreadable': return t('orchestrator.engine.notes.unreadable', { persona, tag: c.tag ?? '' })
          case 'trackerFailed': return c.detail
            ? t('orchestrator.engine.notes.trackerFailed', { detail: c.detail.replace(/\.$/, '') })
            : t('orchestrator.engine.notes.trackerFailedPlain')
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
    /** A source import is draft-only and does not change delivery or publication preferences. */
    importDraft(projectPath: string, input: { title: string; goal: string; source: RunSource; attachments?: Attachment[] }, appendToId?: string): boolean {
      const current = this.current(projectPath)
      const source = normalizeSource(input.source)
      if (!projectPath || !source || !input.goal.trim() || appendToId && current?.id !== appendToId) return false
      if (current && (current.status !== 'draft' || this.generating[current.id] || !mayWrite(current)
        || !appendToId && (current.goal.trim() || current.title.trim() || current.goalAttachments?.length || current.source))) return false
      const goal = [current?.goal.trim(), input.goal.trim()].filter(Boolean).join('\n\n')
      const files = [...new Map([...(current?.goalAttachments ?? []), ...(input.attachments ?? [])].map(f => [f.id, f])).values()]
      if (files.length > 10 || goal.length > 20000) return false
      const draft = current ?? this.newRun(projectPath)
      return this.update(draft.id, { title: draft.title || input.title, goal, source, goalAttachments: files })
    },

    setGroups(id: string, groups: WorkerGroup[], convert = false): boolean {
      const o = this.byId(id)
      if (!o || !mayWrite(o) || this.generating[id] || !(convert ? convertDraft(o, groups) : setWorkerGroups(o, groups))) return false
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    setWorkerGroups(id: string, groups: WorkerGroup[]) { return this.setGroups(id, groups) },

    setReviewers(id: string, reviewers: Persona[]): boolean {
      const o = this.byId(id)
      if (!o || !mayWrite(o) || o.status !== 'draft' || reviewers.length >= MAX_TEAM || reviewers.some(p => p.role !== 'reviewer')) return false
      const next = [...o.personas.filter(p => p.role !== 'reviewer'), ...reviewers]
      if (new Set(next.map(p => p.id)).size !== next.length) return false
      o.personas = next
      delete this.suggestions[id]
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /** A question cannot resume a run, write into a team chat, or create a worker. */
    async askMango(id: string, question: string, attachments: Attachment[], phaseId: string, model: string,
      previous: { question: string; text: string }[] = [], shown: string[] = []) {
      const o = this.byId(id)
      if (!o || !question.trim() || attachments.length > 10) throw new Error('Choose a run and enter a question.')
      const context = runContext(o, question, phaseId, previous, shown)
      const pictures: { mime: string; data: string }[] = []
      for (const file of attachments) {
        const remoteCapture = parseEnvPath(o.projectPath) && o.phases.some(p =>
          p.evidence?.some(e => e.file?.id === file.id && e.file.path === file.path))
        if (file.kind === 'image' && remoteCapture) {
          const image = await call('chat_image', { path: file.path, base: o.projectPath })
          pictures.push({ mime: image.mime, data: image.data })
          continue
        }
        const data = await call('attachment_read', { path: file.path })
        if (file.kind === 'image') pictures.push({ mime: file.mime, data })
        else if (file.size <= 100000 && (file.mime.startsWith('text/') || file.mime === 'application/json')) {
          const excerpt = new TextDecoder().decode(Uint8Array.from(atob(data), c => c.charCodeAt(0)))
          context.prompt += '\nAttached data\n' + cleanExcerpt(excerpt, 5000)
        } else throw new Error('Ask Mango supports pictures and text files up to 100 KB.')
      }
      const result = await call('run_question', { ...askTarget(model), prompt: context.prompt, pictures })
      return { ...result, phaseId: context.phaseId, taskId: undefined as string | undefined }
    },

    async savePlan(id: string, revision: number, phases: Phase[]): Promise<boolean> {
      if (this.inEnvironment[id]) return this._submit(id, { kind: 'plan', revision, phases })
      const o = this.byId(id)
      if (!o || !mayWrite(o) || drivenRuns.has(id) || !editPlan(o, revision, phases)) return false
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    answer(runId: string, id: string, revision: number, answer: string, action: DecisionAction, attachments: Attachment[] = []) {
      return this._submit(runId, { kind: 'answer', id, revision, answer, action, attachments })
    },

    sendReview(runId: string, items: FeedbackItem[]) { return this._submit(runId, { kind: 'review', items }) },
    confirmFeedback(runId: string, id: string, reason?: string, attachments?: Attachment[]) { return this._submit(runId, { kind: 'feedback', id, reason, attachments }) },
    confirmCriterion(runId: string, phase: string, id: string, summary: string, attachments: Attachment[] = []) {
      const revision = this.byId(runId)?.phases.find(x => x.id === phase)?.revision ?? 0
      return this._submit(runId, { kind: 'criterion', phase, revision, id, summary, attachments })
    },

    async _submit(runId: string, payload: InboxPayload): Promise<boolean> {
      const o = this.byId(runId)
      if (!o || !o.format) return false
      const id = 'msg-' + crypto.randomUUID()
      if (this.inEnvironment[runId]) {
        const at = parseEnvPath(o.projectPath)
        if (!at) return false
        try {
          await call('coordinator_message', { hostId: at.hostId, instance: at.instance, runId,
            message: { id, text: payload.kind, payload } })
          for (let attempt = 0; attempt < 6; attempt++) {
            await new Promise(resolve => setTimeout(resolve, attempt ? 850 : 500))
            await syncRunsOf(o.projectPath)
            const receipt = this.byId(runId)?.receipts?.find(r => r.id === id)
            if (receipt) return receipt.accepted
          }
          return false
        } catch { return false }
      }
      const resume = o.status === 'done' && payload.kind === 'review' || o.waiting && payload.kind === 'answer'
      if (!mayWrite(o) || !applyInboxAction(o, payload, id)) return false
      if (payload.kind === 'answer') observeAnswer(o, payload.id)
      o.updatedAt = Date.now()
      this.persist(runId)
      await this._flush()
      if (resume && o.outcome?.kind !== 'incomplete' && o.status === 'paused' && !drivenRuns.has(runId)) await this._resume(runId)
      return true
    },

    /** Only the project window can create a run. An agent cannot choose a project or replace another draft. */
    fromChat(chat: Thread, goal: string, attachments: Attachment[] = [], context?: string) {
      const ws = useWorkspace()
      if (ws.chatOrchestrator === 'off' || !canDelegate(chat)) throw new Error(t('agents.orch.disabled'))
      if (goal.length > 20000) throw new Error(t('agents.orch.long'))
      if (!goal || attachments.length > 10) throw new Error(t('agents.orch.goal'))
      const run = chatRun(chat, goal)
      if (context) run.chatContext = context
      if (!this.loaded || !owns(run) || !ws.openProjects.some(p => p.path === chat.projectPath))
        throw new Error(t('agents.orch.window'))
      const open = this.forProject(chat.projectPath)
      if (open.some(o => o.status !== 'done' || !mayWrite(o)) || this._shelve(chat.projectPath))
        throw new Error(t('agents.orch.conflict'))
      run.goalAttachments = attachments.map(a => ({ ...a }))
      this.runs.push(run)
      this.persist(run.id)
      return this.byId(run.id)!
    },

    /**
     * Turns the Orchestrator on for a project: its current run, or a new draft. A remote project's environment is asked
     * first (for `LOOK_MS` at most): it may hold a run another computer made that was not read here yet.
     */
    async enable(projectPath: string): Promise<void> {
      if (this.looking[projectPath] || this.current(projectPath)) return
      if (envOf(projectPath)) {
        this.looking[projectPath] = true
        let timeout: ReturnType<typeof setTimeout> | undefined
        try {
          await Promise.race([syncRunsOf(projectPath).catch(() => {}), new Promise<void>((done) => { timeout = setTimeout(done, LOOK_MS) })])
        } finally {
          clearTimeout(timeout)
          delete this.looking[projectPath]
        }
      }
      if (!this.current(projectPath)) this.newRun(projectPath)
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
        if (blankDraft(o)) this.remove(o.id)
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
      o.settings.unattended = true
      this.runs.push(o)
      this.persist(o.id)
      return this.byId(o.id) ?? o
    },

    /**
     * Title, goal and settings, as far as the run's status allows (see the top of the file). False when nothing could
     * change. Planning on GitHub is not a setting here: `setTracker`, while a draft only.
     */
    update(id: string, patch: OrchestrationPatch): boolean {
      const o = this.byId(id)
      if (!o || !mayWrite(o)) return false
      let changed = false
      if (o.status === 'draft' && 'source' in patch) {
        o.source = normalizeSource(patch.source)
        delete o.chatContext
        changed = true
      }
      if (o.status === 'draft' && 'workflow' in patch) {
        const workflow = validateWorkflow(patch.workflow)
        if (patch.workflow && !workflow) return false
        o.workflow = workflow ?? undefined
        if (o.workflow?.readOnly) {
          o.settings.commit = false
          o.settings.workspace = 'shared'
          delete o.tracker
        }
        changed = true
      }
      if (patch.title !== undefined) { o.title = patch.title.slice(0, 200); changed = true }
      if (patch.goal !== undefined && o.status === 'draft') { delete o.policy; o.goal = patch.goal; changed = true }
      if (patch.goalAttachments && o.status === 'draft') { o.goalAttachments = patch.goalAttachments; changed = true }
      if (patch.settings && editable(o)) {
        const s = patch.settings
        if (s.mode !== undefined) o.settings.mode = s.mode
        if (s.reviewRounds !== undefined) o.settings.reviewRounds = clampRounds(s.reviewRounds)
        if (s.continueBlockedReviews !== undefined) o.settings.continueBlockedReviews = s.continueBlockedReviews
        if (o.format === 2) {
          if (o.status === 'draft') {
            if (s.workspace && !o.workflow?.readOnly) o.settings.workspace = s.workspace
            if (s.planFirst !== undefined) o.settings.planFirst = s.planFirst
          }
          if (s.signOff !== undefined) o.settings.signOff = s.signOff
          if (s.unattended !== undefined) o.settings.unattended = s.unattended || undefined
          if (s.recheckApprovers !== undefined) o.settings.recheckApprovers = s.recheckApprovers
          if (Number.isSafeInteger(s.ciWaitMs) && s.ciWaitMs! >= 0 && s.ciWaitMs! <= MAX_CI_WAIT_MS) o.settings.ciWaitMs = s.ciWaitMs || undefined
          if (s.requireTests !== undefined) o.settings.requireTests = s.requireTests
          if (s.holdBlockers !== undefined) o.settings.holdBlockers = s.holdBlockers
          if (s.earlyReview !== undefined) o.settings.earlyReview = s.earlyReview
          if (s.extraTurns !== undefined) o.settings.extraTurns = s.extraTurns
        } else if (s.parallel !== undefined) o.settings.parallel = clampParallel(s.parallel)
        if (s.commit !== undefined) o.settings.commit = !o.workflow?.readOnly && s.commit
        if (!o.settings.commit && o.tracker) {
          delete o.tracker.push
          delete o.tracker.pushPending
        }
        if (s.freshPhases !== undefined) o.settings.freshPhases = s.freshPhases
        // Driven here or in the environment: a remote project's choice, while a draft or paused.
        if (s.where !== undefined) o.settings.where = s.where === 'environment' && o.projectPath.startsWith('env://') ? 'environment' : 'here'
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
      if (!mayWrite(o) || o.format && role !== 'reviewer' || o.personas.filter(p => p.role !== 'worker').length >= MAX_TEAM) return null
      if (role === 'lead' && o.personas.some(p => p.role === 'lead')) return null
      // The run's defaults (older runs: the lead's, else the project's).
      const defaults = o.defaults ?? o.personas.find(p => p.role === 'lead') ?? useThreads().defaultsFor(o.projectPath)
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
      if (!o || !p || !editable(o) || !mayWrite(o) || o.format && (p.role === 'worker' || patch.role && patch.role !== p.role)) return false
      const { role, strictness, ...rest } = patch
      if (role !== undefined && o.status === 'draft') p.role = role
      Object.assign(p, rest)
      if (strictness !== undefined) {
        const level = clampStrictness(strictness)
        if (level) p.strictness = level
        else delete p.strictness
      }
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
      if (at < 0 || !mayWrite(o) || o.format && o.personas[at]?.role !== 'reviewer') return false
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
      if (o.format || !mayWrite(o)) return false
      o.personas = personas
      o.chats = {}
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    setPush(id: string, on: boolean) {
      const o = this.byId(id)
      if (!o?.tracker || !editable(o) || !o.settings.commit) return
      if (on) o.tracker.push = true
      else {
        delete o.tracker.push
        delete o.tracker.pushPending
      }
      o.updatedAt = Date.now()
      this.persist(id)
    },

    /** Plan on GitHub (or not): only while the run is a draft. Turning it on checks the project (`checkTracker`). */
    setTracker(id: string, on: boolean): boolean {
      const o = this.byId(id)
      if (!o || o.status !== 'draft' || on && o.workflow?.readOnly || !mayWrite(o)) return false
      if (on) {
        o.tracker ??= { kind: 'github' }
        void this.checkTracker(o.projectPath)
      } else delete o.tracker
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /**
     * Whether `projectPath` can plan on GitHub, read again (`trackers`, `trackerState`): its repository from its git remotes
     * (`gh_repo_link`; a remote project's from the remotes there), then gh on this computer, installed and signed in to its
     * host. A project with no GitHub repository says whether one can be made for it (`canCreate`).
     */
    async checkTracker(projectPath: string): Promise<TrackerInfo> {
      let info: TrackerInfo
      try {
        const link = await call('gh_repo_link', { path: projectPath })
        if (link?.provider === 'gitlab') info = { state: 'not-github' }
        else if (!link) {
          // No forge remote: a repository can be made unless a remote named origin is there (pointing elsewhere).
          let remotes: string[] = []
          try { remotes = (await call('git_branch_list', { path: projectPath })).remotes } catch { /* not a git repository yet */ }
          info = { state: 'no-repo', canCreate: !remotes.includes('origin') }
        } else {
          const repo = repoText(link)
          const gh = (await refreshHosting())?.find(c => c.id === 'gh')
          if (!gh) info = { state: 'error', repo, detail: t('orchestrator.engine.github.checkFailed', { detail: 'gh' }) }
          else if (!gh.installed) info = { state: 'no-gh', repo }
          else if (!gh.accounts.some(a => a.ok && a.host.toLowerCase() === link.host.toLowerCase())) info = { state: 'signed-out', repo }
          else info = { state: 'ready', repo }
        }
      } catch (e) {
        info = { state: 'error', detail: t('orchestrator.engine.github.checkFailed', { detail: errorWords(e) }) }
      }
      this.trackers[projectPath] = info
      return info
    },

    /** Where gh's account can make a GitHub repository: its login first, then its organisations (`owners` holds them too). */
    async repoOwners(): Promise<string[]> {
      this.owners.loading = true
      try {
        const list = await call('gh_owners', {})
        this.owners.list = list
        this.owners.error = null
        return list
      } catch (e) {
        this.owners.error = t('orchestrator.engine.github.ownersFailed', { detail: errorWords(e) })
        return this.owners.list ?? []
      } finally {
        this.owners.loading = false
      }
    },

    /**
     * Makes a GitHub repository for the project (local or in an environment) and makes it the project's `origin`
     * (`gh_repo_create`), then reads the project again (`trackerState`, the forge and git). Only ever from the person's
     * own click: nothing in Mango calls it by itself.
     */
    async createRepository(projectPath: string, opts: { owner: string; name: string; private: boolean }): Promise<CreateRepositoryResult> {
      try {
        const made = await call('gh_repo_create', { path: projectPath, owner: opts.owner, name: opts.name, private: opts.private })
        await this.checkTracker(projectPath)
        void useForge().read(projectPath)
        void import('~/stores/git').then(m => m.refreshGit(projectPath)).catch(() => {})
        return { ok: true, repo: made.repo, url: made.url, ...(made.problem ? { problem: made.problem } : {}) }
      } catch (e) {
        return { ok: false, problem: t('orchestrator.engine.github.createFailed', { detail: errorWords(e) }) }
      }
    },

    /** What new personas start on (drafts only). */
    setDefaults(id: string, defaults: OrchestrationDefaults): boolean {
      const o = this.byId(id)
      if (!o || o.status !== 'draft' || !defaults.model.trim()) return false
      o.defaults = { agent: defaults.agent, model: defaults.model, effort: defaults.effort ?? null }
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /** Puts every persona on the run's defaults (where personas may be edited: draft, paused, failed). */
    applyDefaults(id: string): boolean {
      const o = this.byId(id)
      if (!o || !o.defaults || !editable(o)) return false
      for (const p of o.personas) Object.assign(p, { agent: o.defaults.agent, model: o.defaults.model, effort: o.defaults.effort ?? null })
      if (o.workerGroups) for (const group of o.workerGroups) Object.assign(group, o.defaults)
      o.updatedAt = Date.now()
      this.persist(id)
      return true
    },

    /** Only change sidebar marks. A paused or failed run keeps its outcome and can still resume. */
    setTeamStatus(id: string, status: 'working' | 'done') {
      const o = this.byId(id)
      if (!o || !this.canSettleTeam(id) || drivenRuns.has(id)) return
      const threads = useThreads()
      for (const chat of this.chatsOf(id)) {
        if (!chat.archived) threads.setStatus(chat.id, status)
      }
      if (status === 'done') threads.closeTab(orchestratorTabId(o.projectPath))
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
      // Its team's chats are not all here yet: it goes with them, once they are.
      if (threads.loading) { void threads.whenLoaded().then(() => this.remove(id, opts)); return true }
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
      // Its issues exist in the preview's GitHub, so a resumed demo goes on writing to them.
      if (o.tracker && !isTauri()) seedMockIssues(o.projectPath, o)
      this.runs.push(o)
      const demo = this.byId(o.id) ?? o
      if (import.meta.dev && !isTauri()) void seedDemoScreens(demo).catch(console.error)
      this.persist(o.id)
      return demo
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
        if (o.status === 'paused' && mayWrite(o)) interruptAttempts(o)
        const at = this.runs.findIndex(x => x.id === o.id)
        if (at >= 0 && (drivenRuns.has(o.id) || this.runs[at]!.updatedAt >= o.updatedAt)) continue
        if (at >= 0) this.runs[at] = o
        else this.runs.push(o)
        if (import.meta.dev && !isTauri() && o.id.startsWith('o-demo-')) void seedDemoScreens(this.byId(o.id)!).catch(console.error)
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
      this._attachRemote()
      this._schedule()
    },

    /** Mirror remote projects' runs into their environments (`utils/remoteRuns.ts`), once. */
    _attachRemote() {
      if (remoteAttached) return
      remoteAttached = true
      attachRemoteRuns({
        byId: id => this.byId(id),
        runs: () => this.runs,
        drivenHere: id => drivenRuns.has(id),
        handedToEnvironment: id => handed.has(id),
        adopt: items => this._adoptRemote(items),
        setElsewhere: (id, on) => {
          if (on) this.elsewhere[id] = true
          else delete this.elsewhere[id]
        },
        drop: ids => this._dropRemote(ids),
        lost: (id) => { void this.stop(id) },
      })
    },

    /**
     * Copies read from a remote project's environment: new runs, or newer than the ones here (never one driven here).
     * Saved here as read, also one driven elsewhere (the window owning its project saves it, `_flush`): the copy on disk
     * must never fall behind what this computer was shown, or a restart brings back an older one.
     */
    _adoptRemote(items: { run: Orchestration; elsewhere: boolean; driver?: string | null }[]): Orchestration[] {
      const out: Orchestration[] = []
      for (const { run, elsewhere, driver } of items) {
        if (drivenRuns.has(run.id) || removed.has(run.id)) continue
        if (driver === ENVIRONMENT && run.status === 'running' && elsewhere) {
          this.inEnvironment[run.id] = true
        } else {
          delete this.inEnvironment[run.id]
          handed.delete(run.id)
          if (run.status !== 'running') delete this.pausing[run.id]
        }
        if (elsewhere) this.elsewhere[run.id] = true
        else delete this.elsewhere[run.id]
        const at = this.runs.findIndex(o => o.id === run.id)
        if (at >= 0) this.runs[at] = run
        else this.runs.push(run)
        importedCopies.set(run.id, JSON.stringify(run))
        dirty.add(run.id)
        out.push(this.byId(run.id)!)
        if (!elsewhere && run.noteCode?.code === 'coordinatorGone') setTimeout(() => void this._reopen(run.id), REOPEN_DELAY_MS)
      }
      if (out.length) this._schedule()
      return out
    },

    /** Runs deleted in their environment (by another computer): gone here too, their team's chats kept as they are. */
    _dropRemote(ids: string[]) {
      for (const id of ids) {
        if (drivenRuns.has(id) || this.generating[id]) continue
        const at = this.runs.findIndex(o => o.id === id)
        if (at < 0) continue
        this.runs.splice(at, 1)
        delete this.elsewhere[id]
        removed.add(id)
        dirty.add(id)
      }
      this._schedule()
    },

    /** Before a run is started or resumed: read its environment's copy first (a remote project's), so two computers do not both drive it. */
    async _syncRemote(id: string) {
      const o = this.byId(id)
      if (o) await syncRunsOf(o.projectPath).catch(() => {})
    },

    /** Saves one run (`id`) or all of them (none given: also how removals reach the disk). */
    persist(id?: string) {
      if (id) {
        dirty.add(id)
        const run = this.byId(id)
        if (run) signalRunSave(run)
      } else {
        sweep = true
        for (const run of this.runs) signalRunSave(run)
      }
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
      const localChanges: ChatRow[] = []
      const remove: string[] = []
      for (const id of ids) {
        const o = this.byId(id)
        const imported = importedCopies.get(id)
        importedCopies.delete(id)
        if (!o) {
          if (removed.has(id)) { remove.push(id); saved.delete(id) }
          continue
        }
        const before = JSON.stringify(o)
        // A copy driven elsewhere is saved here only as it was read (never sent back: not a local change).
        if (!mayWrite(o) && !(before === imported && owns(o))) continue
        if (saved.get(id) === before) continue
        if (o.format === 2 && before !== imported) o.revision = (o.revision ?? 0) + 1
        const data = JSON.stringify(o)
        const row = { id, projectPath: o.projectPath, updatedAt: o.updatedAt, data }
        upsert.push(row)
        if (before !== imported) localChanges.push(row)
        saved.set(id, data)
      }
      if (!upsert.length && !remove.length) return queue
      queue = queue.then(() => call('orchestrations_save', { upsert, remove }).then(
        () => {
          // A refused local write must never make this window the remote driver.
          noteRunsSaved(localChanges, remove)
          for (const id of remove) removed.delete(id)
          for (const r of upsert) saveErrors.delete(r.id)
        },
        (e) => {
          // Sent again with the next save.
          for (const r of upsert) { saved.delete(r.id); dirty.add(r.id); saveErrors.add(r.id) }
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
      await useThreads().whenLoaded()
      await this.load()
      const o = this.byId(id)
      if (!o) return false
      const failWith = (reason: string) => { this.generateError[id] = reason; return false }
      if (o.status !== 'draft' || !mayWrite(o)) return failWith(t('orchestrator.engine.generate.notDraft'))
      if (opts.merge === 'add' && o.personas.filter(p => p.role !== 'worker').length >= MAX_TEAM) return failWith(t('orchestrator.engine.generate.full'))
      delete this.suggestions[id]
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
        const ask = async ({ prompt, attachments }: ReturnType<typeof withGoalAttachments>) => {
          try {
            return await threads.runJob(chatId, prompt, { attachments, onStart: () => casting.set(id, chatId) })
          } finally {
            casting.delete(id)
          }
        }
        // The writer is the dialog's pick; the personas it writes start on the run's defaults.
        const defaults = o.defaults ?? { agent: opts.agent, model: opts.model, effort: opts.effort ?? null }
        const read = (r: TurnResult) => parseReviewers(r.text, defaults) ?? (r.full ? parseReviewers(r.full, defaults) : null)
        const failed = (r: TurnResult) => failWith(r.status === 'stopped'
          ? t('orchestrator.engine.generate.stopped')
          : r.error ? t('orchestrator.engine.generate.failed', { detail: r.error }) : t('orchestrator.engine.generate.failedPlain'))
        const files = opts.attachments ?? o.goalAttachments ?? []
        if (files.length > 10) return failWith(t('orchestrator.engine.generate.full'))
        const brief = opts.description.trim() || o.goal.trim()
        let r = await ask(withGoalAttachments({ ...o, goalAttachments: files }, reviewerPrompt(brief, opts.count)))
        if (r.status !== 'done') return failed(r)
        let team = read(r)
        if (!team) {
          r = await ask({ prompt: repairPrompt('mango-team') })
          if (r.status !== 'done') return failed(r)
          team = read(r)
        }
        if (!team) return failWith(t('orchestrator.engine.generate.unreadable'))
        const now = this.byId(id)
        if (!now || now.status !== 'draft') return failWith(t('orchestrator.engine.generate.notDraft'))
        this.suggestions[id] = team.slice(0, Math.min(11, Math.max(1, opts.count)))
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
      await useThreads().whenLoaded()
      await this.load()
      await this._syncRemote(id)
      const first = this.byId(id)
      if (!first || first.status !== 'draft' || !mayWrite(first)) return
      delete this.startErrors[id]
      if (!first.format && first.personas.some(p => p.role === 'worker')) {
        this.startErrors[id] = 'Review the worker groups before converting this draft.'
        return
      }
      if (!first.format && !convertDraft(first, [])) return
      if (first.settings.planFirst && !enforcesReadOnly(leadOf(first)) ||
        first.workflow?.readOnly && first.personas.some(p => !enforcesReadOnly(p))) {
        this.startErrors[id] = 'Choose Codex for read-only planning and read-only workflow participants.'
        return
      }
      if (first.workflow && !validateWorkflow(first.workflow)) {
        this.startErrors[id] = 'Review the workflow stages before starting.'
        return
      }
      if (first.settings.workspace && first.settings.workspace !== 'shared' && first.workerGroups?.length) {
        try {
          await this._workspace(first, { op: 'preflight', run: id, phase: 'preflight' })
        } catch (e) { this.startErrors[id] = errorWords(e); return }
      }
      // Planning on GitHub: the project is checked again now, and the run keeps the repository it starts on.
      if (first?.status === 'draft' && mayWrite(first)) preparePolicy(first)
      const tracker = first && needsRepository(first) ? await this.checkTracker(first.projectPath) : null
      if (first?.settings.where === 'environment') return this._handOver(id, 'start')
      const o = this.byId(id)
      if (!o || o.status !== 'draft' || teamProblems(o, { tracker: tracker?.state, remoteProviders: useProviders().remoteIds }).length || drivenRuns.has(id) || this.generating[id] || !mayWrite(o)) return
      if (tracker?.repo) pinRepository(o, tracker.repo)
      startRun(o)
      this.persist(id)
      void this._drive(id)
    },

    /**
     * The person's message to the team (`addMessage`): the lead takes it before the next job and may revise the plan;
     * later prompts carry it. `now` (Steer now): it also goes into the lead's turn going at the moment, when that turn
     * can take it. `goal`: the text is the run's new goal. A run its environment's coordinator drives gets it through
     * the run's inbox there (`coordinator_message`). Resolves `steered` when the lead's turn took it, `sent` when it
     * waits for the lead, or an error in the person's words.
     */
    async sendMessage(id: string, text: string, opts: { now?: boolean; goal?: boolean; recipient?: string; task?: string; attachments?: Attachment[] } = {}): Promise<{ ok: 'sent' | 'steered' } | { error: string }> {
      // Another computer may have resumed a finished run since we last saw it.
      if (this.byId(id)?.status === 'done') await this._syncRemote(id)
      const o = this.byId(id)
      const body = text.trim()
      if (!o || !body || !this.canMessage(id) || body.length > (opts.goal ? 20000 : 4000) || opts.goal && opts.recipient ||
        opts.recipient && opts.recipient !== 'team' && !personaOf(o, opts.recipient)) return { error: t('orchestrator.messages.cannot') }
      const { recipient, task, attachments } = opts
      const steer = !!opts.now && !recipient && !attachments?.length
      if (this.inEnvironment[id]) {
        const at = parseEnvPath(o.projectPath)
        if (!at) return { error: t('orchestrator.messages.cannot') }
        const pending: OutboxMessage = { id: `msg-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text: body, at: Date.now(), ...(opts.goal ? { goal: true } : {}) }
        ;(this.outbox[id] ??= []).push(pending)
        try {
          await call('coordinator_message', { hostId: at.hostId, instance: at.instance, runId: id, message: {
            id: pending.id, text: body, goal: !!opts.goal, steer, payload: { kind: 'message', recipient, task, attachments },
          } })
        } catch (e) {
          this.outbox[id] = (this.outbox[id] ?? []).filter(m => m.id !== pending.id)
          return { error: t('orchestrator.messages.notSent', { detail: errorWords(e) }) }
        }
        // The coordinator reads its inbox about every second: its saved copy shows the message soon after.
        setTimeout(() => void syncRunsOf(o.projectPath).catch(() => {}), 2500)
        return { ok: 'sent' }
      }
      if (!mayWrite(o)) return { error: t('orchestrator.messages.cannot') }
      const followUp = o.status === 'done'
      const added = addMessage(o, body, { goal: !!opts.goal, recipient, task, attachments })
      if (!added) return { error: t(opts.goal ? 'orchestrator.messages.sameGoal' : 'orchestrator.messages.cannot') }
      this.persist(id)
      if (followUp || o.waiting && o.outcome?.kind !== 'incomplete' && !recipient && !o.decisions?.some(d => d.kind === 'plan' && d.status === 'pending')) {
        // If GitHub is still closing the run's issue, _drive resumes it after that last write.
        if (!drivenRuns.has(id)) void this._resume(id)
        return { ok: 'sent' }
      }
      const lead = leadOf(o)
      const chat = lead ? o.chats[lead.id] : undefined
      if (steer && controls.has(id) && chat && await useThreads().steerTurn(chat, liveMessagePrompt(added))) {
        const m = this.byId(id)?.messages?.find(x => x.id === added.id)
        if (m) {
          m.steered = Date.now()
          this.persist(id)
        }
        return { ok: 'steered' }
      }
      return { ok: 'sent' }
    },

    /**
     * Asks the run to pause: nothing new starts, the turns still going finish and their results count, then it is
     * paused (`pausing[id]` meanwhile).
     */
    async pause(id: string) {
      const o = this.byId(id)
      if (!o) return
      if (this.inEnvironment[id]) {
        this.pausing[id] = true
        await this._control(id, 'pause')
        return
      }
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
    async resume(id: string, recheck = false) {
      await useThreads().whenLoaded()
      await this.load()
      const offered = this.byId(id)
      const at = offered?.updatedAt
      await this._syncRemote(id)
      if (recheck && (!offered || this.byId(id) !== offered || offered.updatedAt !== at)) return
      return this._resume(id, recheck)
    },

    /** "Decide for me" runs that Mango's closing interrupted go on by themselves, once the projects are open. */
    reopen() {
      const open = new Set(useWorkspace().openProjects.map(p => p.path))
      for (const o of this.runs) {
        // One its environment's coordinator drives is judged by the copy there (`_adoptRemote`), never by this one.
        if (o.noteCode?.code !== 'closed' || o.settings.where === 'environment' || !open.has(o.projectPath)) continue
        setTimeout(() => void this._reopen(o.id), REOPEN_DELAY_MS)
      }
    },

    /** Until it goes on, the person decides otherwise or too much time has passed. */
    async _reopen(id: string) {
      try { await this._tryReopen(id) } catch (e) { console.warn('The run could not go on by itself yet:', e) }
      const o = this.byId(id)
      const r = reopening.get(id)
      clearTimeout(r?.timer)
      if (!o || drivenRuns.has(id) || this.inEnvironment[id] || !interrupted(o, Date.now())) return void reopening.delete(id)
      const tries = r?.tries ?? 0
      reopening.set(id, { tries: tries + 1, timer: setTimeout(() => void this._reopen(id), LONG_WAITS[Math.min(tries, LONG_WAITS.length - 1)]) })
    },

    async _tryReopen(id: string) {
      const before = this.byId(id)
      if (!before?.settings.unattended || drivenRuns.has(id)) return
      // Another computer may drive it by now: without the copy there, nobody goes on by themselves.
      await this._syncRemote(id)
      if (!runsReadable(before.projectPath)) return
      const o = this.byId(id)
      if (!o || drivenRuns.has(id) || this.inEnvironment[id] || !mayWrite(o) || !reopens(o, Date.now())) return
      this.persist(id)
      return this._resume(id)
    },

    async _resume(id: string, recheck = false) {
      // A persona's chat not read yet would be made anew.
      await useThreads().whenLoaded()
      const o = this.byId(id)
      if (!o || o.archived || (o.status !== 'paused' && o.status !== 'failed') || drivenRuns.has(id) || !mayWrite(o)) return
      if (recheck ? !canRecheck(o) : !resumable(o, nextJob(o))) return
      preparePolicy(o)
      if (o.settings.where === 'environment') return this._handOver(id, 'resume', recheck)
      const at = o.updatedAt
      if (needsRepository(o)) {
        const link = await this.checkTracker(o.projectPath)
        if (link.state === 'ready' && link.repo) {
          if (o.tracker) o.tracker.repo = link.repo
          if (o.policy) o.policy.origin = link.repo
        }
        if ((o.status !== 'paused' && o.status !== 'failed') || drivenRuns.has(id) || !mayWrite(o)) return
      }
      if (o !== this.byId(id) || (recheck ? at !== o.updatedAt || !requestRecheck(o) : !resumable(o, nextJob(o)))) return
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
      if (this.inEnvironment[id]) {
        this.pausing[id] = true
        await this._control(id, 'stop')
        return
      }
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

    /**
     * What the project's environment has for a run driven there (`coordinator_check`: Node, the agents' CLIs, gh), read
     * again (`coordinators`, `coordinatorState`); what is missing shows as `teamProblems`.
     */
    async checkCoordinator(projectPath: string): Promise<CoordinatorInfo> {
      const at = parseEnvPath(projectPath)
      if (!at) return (this.coordinators[projectPath] = { state: 'local' })
      let info: CoordinatorInfo
      try {
        const check = await call('coordinator_check', { hostId: at.hostId, instance: at.instance, dir: at.dir })
        info = { state: 'ready', check }
      } catch (e) {
        info = { state: 'error', detail: t('orchestrator.engine.environment.checkFailed', { detail: errorWords(e) }) }
      }
      this.coordinators[projectPath] = info
      return info
    },

    /**
     * Start or Resume a run driven in its environment: checked, marked running and sent there naming the environment as
     * its driver, then its coordinator is started (with the provider ids the team uses: the backend hands their keys
     * over itself). Nothing is driven here; from then on this window only reads the run and its chats.
     */
    async _handOver(id: string, how: 'start' | 'resume', recheck = false) {
      const first = this.byId(id)
      const atOffer = first?.updatedAt
      const at = parseEnvPath(first?.projectPath)
      if (!first || !at || drivenRuns.has(id) || this.generating[id] || this.inEnvironment[id] || !mayWrite(first)) return
      const env = await this.checkCoordinator(first.projectPath)
      const o = this.byId(id)
      if (!o || o.archived || env.state !== 'ready' || !mayWrite(o)) return
      if (how === 'start' ? o.status !== 'draft' : o.status !== 'paused' && o.status !== 'failed') return
      const remoteProviders = useProviders().remoteIds
      if (teamProblems(o, { environment: env.check ?? null, remoteProviders }).length) return
      // A coordinator of this run still there (one Mango thought gone, or another computer's): nothing is written over its
      // copy, which is read again instead. The environment refuses that write too (`busy`), this only spares the try.
      const alive = await call('coordinator_alive', { hostId: at.hostId, instance: at.instance, runId: id }).catch(() => false)
      if (alive) {
        this.startErrors[id] = 'A coordinator is still running this run in the environment. Mango read its copy again.'
        await syncRunsOf(o.projectPath).catch(() => {})
        return
      }
      if (this.byId(id) !== o || !mayWrite(o) || this.inEnvironment[id]) return
      if (how === 'start' ? o.status !== 'draft' : o.status !== 'paused' && o.status !== 'failed') return
      delete this.startErrors[id]
      if (needsRepository(o)) {
        // The repository is read from the project's remotes there, as the coordinator's gh will. Read again on Resume:
        // the project may have been renamed or transferred since the run started.
        const link = await call('gh_repo_link', { path: o.projectPath }).catch(() => null)
        if (link?.provider === 'github') {
          const repo = repoText(link)
          if (o.tracker) o.tracker.repo = repo
          if (o.policy) o.policy.origin = repo
        }
      }
      if (this.byId(id) !== o || o !== first || !mayWrite(o) || this.inEnvironment[id] || drivenRuns.has(id)) return
      if (how === 'start') startRun(o)
      else {
        if (recheck ? atOffer !== o.updatedAt || !requestRecheck(o) : !resumable(o, nextJob(o))) return
        resumeRun(o)
      }
      handed.add(id)
      this.persist(id)
      try {
        // The envelope naming the environment is there before the coordinator reads it.
        await this._flush()
        if (saveErrors.has(id)) throw new Error('Could not save this run on disk.')
        await flushDriver(o, true)
        // Exactly the providers the team uses that may run in remote environments (`teamProblems` refused any other).
        const providers = [...new Set(o.personas.map(p => p.agent).filter((a): a is ProviderId => isProvider(a) && remoteProviders.includes(a)))]
        await call('coordinator_start', { hostId: at.hostId, instance: at.instance, dir: at.dir, runId: id, providers })
        this.inEnvironment[id] = true
        this.elsewhere[id] = true
        handed.delete(id)
      } catch (e) {
        handed.delete(id)
        const now = this.byId(id)
        // Only this window's own copy: one read from the environment meanwhile (its coordinator drives it) is left as read.
        if (now === o && now.status === 'running' && !this.inEnvironment[id]) {
          pauseRun(now, `The coordinator could not start in the environment: ${errorWords(e)}.`, Date.now(), false,
            now.settings.unattended ? { code: 'coordinatorGone' } : undefined)
          this.persist(id)
          // Started by the person: nothing else tries it again.
          if (now.settings.unattended && !reopening.has(id)) {
            reopening.set(id, { tries: 1, timer: setTimeout(() => void this._reopen(id), LONG_WAITS[0]) })
          }
        }
      }
    },

    /** Pause or Stop for a run driven in its environment (`coordinator_control`). */
    async _control(id: string, command: 'pause' | 'stop') {
      const at = parseEnvPath(this.byId(id)?.projectPath)
      if (!at) return
      try {
        await call('coordinator_control', { hostId: at.hostId, instance: at.instance, runId: id, command })
      } catch (e) {
        delete this.pausing[id]
        console.warn('Mango could not reach the coordinator:', e)
        return
      }
      // Its saved copy says how it ended: look sooner than the minute.
      const env = envOf(this.byId(id)?.projectPath)
      if (env) setTimeout(() => void syncRunsOf(this.byId(id)?.projectPath ?? ''), command === 'stop' ? 3000 : 1500)
    },

    /** A manual resolution belongs to one workspace snapshot. Git verifies it again on Resume. */
    async resolveWorkspace(id: string, phaseId: string, taskId: string, expected?: string) {
      const o = this.byId(id)
      const p = o?.phases.find(x => x.id === phaseId)
      const task = p?.tasks?.find(x => x.id === taskId)
      if (!o || !mayWrite(o) || drivenRuns.has(id) || o.status !== 'paused' || o.archived || !p ||
        task?.integration !== 'conflict' || !task.workspace?.result || o.workflow?.readOnly ||
        o.settings.mode === 'plan' || o.settings.planFirst && (!o.plan || o.plan.approved !== o.plan.revision)) return
      const { changes } = await this._workspace(o, { op: 'snapshot', run: id, phase: phaseId })
      if (!changes || this.byId(id) !== o || o.status !== 'paused' || drivenRuns.has(id) || !mayWrite(o)) return
      p.changes = changes
      if (!expected) return changes
      if (expected !== changes.current || !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(expected)) return
      task.resolvedTree = expected
      task.integration = 'pending'
      invalidate(p)
      o.updatedAt = Date.now()
      this.persist(id)
      await this._flush()
      return changes
    },

    /** `authorize` comes with `open` and `integrate` and is called again right before the command (`git.runWorkspace`). */
    async _workspace(o: Orchestration, request: WorkspaceRequest, authorize?: () => void) {
      const path = o.projectPath
      const at = parseEnvPath(path)
      const paths = [path]
      const task = o.phases.find(p => p.id === request.phase)?.tasks?.find(t => t.id === request.task)
      if (task?.workspace) paths.push(at ? envPath({ ...at, dir: task.workspace.path }) : task.workspace.path)
      return useGit().runWorkspace(path, paths, request, authorize)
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
      const checkpoint = async () => {
        if (control.stopping || this.byId(id) !== o || !mayWrite(o)) throw new Error('The active driver changed.')
        this.persist(id)
        await this._flush()
        if (saveErrors.has(id)) throw new Error('Could not save this run. Check available disk space and resume.')
        if (parseEnvPath(o.projectPath)) await flushDriver(o, false)
        if (control.stopping || this.byId(id) !== o || !mayWrite(o)) throw new Error('The active driver changed.')
      }
      // Read again after the session's own save and right before it changes the checkout.
      /** This window still drives the run: read by every mutation's authorization, after any save it waited on. */
      const owned = () => this.byId(id) === o && mayWrite(o)
      const work = workspaceSession(o, (request, authorize) => this._workspace(o, request, authorize), checkpoint,
        () => control.stopping || control.pausing || !owned())
      let end: DriveEnd
      try {
        end = await drive(o, {
          control,
          checkpoint,
          integrate: work.integrate,
          save: () => this.persist(id),
          owns: owned,
          workflow: (repo, action, authorize) => useGit().workflow(o.projectPath, repo ?? null, action, authorize),
          // The engine checked before its awaited save. Read again at the last moment before the one command that reads
          // and pushes in the backend, as the coordinator does right before its push (`coordinator.ts`).
          push: (repo) => {
            if (control.stopping || control.pausing || !owned() || o.status !== 'running' || !o.tracker?.pushPending ||
              o.tracker.repo !== repo || waitingMessages(o).length || o.decisions?.some(d => d.status === 'pending')) {
              return Promise.reject(new Error('The run changed before the push.'))
            }
            return call('gh_repo_push', { path: o.projectPath, repo })
          },
          async saveScreenshot(path) {
            const image = await call('chat_image', { path, base: o.projectPath })
            if (image.mime !== 'image/png' && image.mime !== 'image/jpeg') throw new Error('Unsupported screenshot')
            const name = image.mime === 'image/png' ? 'phase.png' : 'phase.jpg'
            const file = await call('attachment_save', { name, data: image.data })
            const at = parseEnvPath(o.projectPath)
            if (at) file.path = await call('attachment_put_remote', { hostId: at.hostId, instance: at.instance, path: file.path })
            return file
          },
          runTurn: async (persona, prompt, opts, current, observer) => {
            const workspace = await work.before(opts?.phase, opts?.task)
            const cancelled = () => control.stopping || control.pausing || this.byId(id) !== o || !mayWrite(o) || !!current && !current()
            if (cancelled()) return { status: 'stopped', text: '', notStarted: true } as TurnResult
            // Checks that already passed on exactly this content (`utils/runEvidence.ts`): the job is told, never made to rerun.
            const phase = opts?.phase
            const offered = o.format && phase && !opts?.task?.isolated ? reusableEvidence(phase) : []
            const matching = offered.length ? matchingEvidence(offered, await work.verify(phase!, verifyCommands(offered))) : []
            if (cancelled()) return { status: 'stopped', text: '', notStarted: true } as TurnResult
            const note = reuseNote(matching, p => personaOf(o, p)?.name || p, personaOf(o, persona)?.role === 'reviewer')
            const result = await this._turn(id, persona, note ? prompt + '\n\n' + note : prompt, control, started, opts, workspace?.path, workspace?.branch, cancelled, observer)
            if (!control.stopping && result.status === 'done') {
              const ids = await work.after(phase, opts?.task, verifyCommands(result.checks ?? [], matching))
              const turn = turnsOf.get(result)
              if (result.checks && turn) result.checks = [...observedResults(result.checks, ids), ...reusedResults(matching, turn, ids)]
            }
            return result
          },
          // Also for a run that has none yet: the person may ask for issues and pull requests on the way.
          tracker: this._tracker(id),
          async connect() {
            const link = await call('gh_repo_link', { path: o.projectPath })
            return link?.provider === 'github' ? repoText(link) : null
          },
        })
      } catch (e) {
        // The engine itself never throws; this is the last line.
        interruptAttempts(o)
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
      const saved = this.byId(id)
      if (end.kind === 'done' && saved?.status === 'paused' && saved === o && saved.outcome?.kind !== 'incomplete') return this._resume(id)
      try {
        const title = titleOf(o) || 'Mango'
        const result = o.outcome?.kind
        if (end.kind === 'done') notifyRun(result === 'exceptions' || result === 'unverified' ? result : 'done', title)
        else if (end.kind === 'paused' && result === 'incomplete') notifyRun('incomplete', title)
        else if (end.kind === 'failed') notifyRun('failed', title, this.noteOf(id) ?? undefined)
        else if (end.kind === 'paused' && end.by === 'engine') notifyRun('paused', title, this.noteOf(id) ?? undefined)
      } catch { /* a notification never breaks a run */ }
    },

    /** One turn of a run's job in the persona's chat (made on first need, following the persona). */
    async _turn(runId: string, personaId: string, prompt: string, control: Control, started: Set<string>,
      opts: { fresh?: boolean; part?: number; attachments?: Attachment[]; phase?: Phase; task?: PhaseTask; readOnly?: boolean } = {},
      folder?: string, branch?: string, cancelled = () => control.stopping, observer?: TurnObserver): Promise<TurnResult> {
      const o = this.byId(runId)
      const p = o ? personaOf(o, personaId) : undefined
      // Refused before any agent received the prompt: `notStarted`, so a manual recheck keeps the person's authorization.
      const refused = (error: string): TurnResult => ({ status: 'error', text: '', error, notStarted: true })
      if (!o || !p) return refused('This persona is no longer in the team')
      if (opts.readOnly && !enforcesReadOnly(p)) return refused('Choose Codex for read-only execution.')
      const threads = useThreads()
      let chat: Thread
      try {
        chat = this._chatFor(o, p, opts.readOnly)
        const at = parseEnvPath(o.projectPath)
        const cwd = folder ? (at ? envPath({ ...at, dir: folder }) : folder) : o.projectPath
        if ((chat.worktree || o.projectPath) !== cwd) {
          if (isBusy(chat)) throw new Error('Wait for the worker chat to finish before changing worktrees.')
          threads.startFreshConversation(chat.id, '')
          await threads.moveToWorktree(chat.id, cwd, branch ?? null)
        }
      } catch (e) {
        // A worker whose chat cannot move must resume this assignment. Reporting
        // a failed turn would hand it to the lead without even dispatching it.
        if (opts.task) throw e
        return refused(e instanceof Error ? e.message : String(e))
      }
      let offset = chat.messages.length
      // Start each conversation with the goal files and anything the standing instructions had to cut.
      const input = jobInput(o, p, prompt, !chat.sessionId || !!opts.fresh)
      // A new conversation for this part of the run (`settings.freshPhases`): the chat says so, in the person's language.
      const phase = opts.part !== undefined && opts.part >= 0 && opts.part < AFTER_PHASES ? o.phases[opts.part] : undefined
      const fresh = !opts.fresh ? undefined : phase
        ? t('orchestrator.engine.fresh.phase', { n: (opts.part ?? 0) + 1, title: phase.title })
        : t('orchestrator.engine.fresh.after')
      let reserved = false
      let dispatched = false
      let releaseDispatch: (() => void) | undefined
      try {
        const job = withGoalAttachments({ ...o, goalAttachments: opts.attachments }, input.prompt)
        const attachments = [...new Map([...(input.attachments ?? []), ...(job.attachments ?? [])].map(f => [f.id, f])).values()]
        const result = await threads.runJob(chat.id, job.prompt, { attachments, cancelled, onStart: () => {
          reserved = true
          started.add(chat.id)
          offset = chat.messages.length - 1
        }, onDispatch: () => {
          dispatched = true
          if (!o.format) releaseDispatch = observeLegacyDispatch(o, personaId, chat, observer?.scope)
          observer?.started(chat.model ?? undefined)
        }, unattended: !!o.settings.unattended, ...(fresh !== undefined ? { fresh } : {}) })
        // Refused before the chat was reserved. The store marks later refusals itself.
        if (!reserved && result.status === 'stopped') return { ...result, notStarted: true } as TurnResult
        // Failed before the adapter was entered (`onDispatch`: the chat was gone, its worktree, provider or CLI could not be
        // prepared): no agent received the prompt. Once dispatch began, a failure stays a turn that may have run.
        if (result.status === 'error' && !dispatched) return { ...result, notStarted: true } as TurnResult
        const turn = chat.messages.slice(offset)
        const end = turn.findIndex(m => m.role === 'agent' && !!m.outcome)
        if (end >= 0) turn.length = end + 1
        if (dispatched) observer?.ended(result.status, turn[end]?.usage)
        if (result.status === 'done' && o.format && !result.stoppedWork?.length) result.checks = observedChecks(opts.phase, turn,
          cliOf(p.agent) === 'claude' ? { dir: folder ?? parseEnvPath(o.projectPath)?.dir ?? o.projectPath, before: chat.messages.slice(0, offset) } : undefined)
        turnsOf.set(result, turn)
        if (!isTauri() && managed(o) && o.settings.commit && result.status === 'done' && !result.text.includes('mango-fixes') && ['build', 'fix'].includes(mockJobOf(prompt) ?? '')) {
          previewRepo(o.projectPath).commit()
        }
        return result
      } finally {
        releaseDispatch?.()
        started.delete(chat.id)
      }
    },

    /**
     * GitHub for the engine (`orchestrationTracker.ts`): the `gh_issue_*` commands on the run's project, pinned to the
     * repository it started on. Issues Mango makes are also linked to the lead's chat (the Pull requests window lists them).
     */
    _tracker(runId: string): TrackerDeps {
      const at = () => {
        const o = this.byId(runId)
        if (!o) throw new Error('The run is gone.')
        return { path: o.projectPath, repo: o.tracker?.repo ?? null }
      }
      return {
        create: async (title, body, labels) => {
          const made = await call('gh_issue_create', { ...at(), title, body, labels })
          this._linkIssue(runId, made, title)
          return made
        },
        comment: (number, body) => call('gh_issue_comment', { ...at(), number, body }),
        close: (number, notPlanned) => call('gh_issue_close', { ...at(), number, ...(notPlanned ? { notPlanned: true } : {}) }),
        edit: (number, body, title) => call('gh_issue_edit', { ...at(), number, body, ...(title ? { title } : {}) }),
        read: number => call('gh_issue_read', { ...at(), number }),
        find: marker => call('gh_issue_find', { ...at(), marker }),
      }
    },

    /** An issue Mango made for the run, linked to the lead's chat (best effort). */
    _linkIssue(runId: string, issue: IssueRef, title: string) {
      const o = this.byId(runId)
      const lead = o?.personas.find(p => p.role === 'lead')
      const chatId = o && lead ? o.chats[lead.id] : undefined
      const m = /^https:\/\/([^/]+)\/([^/]+)\/([^/]+)\/issues\/(\d+)/.exec(issue.url)
      if (!chatId || !m) return
      const [, host, owner, repo] = m as unknown as [string, string, string, string]
      const link: LinkedItem = {
        key: `${host}/${owner}/${repo}#${issue.number}`.toLowerCase(), kind: 'issue', url: issue.url, host, owner, repo,
        number: issue.number, title, state: 'open', source: 'agent', linkedAt: Date.now(),
      }
      try { useThreads().link(chatId, link) } catch { /* a link is a convenience */ }
    },

    /**
     * The persona's chat in the run: the one it has, else a new one (also when the person deleted it). It follows the
     * persona's name, agent, model and effort and the run's mode (edited while paused).
     */
    _chatFor(o: Orchestration, p: Persona, readOnly = false): Thread {
      const threads = useThreads()
      let chat = threads.byId(o.chats[p.id])
      if (chat?.team?.run !== o.id || chat.team.persona !== p.id) chat = null
      chat ??= threads.threads.find(x => x.team?.run === o.id && x.team.persona === p.id) ?? null
      if (readOnly && chat && isBusy(chat)) throw new Error('The lead is busy in another turn.')
      const want = { title: p.name, agent: p.agent, model: p.model, effort: p.effort ?? null, mode: readOnly ? 'plan' as const : o.settings.mode }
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

/** The reason in a rejected backend call, without a trailing period. */
function errorWords(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'string' ? e : String(e)
  return text.trim().replace(/\.$/, '') || 'no reason given'
}

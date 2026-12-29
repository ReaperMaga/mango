import type { EffectScope } from 'vue'
import type { FeedbackItem, Orchestration, Phase } from '~/types/orchestration'
import type { SliceRun } from '~/types/slices'
import type { Attachment } from '~/types/chat'
import { runFreshness } from '~/utils/remoteRuns'
import { isEnvPath } from '~/utils/envPath'
import { closeId, phaseStepId, placeShots, runSteps, type RunSteps } from '~/utils/runSteps'
import { captureGroups, capturesOf, type Capture } from '~/utils/runWorkspace'
import type { RunProjection } from '~/utils/runGraph'
import { useRunGraphProjection } from '~/composables/runGraphProjection'
import { runningLegacyJobs } from '~/composables/runSignals'
import { orchestratorTabId } from '~/utils/orchestratorTabs'
import { teamStands } from '~/utils/projectRun'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { awaitsUser, waitingFor } from '~/types/chat'

export const decisionInbox = ref<string | null>(null)
/** CLI prompts stay in the local chat. An inbox link must never act as a grant. */
export function teamPrompts(run: Orchestration) {
  if (run.archived || useOrchestrator().drivenElsewhere(run.id)) return []
  const threads = useThreads()
  return run.personas.flatMap(person => {
    const id = run.chats[person.id]
    const chat = id && threads.byId(id)
    if (!chat || chat.team?.run !== run.id || chat.status !== 'waiting' || !chat.messages.some(m => m.parts.some(awaitsUser))) return []
    return [{ person, id: chat.id, kind: waitingFor(chat) }]
  })
}
export const inboxQuestion = ref<string | null>(null)
export function showDecisionInbox(run: string | null, question: string | null = null) {
  inboxQuestion.value = question
  decisionInbox.value = run
}
export const decisionTarget = ref<{ run: string; phase?: string; view: 'results' | 'plan' } | null>(null)

/** An earlier run looked at in place of a project's current one, by project: of slices, or of the earlier kind. */
export const viewedRuns = reactive(new Map<string, string>())
/** The run of the earlier kind a project has, or looks at again. Whether that is what its tab shows says `shownHere`. */
export function shownRun(path: string | null | undefined): Orchestration | null {
  if (!path) return null
  const orch = useOrchestrator()
  const old = viewedRuns.has(path) ? orch.byId(viewedRuns.get(path)!) : null
  return old?.archived ? old : orch.current(path) ?? null
}
/**
 * What a project's tab and its Run tool window show: a run of slices (`run`), or one of the earlier kind (`old`) while it
 * is looked at again, still going, or the newest and not put away.
 */
export function shownHere(path: string | null | undefined): { run: SliceRun | null; old: Orchestration | null } {
  if (!path) return { run: null, old: null }
  const slices = useSlices()
  const viewed = slices.byId(viewedRuns.get(path))
  if (viewed?.archived && viewed.projectPath === path) return { run: viewed, old: null }
  const run = slices.current(path) ?? null
  const old = shownRun(path)
  const stands = old && (old.archived || teamStands(old, run))
  return stands ? { run: null, old } : { run, old: null }
}

/**
 * A run's dialogs are opened from its tab and from the Run tool window, and either may be there without the other: the
 * first one mounted draws them.
 */
const hosts = reactive(new Map<string, symbol[]>())
export function useDialogHost(run: Orchestration) {
  const me = Symbol(run.id)
  onMounted(() => hosts.set(run.id, [...hosts.get(run.id) ?? [], me]))
  onBeforeUnmount(() => {
    const rest = (hosts.get(run.id) ?? []).filter(x => x !== me)
    if (rest.length) hosts.set(run.id, rest)
    else hosts.delete(run.id)
  })
  return computed(() => hosts.get(run.id)?.[0] === me)
}

/** Ways to look at a run. */
export type RunLook = 'graph' | 'office' | 'time' | 'made'
export type RunDialog = '' | 'goal' | 'settings' | 'log' | 'review' | 'changes' | 'plans' | 'name'
export interface RunDraft { text: string; files: Attachment[] }
export interface PrivateReply {
  question: string
  files: Attachment[]
  model: string
  phase?: string
  task?: string
  usage?: number
  text: string
  ids: string[]
  screens: boolean
}
/** Something marked on a picture: parts of its width and height, and what should change there. */
export interface ShotMark { x: number; y: number; width: number; height: number; text: string }

/** Who a message goes to besides a persona's id: the lead (''), everyone, or Mango alone. */
export const TO_TEAM = 'team'
export const TO_MANGO = 'mango'

/**
 * How one run is being looked at in this window, and what is being written about it: shared by its tab and the Run tool
 * window, kept across tab changes. Never saved, never mirrored to another driver.
 */
function newView() {
  return reactive({
    look: 'graph' as RunLook,
    /** The desk in focus, shared with the Run tool window, independent of the graph selection. */
    desk: null as string | null,
    /** The step (or `phase:<id>`) whose details the Run tool window shows. */
    selected: null as string | null,
    /** A step the graph should bring into view, and how often that was asked. */
    reveal: { id: '', n: 0 },
    /** Phases the person folded or unfolded; the others follow the work. */
    folds: {} as Record<string, boolean>,
    /** Results of one phase only; '' for all. */
    only: '',
    /** The Run tool window was opened for it once. */
    shown: false,
    dialog: '' as RunDialog,
    /** The member of the team whose settings are being changed. */
    person: null as string | null,
    changes: null as { phase?: string; task?: string; path?: string } | null,
    /** The picture open in the viewer. */
    shot: null as string | null,
    marks: {} as Record<string, ShotMark[]>,
    /** The message being written. */
    text: '', files: [] as Attachment[], to: '', now: false, about: '' as string,
    focus: 0,
    /** The plan while it is being changed, on the revision it started from. */
    plan: null as { revision: number; phases: Phase[] } | null,
    drafts: [] as FeedbackItem[],
    reattach: null as FeedbackItem | null,
    editing: null as FeedbackItem | null,
    goal: null as RunDraft | null,
    transcript: [] as PrivateReply[],
    /** The question Mango is answering right now. */
    asking: '', askError: '',
  })
}
export type RunView = ReturnType<typeof newView>
const views = new Map<string, RunView>()
export function runView(run: Pick<Orchestration, 'id' | 'projectPath'>): RunView {
  const id = JSON.stringify([run.projectPath, run.id])
  const view = views.get(id) ?? newView()
  views.delete(id)
  views.set(id, view)
  if (views.size > 12) views.delete(views.keys().next().value!)
  return view
}

/** Show a step's details beside the run, and the step itself in the graph. */
export function selectStep(run: Orchestration, id: string | null, opts: { reveal?: boolean } = {}) {
  const ui = runView(run)
  ui.selected = id
  if (!id) return
  useWorkspace().openTool('run')
  if (opts.reveal) revealStep(run, id)
}
/** The step in the graph, marked and in view, its phase open; the tool window stays as it is. */
export function revealStep(run: Orchestration, id: string) {
  const ui = runView(run)
  ui.selected = id
  ui.look = 'graph'
  ui.reveal = { id, n: ui.reveal.n + 1 }
}
export function selectTask(run: Orchestration, steps: RunSteps, task: string) {
  const step = [...steps.all.values()].find(s => s.task === task)
  if (step) selectStep(run, step.id, { reveal: true })
}
/** Where a phase's results are read: at its end once it is over, else at the phase. */
export function selectPhase(run: Orchestration, id: string) {
  const p = run.phases.find(x => x.id === id)
  if (p) selectStep(run, p.status === 'done' && !p.skipped ? closeId(id) : phaseStepId(id), { reveal: true })
}
export function openChanges(run: Orchestration, at: { phase?: string; task?: string; path?: string } = {}) {
  const ui = runView(run)
  ui.changes = at
  ui.dialog = 'changes'
}
export function feedback(run: Orchestration, seed: Partial<FeedbackItem>) {
  const ui = runView(run)
  ui.editing = { id: crypto.randomUUID(), text: '', status: 'open', priority: 'normal', ...seed }
  ui.dialog = 'review'
}
/** Write to the team from somewhere else: the dock takes over what is already known. */
export function writeTo(run: Orchestration, over: Partial<Pick<RunView, 'text' | 'files' | 'to' | 'about'>>) {
  const ui = runView(run)
  Object.assign(ui, over)
  ui.focus++
}

export interface RunData {
  run: Orchestration
  projection: RunProjection
  steps: RunSteps
  shots: Capture[]
  /** Pictures of the same thing, before and after. */
  groups: Capture[][]
  /** The pictures each step took. */
  taken: Map<string, Capture[]>
}

/** One projection for everything that shows the run at the same time (its tab and the Run tool window). */
const shared = new Map<string, { users: number; scope: EffectScope; data: ComputedRef<RunData>; clock: Ref<number> }>()
export function useRunData(run: Orchestration) {
  let entry = shared.get(run.id)
  if (!entry) {
    const scope = effectScope(true)
    entry = scope.run(() => {
      const orch = useOrchestrator()
      const threads = useThreads()
      let last = run
      const read = () => (last = orch.byId(run.id) ?? last)
      const clock = ref(Date.now())
      const timer = setInterval(() => (clock.value = Date.now()), 5000)
      onScopeDispose(() => clearInterval(timer))
      const permissions = computed(() => {
        const o = read()
        return o.status !== 'running' ? [] : teamPrompts(o)
          .filter(p => threads.byId(p.id)?.projectPath === o.projectPath).map(p => p.person.id)
      })
      const projection = useRunGraphProjection(read, clock, () => {
        const o = read()
        if (isEnvPath(o.projectPath)) void clock.value
        return runFreshness(o, Date.now())
      }, () => ({ permissions: permissions.value, running: runningLegacyJobs(read(), threads.byId) }))
      const steps = computed(() => runSteps(read(), projection.value.graph, projection.value.live))
      const shots = computed(() => capturesOf(read()))
      const groups = computed(() => captureGroups(shots.value))
      const taken = computed(() => placeShots(steps.value, shots.value))
      const data = computed<RunData>(() => ({
        run: read(), projection: projection.value, steps: steps.value, shots: shots.value, groups: groups.value, taken: taken.value,
      }))
      return { users: 0, scope, data, clock }
    })!
    shared.set(run.id, entry)
  }
  const mine = entry
  mine.users++
  onScopeDispose(() => {
    if (--mine.users) return
    mine.scope.stop()
    if (shared.get(run.id) === mine) shared.delete(run.id)
  })
  return mine
}

/** Bring the run's own tab to the front: what was chosen beside it is seen there. */
export function showRun(run: Orchestration) {
  if (run.archived) viewedRuns.set(run.projectPath, run.id)
  useThreads().show(orchestratorTabId(run.projectPath))
}
/** The person may comment on it: the record can hold notes and this computer can reach whoever drives it. */
export const canFeedback = (run: Orchestration) => run.format === 2 && useOrchestrator().canMessage(run.id)

import { formatLocale, t } from '~/i18n'
import { lineOf, needsOf, type Dot } from '~/slices/view'
import { sliceWords } from '~/slices/words'
import { runWords, type RunLookup } from '~/utils/runWords'
import { openOrchestrator } from '~/composables/orchestratorWords'
import { viewedRuns } from '~/composables/runWorkspace'
import { showSliceNeeds, showsSliceMap, slicePage } from '~/composables/slicesPage'
import { useModels } from '~/stores/models'
import { useOrchestrator } from '~/stores/orchestrator'
import { useSlices } from '~/stores/slices'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { awaitsUser, type Thread, type ThreadStatus } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import type { SliceRun } from '~/types/slices'
import { titleOf } from '~/utils/orchestration'
import { orchestratorTabId } from '~/utils/orchestratorTabs'
import { resumable, runHeader, runRipeness, runState, runTone } from '~/utils/orchestratorView'
import { chatClosed, chatCopy, chatSeat, projectRunOf, sliceRunTitle, type ProjectRun } from '~/utils/projectRun'
import { redactCredentials } from '~/utils/runRedaction'
import { sidebarRun, sidebarTeam } from '~/utils/sidebar'
import { isUnfinished } from '~/utils/sliceRules'
import { shortAgo } from '~/utils/time'

/**
 * A project's run as everything around its page shows it (sidebar, tab, rail, palette, what needs the person), the same for
 * both kinds (`utils/projectRun.ts`). Plain functions: called in a `computed` they follow the stores and the language.
 */

const lookup: RunLookup = (key, values = {}, count) => (count === undefined ? t(key, values) : t(key, values, count))
const { line } = sliceWords({ t: lookup, locale: formatLocale, model: c => useModels().label(c.agent, c.model, null) })
const { stateText, personaName } = runWords({ t: lookup, modelLabel: (agent, model, where) => useModels().label(agent, model, where) })

/** Null also until both stores have read their runs: one alone could name the wrong run. */
export function projectRunAt(path: string | null | undefined): ProjectRun | null {
  const orch = useOrchestrator()
  const slices = useSlices()
  return path && orch.loaded && slices.loaded ? projectRunOf(orch.current(path), slices.current(path)) : null
}

/** The chats of a run whose agent waits for an approval or an answer: keys of `run.chats`. */
export function sliceAsking(run: SliceRun): string[] {
  const threads = useThreads()
  return Object.entries(run.chats).flatMap(([who, id]) => {
    const chat = threads.byId(id)
    return chat?.status === 'waiting' && chat.messages.at(-1)?.parts.some(awaitsUser) ? [who] : []
  })
}

export interface RunLine {
  id: string
  projectPath: string
  draft: boolean
  title: string
  /** Its title where there is room for all of it (tooltips, the palette). */
  name: string
  /** Where it is, as short as it gets: a second line. */
  text: string
  /** The same with room for more. */
  state: string
  /** The class of its colour. */
  tone: '' | 'is-wait' | 'is-run' | 'is-fail'
  dot: ThreadStatus | Dot
  going: boolean
  /** How many things need the person. A run of the earlier kind is one thing: its dialog lists them. */
  needs: number
  canPause: boolean
  canStop: boolean
  canResume: boolean
  /** It may make room for a new one. */
  canPutAway: boolean
  /** It is over: the sidebar offers to put it away. */
  over: boolean
}

export function runLine(at: ProjectRun, now = Date.now()): RunLine {
  return at.kind === 'team' ? teamLine(at.run, now) : sliceLine(at.run, now)
}

function sliceLine(run: SliceRun, now: number): RunLine {
  const slices = useSlices()
  const busy = slices.busy[run.id]
  const says = lineOf(run, sliceAsking(run), busy)
  const text = line(says, now)
  const title = sliceRunTitle(run) || t('slices.untitled')
  // A plan to approve and a failed one want the person too, also where the line gives no number.
  const needs = says.tone === 'wait' ? Math.max(1, says.says.code === 'needs' ? says.says.n : 0) : 0
  const rests = run.status === 'done' || run.status === 'paused'
  const free = !busy && !slices.held[run.id]
  return {
    id: run.id, projectPath: run.projectPath, draft: run.status === 'draft', title, name: title, text, state: text,
    tone: says.tone === 'wait' ? 'is-wait' : says.tone === 'run' ? 'is-run' : '', dot: says.dot,
    going: run.status === 'running', needs,
    canPause: run.status === 'running' && !busy, canStop: run.status === 'running' && busy !== 'stopping' && busy !== 'starting',
    canResume: run.status === 'paused' && !busy, canPutAway: rests && free, over: run.status === 'done' && free && !needs,
  }
}

const TONES: Record<string, RunLine['tone']> = { waiting: 'is-wait', error: 'is-fail', running: 'is-run' }

function teamLine(run: Orchestration, now: number): RunLine {
  const orch = useOrchestrator()
  const { id, status } = run
  const pausing = !!orch.pausing[id]
  const stats = orch.statsOf(id)
  const s = runState(run, stats, pausing)
  const tone = runTone(s)
  const asked = run.decisions?.find(d => d.status === 'pending')
  // A run another computer drives is only looked at here; the environment's coordinator takes Pause and Stop from any.
  const here = !orch.drivenElsewhere(id)
  const reached = here || orch.drivenByEnvironment(id)
  const short = asked ? t(asked.kind === 'plan' ? 'runUI.awaiting' : 'runUI.needs')
    : s.key === 'phase' ? t('shell.sidebar.phase', { n: s.n, total: s.total }) : stateText(s)
  return {
    id, projectPath: run.projectPath, draft: status === 'draft',
    title: redactCredentials(runHeader(run).title) || t('orchestrator.name'),
    name: redactCredentials(titleOf(run)) || t('orchestrator.untitled'),
    text: !asked && status === 'done' && run.updatedAt ? `${short} · ${shortAgo(run.updatedAt, now)}` : short,
    state: stateText(s),
    tone: asked ? 'is-wait' : status === 'running' && s.key !== 'pausing' ? TONES[tone] ?? 'is-run' : TONES[tone] ?? '',
    dot: runRipeness(s), going: status === 'running', needs: asked || tone === 'waiting' ? 1 : 0,
    canPause: reached && status === 'running' && !pausing, canStop: reached && status === 'running',
    canResume: here && resumable(run, stats?.job),
    canPutAway: here && (status === 'done' || status === 'paused' || status === 'failed'),
    over: orch.canSettleTeam(id),
  }
}

/* ---------- what can be done with it ---------- */

/** Shows the run's page: with a slice's details beside it when one is named, else with what needs the person in its box. */
export function openRun(at: ProjectRun, slice?: string) {
  const { id, projectPath, archived } = at.run
  if (at.kind === 'slices') {
    if (archived) viewedRuns.set(projectPath, id)
    else viewedRuns.delete(projectPath)
    if (!slice && needsOf(at.run, sliceAsking(at.run)).some(n => !n.quiet)) return showSliceNeeds(at.run)
    if (slice) useSlices().select(id, { slice })
  }
  openOrchestrator(projectPath)
  if (slice) {
    if (at.kind === 'slices' && showsSliceMap(at.run)) slicePage(id).inspect = true
    else useWorkspace().openTool('run')
  }
}

/** Rejects with a sentence when it could not be done. The earlier kind says that on its page, and its promises last as long as the work. */
export async function steerRun(at: ProjectRun, how: 'pause' | 'stop' | 'resume'): Promise<void> {
  if (at.kind === 'team') void useOrchestrator()[how](at.run.id)
  else await useSlices()[how](at.run.id)
}

/** Puts the run away and opens a draft for the next one. Rejects with a sentence when it cannot be put away. */
export async function startNextRun(at: ProjectRun): Promise<void> {
  const { id, projectPath } = at.run
  const slices = useSlices()
  if (at.kind === 'team') useOrchestrator().archive(id)
  // One of slices that was behind the earlier kind and still wants something comes into view instead.
  const behind = at.kind === 'team' ? slices.current(projectPath) : undefined
  if (!behind || !isUnfinished(behind)) await slices.next(projectPath)
  viewedRuns.delete(projectPath)
  openOrchestrator(projectPath)
}

/** Puts a run of slices that is over away. Its tab goes first: an open one would start a draft nobody asked for. */
export async function putRunAway(run: SliceRun) {
  const threads = useThreads()
  const tab = orchestratorTabId(run.projectPath)
  const open = threads.tabs.includes(tab)
  if (open) threads.closeTab(tab)
  await nextTick()
  if (!useSlices().putAway(run.id) && open) threads.show(tab)
}

/* ---------- in the sidebar ---------- */

/** The run a project lists, and whether it is among the settled ones. A draft only while its tab is open. */
export function listedRun(path: string): { at: ProjectRun; settled: boolean } | null {
  const at = projectRunAt(path)
  if (!at || !sidebarRun(at.run, useThreads().tabs)) return null
  return { at, settled: runSettled(at) }
}
/** The person marked the team's chats settled. A run of slices that is put away is among the earlier ones instead. */
export const runSettled = (at: ProjectRun | null): boolean =>
  at?.kind === 'team' && sidebarTeam(useOrchestrator().chatsOf(at.run.id), at.run.status).groupSettled

/* ---------- its chats ---------- */

/** Whose chat it is, in words: "Save a card · builder", "Plan", "Last look". */
export function seatText(run: SliceRun, who: string): string {
  const seat = chatSeat(run, who)
  if (!('slice' in seat)) return t(seat.role === 'plan' ? 'slices.shell.plan' : 'slices.line.last')
  return t(`slices.shell.${seat.role}Of`, { title: seat.slice?.title ?? t('slices.shell.goneSlice') })
}

/** The run's chats that are here, for finding them. `label`: whose it is; without one the chat's own title says it. */
export function runChats(at: ProjectRun): { chat: Thread; label?: string; detail?: string }[] {
  const threads = useThreads()
  if (at.kind === 'slices') {
    return Object.entries(at.run.chats).flatMap(([who, id]) => {
      const chat = threads.byId(id)
      return chat ? [{ chat, label: seatText(at.run, who) }] : []
    })
  }
  const orch = useOrchestrator()
  return orch.chatsOf(at.run.id).map((chat) => {
    const of = orch.runOfChat(chat.id)
    return { chat, detail: of ? t('orchestrator.palette.teamChat', { name: personaName(of.persona) }) : '' }
  })
}

/** For a chat of a run of slices: whose it is, its run, the copy it works in while there is one, and why nobody writes there. */
export function sliceChat(id: string) {
  const slices = useSlices()
  const of = slices.ofChat(id)
  if (!of) return null
  const { run, who } = of
  const seat = chatSeat(run, who)
  const closed = chatClosed(run, who, !!slices.held[run.id])
  return {
    run, label: seatText(run, who), title: sliceRunTitle(run) || t('slices.untitled'), folder: chatCopy(run, who)?.path ?? null,
    closed: closed && t(`slices.shell.${closed}`),
    open: () => openRun({ kind: 'slices', run }, 'slice' in seat ? seat.slice?.id : undefined),
  }
}

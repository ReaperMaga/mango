import { displayStatus, hasUnreadResult, type Thread } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import type { SliceRun } from '~/types/slices'
import { currentRun as shownRun } from '~/utils/currentRun'
import { parseEnvPath } from '~/utils/envPath'
import { statsOf } from '~/utils/orchestration'
import { runState, runTone } from '~/utils/orchestratorView'
import { projectLabel } from '~/utils/paths'
import { projectRunOf } from '~/utils/projectRun'
import { chatsByProject, sidebarActivity, sidebarSections, sidebarShown, sidebarTeam, type SidebarFolds } from '~/utils/sidebar'
import { treeLines, type TreeLine } from '~/utils/treeLines'
import type { Translate } from '@/i18n'
import type { Env, Instance } from '@/remote/types'
import type { SliceTeam } from '@/remote/slices'
import { writable, type TeamRun } from '@/remote/teams'
import { needsIn, sliceLine } from '@/slices/line'
import type { EnvStatus } from '@/state/envs'
import { isBusy, type ElsewhereRun } from '@/state/threadModel'
import { projectName } from './names'

/**
 * Home's projects as data: which there are, and the rows under each one, as the desktop's sidebar works them out
 * (`AppSidebarProject.vue`, `AppSidebarChats.vue`). Plain TypeScript: `ProjectTree.tsx` draws it.
 */

/** A run of either kind. */
export type AnyRun = Orchestration | SliceRun
export const isSlices = (run: AnyRun): run is SliceRun => run.format === 3

export interface HomeProject {
  /** The project's `env://` path. */
  path: string
  /** Its folder's name, told apart from another project of the same name. */
  name: string
  /** Its chats in list order, without those under another one or in the run's team. */
  live: Thread[]
  archived: Thread[]
  /** Its Orchestrator run (`currentRun`). */
  run: AnyRun | null
  /** Every chat of a finished run's team is settled: the run is among the settled chats. One of slices is put away instead. */
  runSettled: boolean
  /** What goes on in it, the run counted as one thing. */
  activity: ReturnType<typeof sidebarActivity>
}

type Elsewhere = Record<string, ElsewhereRun | null | undefined>

/** A chat as it shows: a run another computer has going gives an open chat its status. */
export function shownChat(t: Thread, elsewhere: Elsewhere): Thread {
  const far = elsewhere[t.id]
  return far && displayStatus(t) === 'working' ? { ...t, status: far.status } : t
}

/** The chats under each chat (sub-agents, forks, called agents), oldest first: looked up once, there may be thousands. */
export type Kids = ReadonlyMap<string, Thread[]>
export function kidsOf(threads: readonly Thread[]): Kids {
  const out = new Map<string, Thread[]>()
  for (const t of threads) {
    for (const id of new Set([t.parentId, t.forkOf, t.callOf])) {
      if (!id || id === t.id) continue
      const list = out.get(id)
      if (list) list.push(t)
      else out.set(id, [t])
    }
  }
  for (const list of out.values()) list.sort((a, b) => a.createdAt - b.createdAt)
  return out
}

/** The sub-agent chats, forks and called chats under a chat, each with how deep it is. */
function familyOf(chat: Thread, kids: Kids, depth: number, above: ReadonlySet<string> = new Set([chat.id])): Array<{ chat: Thread; depth: number }> {
  const under = kids.get(chat.id)
  if (!under) return []
  return under
    // An archived fork of an open chat (or the other way round) has a row of its own.
    .filter(t => !above.has(t.id) && (t.parentId === chat.id || !!t.archived === !!chat.archived))
    .flatMap(t => [{ chat: t, depth }, ...familyOf(t, kids, depth + 1, new Set([...above, t.id]))])
}

type SubsChoice = ReadonlyMap<string, boolean>
/** A chat and what hangs under it. Deeper rows follow the row they belong to. */
export type FamilyRow = { key: string; depth: number } & (
  | { kind: 'chat'; chat: Thread }
  | { kind: 'sub'; chat: Thread }
  | { kind: 'subs'; chat: Thread; count: number; working: number; open: boolean }
)

/** Something the person would look for: it is never behind "N more". */
export function lively(chat: Thread, elsewhere: Elsewhere): boolean {
  const { status } = shownChat(chat, elsewhere)
  return status === 'running' || status === 'queued' || status === 'waiting' || hasUnreadResult(chat) || (!chat.seen && chat.status === 'error')
}

/** The same of a fork or a called chat under it. What a sub-agent does is its chat's own run, which says it. */
export const livelyUnder = (chat: Thread, kids: Kids, elsewhere: Elsewhere): boolean =>
  familyOf(chat, kids, 0).some(x => !x.chat.parentId && lively(x.chat, elsewhere))

/** A chat and what is under it. Several finished ones fold into one row; the person's own choice (`subs`) holds. */
export function familyRows(chat: Thread, depth: number, kids: Kids, elsewhere: Elsewhere, subs: SubsChoice): FamilyRow[] {
  const under = familyOf(chat, kids, depth + 1)
  const working = under.filter(x => ['running', 'queued'].includes(shownChat(x.chat, elsewhere).status)).length
  const out: FamilyRow[] = [{ kind: 'chat', key: chat.id, depth, chat }]
  const many = under.length > 1
  const open = !many || (subs.get(chat.id) ?? (!!working || livelyUnder(chat, kids, elsewhere)))
  if (many) out.push({ kind: 'subs', key: `${chat.id}:subs`, depth: depth + 1, chat, count: under.length, working, open })
  if (open) out.push(...under.map(x => ({ kind: 'sub' as const, key: x.chat.id, depth: x.depth, chat: x.chat })))
  return out
}

/** The chats that are not in the team of one of these runs: those are on their run's own page. A run that is gone leaves ordinary chats. */
export function outsideRuns(threads: readonly Thread[], runs: readonly AnyRun[]): Thread[] {
  const known = new Set(runs.map(r => r.id))
  const team = new Set(runs.flatMap(r => Object.values(r.chats)))
  return threads.filter(t => !team.has(t.id) && !(t.team && known.has(t.team.run)))
}

/** The run a project shows, as on the desktop: the one at work, else the newest. None that is put away or still being set up. */
export function currentRun(runs: readonly AnyRun[], path: string): AnyRun | null {
  const here = runs.filter(r => r.projectPath === path && !r.archived && r.status !== 'draft').sort((a, b) => b.createdAt - a.createdAt)
  return projectRunOf(shownRun(here.filter(r => !isSlices(r))), here.find(isSlices))?.run ?? null
}

/** The chats a project's page lists, without those under another one or in a run's team. `threads`: the project's own. */
export function projectChats(threads: readonly Thread[], runs: readonly AnyRun[]): { live: Thread[]; archived: Thread[] } {
  // A chat's worktree opened as a project keeps its chats, which name the project they started in.
  const lists = [...chatsByProject(outsideRuns(threads, runs)).values()]
  return { live: lists.flatMap(l => l.live), archived: lists.flatMap(l => l.archived) }
}

/** The team's chats of a run that are here. */
const teamOf = (run: AnyRun, threads: readonly Thread[]) => {
  const ids = new Set(Object.values(run.chats))
  return threads.filter(t => ids.has(t.id) || t.team?.run === run.id)
}

/** Same two actions as the desktop sidebar. Settling changes the chats, never the run's outcome. */
export function teamMark(team: TeamRun | undefined, threads: readonly Thread[], elsewhere: Elsewhere) {
  if (!team || !writable(team) || team.run.status === 'draft' || team.run.status === 'running') return null
  const chats = teamOf(team.run, threads).filter(c => c.projectPath === team.run.projectPath)
  if (chats.some(c => isBusy(c) || elsewhere[c.id])) return null
  const live = chats.filter(c => !c.archived)
  if (!live.length) return null
  const settled = sidebarTeam(live, team.run.status).groupSettled
  return { chats: live, status: settled ? 'working' as const : 'done' as const }
}

export function canPutAway(team: SliceTeam | undefined, busy?: string) {
  return !!team && !team.held && !busy && !team.run.archived && team.run.status === 'done' && !needsIn(team.run)
}

const undecided = (run: Orchestration) => run.decisions?.find(d => d.status === 'pending')

/** How far a run is, short, in the desktop sidebar's words: "Phase 3 of 5", "2 of 5 landed", "Awaiting approval", "Done". */
export function runText(run: AnyRun, threads: readonly Thread[], elsewhere: Elsewhere, tr: Translate, now = Date.now(), busy?: string) {
  if (isSlices(run)) {
    const { text, tone, needs } = sliceLine(run, now, tr, busy)
    return { text, tone, needsYou: needs > 0 }
  }
  const asked = undecided(run)
  if (asked) return { text: tr(asked.kind === 'plan' ? 'runUI.awaiting' : 'runUI.needs'), tone: 'waiting' as const, needsYou: true }
  const state = runState(run, statsOf(run, teamOf(run, threads).map(t => shownChat(t, elsewhere))))
  const text = state.key === 'phase' ? tr('shell.sidebar.phase', { n: state.n, total: state.total }) : tr(`orchestrator.state.${state.key}`)
  return { text, tone: runTone(state) || (run.status === 'running' ? 'running' as const : 'subtle' as const), needsYou: state.key === 'needs-you' }
}

/**
 * The runs known: what each environment said last, and the saved copies of those that have not answered. The newer copy
 * of a run counts (its own page saves what it reads). A run an environment no longer has is gone.
 */
export function knownRuns<T extends TeamRun | SliceTeam>(read: Record<string, readonly T[] | undefined>, saved: Record<string, T>): T['run'][] {
  const places = Object.keys(read).filter(at => read[at]).map(at => `env://${at}/`)
  const out = Object.values(read).flatMap(list => list ?? []).map((t) => {
    const copy = saved[t.run.id]
    return copy && copy.rev > t.rev ? copy.run : t.run
  })
  for (const { run } of Object.values(saved)) if (!places.some(at => run.projectPath.startsWith(at))) out.push(run)
  return out
}

/** The runs that wait for the person, the newest first: a decision, or an approval or a question in the team's chats. */
export const askingRuns = (runs: readonly AnyRun[], threads: readonly Thread[], elsewhere: Elsewhere, tr: Translate): AnyRun[] =>
  runs.filter(r => !r.archived && r.status !== 'draft' && runText(r, threads, elsewhere, tr).needsYou).sort((a, b) => b.createdAt - a.createdAt)

/**
 * The projects with chats or a run and those `found` in the environments, the one with the newest chat first. That is
 * when the chat was made, not when it last changed: nothing moves while agents answer. Those without any follow by name.
 */
export function homeProjects(threads: readonly Thread[], kids: Kids, runs: readonly AnyRun[], elsewhere: Elsewhere, found: readonly string[] = []): HomeProject[] {
  const index = chatsByProject(outsideRuns(threads, runs))
  const current = new Map<string, AnyRun>()
  for (const { projectPath } of runs) {
    const run = current.has(projectPath) ? null : currentRun(runs, projectPath)
    if (run) current.set(projectPath, run)
  }
  const paths = [...new Set([...index.keys(), ...current.keys(), ...found])]
  const names = new Map(paths.map(path => [path, projectName(path)]))
  const made = new Map<string, number>()
  const projects = paths.map((path): HomeProject => {
    const { live = [], archived = [] } = index.get(path) ?? {}
    const run = current.get(path) ?? null
    made.set(path, live.reduce((newest, c) => Math.max(newest, c.createdAt), 0) || run?.createdAt || 0)
    const team = run ? teamOf(run, threads) : []
    // Forks and called chats are counted too: folded away, the project's row is all that speaks for them.
    const activity = sidebarActivity(live.flatMap(c => [c, ...familyOf(c, kids, 0).map(x => x.chat).filter(x => !x.parentId)]).map(c => shownChat(c, elsewhere)))
    if (run && isSlices(run)) {
      const needs = needsIn(run)
      if (needs) activity.waiting += needs
      else if (run.status === 'running') activity.running++
    } else if (run) {
      const state = runState(run, statsOf(run, team.map(t => shownChat(t, elsewhere))))
      const tone = runTone(state)
      if (tone === 'waiting' || undecided(run)) activity.waiting++
      else if (run.status === 'running') activity.running++
      else if (tone === 'error') activity.failed++
    }
    const name = names.get(path)!
    const peers = paths.filter(p => names.get(p) === name && placeKey(p) === placeKey(path))
    return { path, name: projectLabel(name, path, peers), live, archived, run, runSettled: !!run && !isSlices(run) && sidebarTeam(team, run.status).groupSettled, activity }
  })
  return projects.sort((a, b) => made.get(b.path)! - made.get(a.path)! || a.name.localeCompare(b.name))
}

/** Whether a project closed at `closedAt` is back on Home: something in it needs the person, or a chat or a run was started there since. */
export const comesBack = (p: Pick<HomeProject, 'live' | 'run' | 'activity'>, closedAt: number): boolean =>
  p.activity.waiting > 0 || p.live.some(c => c.createdAt > closedAt) || (p.run?.createdAt ?? 0) > closedAt

const placeKey = (path: string) => {
  const at = parseEnvPath(path)
  return at ? `${at.hostId}/${at.instance}` : ''
}

export type ProjectRow = { key: string; depth: number; lines: TreeLine[]; /** Something hangs under it. */ opens: boolean } & RowKind
type RowKind =
  | { kind: 'project' }
  | { kind: 'run'; run: AnyRun }
  | { kind: 'chat'; chat: Thread }
  | { kind: 'sub'; chat: Thread }
  | { kind: 'subs'; chat: Thread; count: number; working: number; open: boolean }
  | { kind: 'more'; list: ChatList; count: number }
  | { kind: 'less'; list: ChatList }
  | { kind: 'fold'; id: 'settled' | 'archived'; count: number }
  | { kind: 'empty' }

export type ChatList = 'open' | 'settled' | 'archived'

/** Settled and archived chats come in hundreds: this many of them, and the rest on request. */
export const PAST_CHATS = 20

export interface TreeChoices {
  folds: SidebarFolds
  /** The lists of this project that show all of their chats. */
  more: ReadonlySet<ChatList>
  /** The person's own choice per chat: what is under it shown or folded. */
  subs: SubsChoice
}

/** Open on Home unless the person folded it. One with nothing going on in it is folded until they open it. */
export const isOpen = (p: Pick<HomeProject, 'live' | 'run'>, folds: SidebarFolds | undefined) => folds?.open ?? !!(p.live.length || p.run)

/** The chats a project shows as open, those that need the person first, and the settled ones. One with something going on under it is not put away. */
function openAndSettled(p: Pick<HomeProject, 'live'>, kids: Kids, elsewhere: Elsewhere) {
  const parts = sidebarSections(p.live.map(c => shownChat(c, elsewhere)), [], () => true)
  const needs = new Set(parts.needs.map(c => c.id))
  const settled = new Set(parts.settled.filter(c => !livelyUnder(c, kids, elsewhere)).map(c => c.id))
  return {
    // The rows carry the chats themselves; what another computer does with one is said beside it.
    open: [...p.live.filter(c => needs.has(c.id)), ...p.live.filter(c => !needs.has(c.id) && !settled.has(c.id))],
    settled: p.live.filter(c => settled.has(c.id)),
  }
}

/** A project's row and, while it is open, what hangs under it. */
export function projectRows(p: HomeProject, kids: Kids, elsewhere: Elsewhere, { folds, more, subs }: TreeChoices): ProjectRow[] {
  const rows: Array<{ key: string; depth: number } & RowKind> = [{ kind: 'project', key: p.path, depth: 0 }]
  const list = (id: ChatList, chats: Thread[], depth: number, limit?: number) => {
    const alive = (c: Thread) => lively(c, elsewhere) || livelyUnder(c, kids, elsewhere)
    const few = sidebarShown(chats, id === 'open' ? alive : () => false, limit)
    const everything = more.has(id)
    rows.push(...(everything ? chats : few.shown).flatMap(c => familyRows(c, depth, kids, elsewhere, subs)))
    if (few.rest) rows.push(everything ? { kind: 'less', key: `${p.path}:less:${id}`, depth, list: id } : { kind: 'more', key: `${p.path}:more:${id}`, depth, list: id, count: few.rest })
  }

  if (isOpen(p, folds)) {
    const { open, settled } = openAndSettled(p, kids, elsewhere)
    if (p.run && !p.runSettled) rows.push({ kind: 'run', key: p.run.id, depth: 1, run: p.run })
    list('open', open, 1)
    if (!open.length) rows.push({ kind: 'empty', key: `${p.path}:empty`, depth: 1 })
    const past = (id: 'settled' | 'archived', chats: Thread[], run: AnyRun | null) => {
      const count = chats.length + (run ? 1 : 0)
      if (!count || !folds[id]) return
      rows.push({ kind: 'fold', key: `${p.path}:${id}`, depth: 1, id, count })
      if (run) rows.push({ kind: 'run', key: run.id, depth: 2, run })
      list(id, chats, 2, PAST_CHATS)
    }
    past('settled', settled, p.runSettled ? p.run : null)
    past('archived', p.archived, null)
  }
  const lines = treeLines(rows.map(r => r.depth))
  return rows.map((r, i) => ({ ...r, lines: lines[i]!, opens: (rows[i + 1]?.depth ?? 0) > r.depth }))
}

/** How many chats the project's menu can bring back. */
export const pastCounts = (p: HomeProject, kids: Kids, elsewhere: Elsewhere) => ({
  settled: openAndSettled(p, kids, elsewhere).settled.length + (p.runSettled ? 1 : 0),
  archived: p.archived.length,
})

export interface RowEnd { text: string; tone: 'waiting' | 'error' | 'running' | 'subtle' }

/** The most urgent of what goes on, as a folded project says it. Null while nothing does. */
export function activityWord({ waiting, failed, running }: HomeProject['activity'], tr: Translate): RowEnd | null {
  if (waiting) return { text: tr('shell.sidebar.waitingCount', {}, waiting), tone: 'waiting' }
  if (failed) return { text: tr('shell.sidebar.failedCount', { n: failed }), tone: 'error' }
  if (running) return { text: tr('shell.sidebar.runningCount', { n: running }), tone: 'running' }
  return null
}

/** Its environment cannot be used: that is what to know about a project then. Null while it can, or nobody has looked. */
export function envTrouble(path: string, status: Record<string, EnvStatus | undefined>, instances: Record<string, readonly Instance[] | undefined>, tr: Translate): RowEnd | null {
  const at = parseEnvPath(path)
  if (!at) return null
  if (status[at.hostId]?.state === 'error') return { text: tr('envs.state.cantReach'), tone: 'error' }
  const list = instances[at.hostId]
  if (!list) return null
  const state = list.find(i => i.name === at.instance)?.state
  switch (state) {
    case undefined: return { text: tr('envs.state.gone'), tone: 'error' }
    case 'stopped': case 'frozen': case 'starting': case 'stopping': return { text: tr(`envs.status.${state}`), tone: 'subtle' }
    case 'error': return { text: tr('envs.state.errorState'), tone: 'error' }
    default: return null
  }
}

/** Where a project runs, in a word: a shared environment's own name, else the instance's. */
export const whereOf = (path: string, env: Env | null): string => (env?.joined ? env.name : parseEnvPath(path)?.instance ?? '')

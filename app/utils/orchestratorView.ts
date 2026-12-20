/**
 * How the interface reads an orchestration: its state in one word or phrase (as stable keys the components
 * translate), the ripeness it shows, and the segments of its progress meter. Plain TypeScript, runnable in
 * Node (`tests/orchestratorView.test.ts`).
 */

import type { ThreadStatus } from '../types/chat.ts'
import type { Finding, Orchestration, OrchestrationStatus, Phase } from '../types/orchestration.ts'
import type { EnvironmentCheck, Job, OrchestrationStats, PersonaState } from './orchestration.ts'
import { ISSUE_PREFIX } from './orchestration.ts'
import { baseName } from './paths.ts'

/** The header has room for a name and a one-line preview, without repeating the goal as both. */
export function runHeader(run: Pick<Orchestration, 'title' | 'goal' | 'tracker' | 'projectPath'>) {
  const goal = run.goal.trim()
  const first = goal.split('\n', 1)[0]!.trim()
  const subject = run.tracker?.issueTitle?.replace(ISSUE_PREFIX, '').trim()
  const title = run.title.trim() || (first.length <= 48 ? first : subject || baseName(run.projectPath))
  const preview = first === title ? goal.slice(first.length).trim() : goal
  return { title, preview: preview.replace(/\s+/g, ' ') }
}

/** What a phase is busy with, by the job that runs in it. */
export type PhaseDoing = 'assigning' | 'working' | 'building' | 'reviewing' | 'fixing' | 'closing'

export type RunState =
  | { key: 'draft' }
  | { key: 'planning' }
  | { key: 'phase'; n: number; total: number; doing: PhaseDoing }
  | { key: 'checking' }
  | { key: 'steering' }
  | { key: 'wrapping' }
  | { key: 'pausing' }
  | { key: 'needs-you' }
  | { key: 'paused' }
  | { key: 'stopped' }
  | { key: 'done' }
  | { key: 'failed' }

const DOING: Partial<Record<Job['kind'], PhaseDoing>> = {
  assign: 'assigning', work: 'working', build: 'building', review: 'reviewing', fix: 'fixing', close: 'closing',
}

/**
 * The run's state as the person reads it. While it runs: Pausing once asked to, "Needs you" while a persona's
 * chat waits for an approval or an answer, else what the next job is. A pause the person asked for with Stop
 * reads as stopped.
 */
export function runState(o: Orchestration, stats: Pick<OrchestrationStats, 'job' | 'personas'> | null, pausing = false): RunState {
  switch (o.status) {
    case 'draft': return { key: 'draft' }
    case 'done': return { key: 'done' }
    case 'failed': return { key: 'failed' }
    case 'paused': {
      const last = [...o.events].reverse().find(e => e.kind === 'paused' || e.kind === 'stopped')
      return { key: last?.kind === 'stopped' ? 'stopped' : 'paused' }
    }
  }
  if (pausing) return { key: 'pausing' }
  if (stats?.personas.some(p => p.state === 'waiting')) return { key: 'needs-you' }
  const job = stats?.job
  if (!job || job.kind === 'plan') return { key: 'planning' }
  if ('phase' in job) return { key: 'phase', n: job.phase + 1, total: o.phases.length, doing: DOING[job.kind] ?? 'working' }
  if (job.kind === 'check') return { key: 'checking' }
  if (job.kind === 'steer') return { key: 'steering' }
  return { key: 'wrapping' }
}

/** The ripeness dot a run shows: half and breathing while it works, full blush when it needs the person. */
export function runRipeness(state: RunState): ThreadStatus {
  switch (state.key) {
    case 'planning': case 'phase': case 'checking': case 'steering': case 'wrapping': case 'pausing': return 'running'
    case 'needs-you': return 'waiting'
    case 'done': return 'done'
    case 'failed': return 'error'
    default: return 'working'
  }
}

/** The text grade a state's words take ('' for the quiet ones). */
export function runTone(state: RunState): '' | 'running' | 'waiting' | 'done' | 'error' {
  const r = runRipeness(state)
  return r === 'working' || r === 'queued' ? '' : r
}

export interface MeterSegment {
  /** Index into `phases`. */
  phase: number
  /** `skipped`: the person closed the phase's issue before it started (a quiet full mark, not a done one). */
  state: 'done' | 'skipped' | 'current' | 'pending'
  /** 0..1 of the segment filled. */
  fill: number
}

/**
 * The meter's segments: one per phase, done ones full, the current one filled as far as the run is within it,
 * pending ones empty. Empty while there is no plan.
 */
export function meterSegments(o: Orchestration, stats: Pick<OrchestrationStats, 'phase' | 'phasesDone' | 'progress'> | null): MeterSegment[] {
  const total = o.phases.length
  if (!total) return []
  const done = stats?.phasesDone ?? o.phases.filter(p => p.status === 'done').length
  // `statsOf` spreads 92% of the bar over the phases: what is left past the done ones is the current phase's share.
  const within = stats ? Math.max(0, Math.min(1, (stats.progress * total) / 0.92 - done)) : 0
  return o.phases.map((p, i): MeterSegment => {
    if (p.skipped) return { phase: i, state: 'skipped', fill: 1 }
    if (p.status === 'done') return { phase: i, state: 'done', fill: 1 }
    if (i === stats?.phase && o.status !== 'draft') return { phase: i, state: 'current', fill: Math.max(0.08, within) }
    return { phase: i, state: 'pending', fill: 0 }
  })
}

/** Follow the live phase unless a specific phase is being inspected. A lead can revise the plan
 * between jobs, so an explicit selection follows the phase id, never its position. */
export function selectedPhaseIndex(phases: Pick<Phase, 'id'>[], current: number | null, chosen: string | null): number {
  const match = chosen === null ? -1 : phases.findIndex(phase => phase.id === chosen)
  if (match >= 0) return match
  return current !== null && phases[current] ? current : phases.length - 1
}

/** What a phase reads as: its status, or `skipped` when the person closed its issue before it started. */
export const phaseState = (p: Pick<Phase, 'status' | 'skipped'>): Phase['status'] | 'skipped' => (p.skipped ? 'skipped' : p.status)

/** Ids of the runs that exist: their team chats are listed under the run, not among the project's chats. */
export const runIds = (runs: readonly Pick<Orchestration, 'id'>[]): Set<string> => new Set(runs.map(o => o.id))

/** A cost in dollars, as short as it reads well; null for unknown. */
export function formatCost(usd: number | null): string | null {
  if (usd === null || !Number.isFinite(usd)) return null
  if (usd > 0 && usd < 0.01) return '<$0.01'
  return `$${usd.toFixed(usd >= 100 ? 0 : 2)}`
}

/**
 * Whether a sidebar filter (lower-cased, trimmed; empty matches) finds the run: by its title (or goal's first
 * line), a persona's name, or a team chat's title. `names`: limit the names to the visible group, including translations.
 */
export function runMatches(o: Orchestration, chats: readonly { title: string }[], query: string, names?: readonly string[]): boolean {
  if (!query) return true
  const has = (s: string) => s.toLocaleLowerCase().includes(query)
  return has(runHeader(o).title) || has(o.goal.split('\n')[0] ?? '') || (names ? names.some(has) : o.personas.some(p => has(p.name))) || chats.some(c => has(c.title))
}

/** What a persona's dot shows: `idle` is the quiet hollow mark (`RipenessDot`'s own `idle`). */
export type PersonaRipeness = ThreadStatus | 'idle'

/**
 * A persona's ripeness, the same in the sidebar and the overview: from its state in the run while the run is live
 * (idle quiet, working active, needs you, failed), settled once the run is done. Only without a state (no stats
 * yet) does its chat's own status stand in; a chat rests at `working` after every turn, so it says little here.
 */
export function personaRipeness(state: PersonaState | null | undefined, runStatus: OrchestrationStatus, chatStatus?: ThreadStatus | null): PersonaRipeness {
  if (runStatus === 'done') return 'done'
  switch (state) {
    case 'working': return 'running'
    case 'waiting': return 'waiting'
    case 'failed': return 'error'
    case 'idle': return 'idle'
    default: return chatStatus ?? 'idle'
  }
}

/**
 * The lead's answer (or an older log line) as the person reads it: each finding id it names (`f-…`) replaced by
 * the finding's title, quoted. Ids nobody knows stay as they are. The agents' prompts keep the ids.
 */
export function withFindingTitles(text: string, findings: readonly Pick<Finding, 'id' | 'title'>[]): string {
  if (!findings.length) return text
  const titles = new Map(findings.map(f => [f.id, f.title]))
  return text.replace(/\[?\b(f-[a-z0-9]+)\b\]?/gi, (whole, id: string) => {
    const title = titles.get(id)
    return title ? `“${title}”` : whole
  })
}

/** One line of the log as plain text: markdown's marks (emphasis, code, links, headings) taken out. */
export function plainLine(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(`+)([^`]+)\1/g, '$2')
    .replace(/(\*\*|__|~~)(?=\S)([^]*?\S)\1/g, '$2')
    // Single * or _ only around words, so snake_case and 2*3 stay.
    .replace(/(^|[^\w*])\*(?=\S)([^*]*?\S)\*(?!\w)/g, '$1$2')
    .replace(/(^|\W)_(?=\S)([^_]*?\S)_(?!\w)/g, '$1$2')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Why a GitHub repository name will not do, as the backend checks it (`github.rs` `valid_repo_name`): `empty`, or
 * `chars` (letters, digits, `.`, `-` and `_`, at most 100, not `.`/`..`, not ending in `.git`); null when it will.
 */
export function repoNameProblem(name: string): 'empty' | 'chars' | null {
  const n = name.trim()
  if (!n) return 'empty'
  if (n.length > 100 || n === '.' || n === '..' || !/^[A-Za-z0-9._-]+$/.test(n) || n.toLowerCase().endsWith('.git')) return 'chars'
  return null
}

/** A repository name from the project's folder name, made valid: other characters become `-`. */
export function repoNameFrom(projectPath: string): string {
  const folder = projectPath.replace(/[\\/]+$/, '').split(/[\\/]/).pop() ?? ''
  let n = folder.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/-{2,}/g, '-')
  n = n.replace(/^[-.]+|[-.]+$/g, '').replace(/\.git$/i, '').slice(0, 100).replace(/[-.]+$/, '')
  return n && n !== '.' && n !== '..' ? n : 'project'
}

/** What `coordinator_check` found in an environment (`EnvironmentCheck`, the engine's). */
export type CoordinatorCheck = EnvironmentCheck

/** One thing a run in the environment needs, and whether it is there. */
export type WhereCheck =
  | { id: 'node'; ok: boolean; version: string | null }
  | { id: 'cli'; ok: boolean; cli: 'claude' | 'codex' | 'opencode' }
  | { id: 'gh'; ok: boolean; gh: CoordinatorCheck['gh'] }
  | { id: 'mode'; ok: boolean }

/**
 * What a run driven in the environment needs, as the setup lists it: Node 20 or newer, each team agent's CLI (a
 * provider runs Claude Code), `gh` signed in there when it plans on GitHub, and Full auto (nobody is there to answer).
 * Without a check yet only the mode is known.
 */
export function whereChecks(o: Pick<Orchestration, 'personas' | 'settings' | 'tracker'>, check: CoordinatorCheck | null): WhereCheck[] {
  const out: WhereCheck[] = []
  if (check) {
    out.push({ id: 'node', ok: !!check.node && check.nodeOk, version: check.node })
    const clis = [...new Set(o.personas.map(p => (p.agent === 'codex' || p.agent === 'opencode' ? p.agent : 'claude')))]
    for (const cli of clis) out.push({ id: 'cli', ok: !!check.clis[cli], cli })
    if (o.tracker) out.push({ id: 'gh', ok: check.gh === 'ready', gh: check.gh })
  }
  out.push({ id: 'mode', ok: o.settings.mode === 'auto' })
  return out
}

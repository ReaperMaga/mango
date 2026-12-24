import type { GhRepoLink } from '~/types/ipc'
import type { AgentId } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { automaticPush, managed, needsRepository } from '~/utils/executionPolicy'
import { DEFAULT_SETTINGS, leadOf, newPersona, reviewersOf, teamProblems, type EnvironmentCheck, type TeamProblemCode } from '~/utils/orchestration'
import { enforcesReadOnly } from '~/utils/runCapabilities'
import { patchRun } from '~/utils/runDraft'
import type { AgentAuth } from '@/remote/auth'
import type { TeamRun } from '@/remote/teams'
import { bindPolicy, teamOptions } from '@/remote/teamWorkflow'
import { edited, type RunDraft } from './draft'

/** What stops a run set up here from starting, what starting it does, and the record that starts. Pure: the words are the screen's. */

export type Stop =
  /** The project has a run that is not done: it goes on there. */
  | { kind: 'run'; id: string }
  | { kind: 'install' | 'signIn'; agent: AgentId }
  /** Only a Codex lead plans without being able to write. */
  | { kind: 'planLead'; persona: string }
  /** It publishes on GitHub and the project is not there. */
  | { kind: 'github' }
  | { kind: 'problem'; code: Exclude<TeamProblemCode, 'environment-cli'>; persona?: string }

export interface StartContext {
  /** The agents' CLIs in the environment; null until they are known. */
  installed: readonly AgentId[] | null
  /** Their sign-ins; null while unknown, which never stops a start: the run says what is wrong. */
  auth: readonly AgentAuth[] | null
  /** The project's repository; null for none, undefined while unknown. */
  repo: GhRepoLink | null | undefined
  /** The project's runs as last read. */
  runs: readonly Pick<TeamRun, 'run'>[]
}

/** What `teamProblems` asks of an environment. Node and gh are not looked at from here: the start itself checks Node, and the run says when gh cannot publish. */
function checkOf(installed: readonly AgentId[] | null): EnvironmentCheck | null {
  if (!installed) return null
  const has = (a: AgentId) => installed.includes(a)
  return { node: null, nodeOk: true, clis: { claude: has('claude'), codex: has('codex'), opencode: has('opencode') }, gh: 'ready' }
}

/** The run of this project that is still open, if any: a project has one at a time. */
export const openRun = (runs: StartContext['runs'], path: string) =>
  runs.map(r => r.run).filter(r => r.projectPath === path && !r.archived && r.status !== 'done').sort((a, b) => b.createdAt - a.createdAt)[0]

/** The project's finished runs that this phone may put away: its environment drove them, and they are not yet among the earlier ones. */
export const finishedRuns = <T extends Pick<TeamRun, 'run'>>(runs: readonly T[], path: string): T[] =>
  runs.filter(({ run }) => run.projectPath === path && run.status === 'done' && !run.archived && run.settings.where === 'environment')

/** Everything that stops a start, each once. */
export function startStops(draft: RunDraft, ctx: StartContext): Stop[] {
  const { run } = draft
  const stops: Stop[] = []
  const add = (stop: Stop) => { if (!stops.some(s => JSON.stringify(s) === JSON.stringify(stop))) stops.push(stop) }
  const open = openRun(ctx.runs, run.projectPath)
  if (open) add({ kind: 'run', id: open.id })
  for (const { code, persona } of teamProblems(run, { environment: checkOf(ctx.installed) })) {
    if (code === 'environment-cli') add({ kind: 'install', agent: run.personas.find(p => p.id === persona)!.agent })
    else add({ kind: 'problem', code, ...(persona ? { persona } : {}) })
  }
  for (const { agent } of run.personas) {
    if (ctx.installed?.includes(agent) && ctx.auth?.some(a => a.agent === agent && a.installed && !a.loggedIn)) add({ kind: 'signIn', agent })
  }
  const lead = leadOf(run)
  if (run.settings.planFirst && lead && !enforcesReadOnly(lead)) add({ kind: 'planLead', persona: lead.id })
  if (ctx.repo !== undefined && ctx.repo?.provider !== 'github' && needsRepository(bound(draft))) add({ kind: 'github' })
  return stops
}

const bound = (draft: RunDraft) => {
  const run = startRecord(draft)
  bindPolicy(run, draft.pulls)
  return run
}

/**
 * The record that starts: the draft, where explicit instructions in its goal win over the switches. A goal that requires
 * a review gets a reviewer when the team has none.
 */
export function startRecord({ run: draft, pulls }: RunDraft, now = Date.now()): Orchestration {
  const { commit, fixedReview } = teamOptions(draft.goal, draft.settings.commit, pulls, false)
  return edited(draft, (run) => {
    patchRun(run, { settings: { commit, where: 'environment', mode: 'auto', ...(fixedReview && !run.settings.reviewRounds ? { reviewRounds: DEFAULT_SETTINGS.reviewRounds } : {}) } }, now)
    if (fixedReview && !reviewersOf(run).length) run.personas.push(newPersona('reviewer', run.defaults ?? leadOf(run)!, 'code-quality'))
    // The project's newest run is the one it shows: it is new now, not when somebody first thought of it.
    run.createdAt = now
  })!
}

export type StartFact = 'fullAuto' | 'atWork' | 'planFirst' | 'reviewerJoins' | 'commits' | 'commitYourself' | 'issues' | 'pushPhases' | 'pushCurrent' | 'pushYourself' | 'pulls' | 'merges' | 'nothingLeaves'

/** What starting it means, in the order it is said: read from the record that would start, so it cannot promise less than happens. */
export function startFacts(draft: RunDraft): StartFact[] {
  const run = bound(draft)
  const { pullRequests, merge } = run.policy!
  const push = automaticPush(run)
  const facts: (StartFact | false)[] = [
    'fullAuto',
    'atWork',
    !!run.settings.planFirst && !run.settings.unattended && 'planFirst',
    reviewersOf(run).length > reviewersOf(draft.run).length && 'reviewerJoins',
    run.settings.commit ? 'commits' : (push || pullRequests) && 'commitYourself',
    !!run.tracker && 'issues',
    push ? (managed(run) ? 'pushPhases' : 'pushCurrent') : pullRequests && 'pushYourself',
    pullRequests && 'pulls',
    merge && 'merges',
    !push && !pullRequests && !merge && !run.tracker && 'nothingLeaves',
  ]
  return facts.filter((f): f is StartFact => !!f)
}

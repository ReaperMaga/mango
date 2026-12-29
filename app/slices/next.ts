/**
 * What can happen now, from the record alone: a pause, a crash or another computer goes on by asking again. Pure: nothing
 * in here changes the record.
 */

import type { Check, CommandRun, Slice, SliceRun } from '../types/slices.ts'
import type { AgentId, PlanReason, Step, StepKind } from './contract.ts'
import { LAST, LIMITS, PLAN, undoPlace } from './contract.ts'
import { hasLanded, inWork, isBuilt, isSettled, passed, plannerOf, sliceOf, waitingWords, waitsFor } from './record.ts'

/**
 * Everything that could be done now, the most urgent first. The engine starts what is not going yet and what its lanes have
 * room for, and asks again after each result.
 *
 * Nothing unless the run is `running` and has no `rest`. Steps of an agent on hold are left out until the hold is over.
 * In this order:
 * - `start` while there is no target; then nothing else.
 * - `plan`: `new` while there is no plan; `words` for the person's untaken words for the whole run; `answers` once a
 *   question has an answer the plan was not made with; `correct` while the trial found something (`planTrouble`), the
 *   plan is not approved and corrections are left. At any time, also while slices are in work.
 * - `try` while commands have to run on a new copy of what is there now (`commandsDue`), but not while a `plan` step is due.
 * - Nothing below before the plan is approved (`plan.approvedAt`).
 * - `branch` while `settings.newBranch` is set and is not the target yet; then no other step that needs the target. It comes
 *   after a `plan` or `try` that is due.
 * - `undo`, `merge`, `check` for slices in that state, in the order of `slices`.
 * - `review`, `build` for slices in that state.
 * - `open` for waiting slices whose `after` is settled, in the order of `slices`, while fewer than `settings.atOnce` are in
 *   work (one being opened counts), never while a `plan` step is due (it may change what has not started), and not while a
 *   command of its own checks is still to be tried. Nothing else waits for a trial.
 * - `close` for every copy nobody needs any more: a settled slice's, `plan` when the planner has nothing to do, `last` after
 *   the look, an undo that is over.
 * - `last` when every slice is settled, no `try` is due, at least two have landed, looks are left, and more have landed than
 *   the last look saw.
 */
export function nextSteps(run: SliceRun, now: number): Step[] {
  return dueSteps(run, agent => holds(run, agent, now))
}

/** The agent cannot work yet. */
const holds = (run: SliceRun, agent: AgentId, now: number) => run.holds.some(h => h.agent === agent && (h.until === null || h.until > now))

/** Whose turn a step is; null when no agent is needed. */
export function agentOf(run: SliceRun, kind: StepKind): AgentId | null {
  if (kind === 'plan') return plannerOf(run).agent
  if (kind === 'build') return run.settings.builder.agent
  return kind === 'review' || kind === 'last' ? run.settings.reviewer.agent : null
}

function dueSteps(run: SliceRun, held: (agent: AgentId) => boolean): Step[] {
  if (run.status !== 'running' || run.rest) return []
  const turn = run.planner.turn
  if (!run.target) return [{ kind: 'start', turn }]
  const steps: Step[] = []
  const can = (kind: StepKind) => { const agent = agentOf(run, kind); return !agent || !held(agent) }
  const why = planReason(run)
  if (why && can('plan')) steps.push({ kind: 'plan', why, turn })
  if (!why && tryDue(run)) steps.push({ kind: 'try', turn })
  if (run.plan?.approvedAt === undefined) return steps
  // One step of the planner's part at a time: the branch waits for its turn.
  if (branchDue(run)) return steps.length ? steps : [{ kind: 'branch', turn }]

  const step = (kind: StepKind, s: Slice): Step => ({ kind, slice: s.id, turn: s.turn })
  // A copy that is not in the record any more is made again before anything else happens to its slice.
  const lost = (s: Slice) => inWork(s) && !run.folders[s.id] && !s.landing
  for (const s of run.slices) if (undoDue(s)) steps.push(step('undo', s))
  for (const s of run.slices) if (s.state === 'merging' && !lost(s)) steps.push(step('merge', s))
  for (const s of run.slices) if (s.state === 'checking' && !lost(s)) steps.push(step('check', s))

  // More slices than `atOnce` can be in work when one that was set aside goes on: their agents take turns.
  const ready = run.slices.filter(s => !lost(s) && (s.state === 'reviewing' && can('review') || s.state === 'building' && can('build')))
  const chosen = new Set(firstOf(ready, run.settings.atOnce).map(s => s.id))
  for (const s of ready) if (chosen.has(s.id) && s.state === 'reviewing') steps.push(step('review', s))
  for (const s of ready) if (chosen.has(s.id) && s.state === 'building') steps.push(step('build', s))

  for (const s of run.slices) if (lost(s)) steps.push(step('open', s))
  if (!why) {
    const room = run.settings.atOnce - run.slices.filter(inWork).length
    const waiting = run.slices.filter(s => s.state === 'waiting' && !waitsFor(run, s).length && !triesFirst(run, s))
    const next = new Set(firstOf(waiting, room).map(s => s.id))
    for (const s of waiting) if (next.has(s.id)) steps.push(step('open', s))
  }
  for (const place of Object.keys(run.folders)) if (!placeNeeded(run, place)) steps.push({ kind: 'close', place, turn })
  if (lastDue(run) && can('last')) steps.push({ kind: 'last', turn })
  return steps
}

/** At most `n`, those that have begun first. */
const firstOf = (slices: Slice[], n: number) => [...slices.filter(s => s.now), ...slices.filter(s => !s.now)].slice(0, Math.max(0, n))

const undoDue = (s: Slice) => hasLanded(s) && !!s.undo && !s.undo.problem
const branchDue = (run: SliceRun) => !!run.settings.newBranch && run.target?.branch !== run.settings.newBranch

/** What landed as a commit and is still in. */
export const landedSlices = (run: SliceRun): Slice[] => run.slices.filter(s => hasLanded(s) && s.landed)
/** Whose words say what the run brought. Where no slice had anything to change, theirs say why. */
export const broughtBy = (run: SliceRun): Slice[] => {
  const landed = landedSlices(run)
  return landed.length ? landed : run.slices.filter(hasLanded)
}

function lastDue(run: SliceRun): boolean {
  const landed = landedSlices(run).length
  return landed >= 2 && landed > (run.last?.landed ?? 0) && (run.last?.rounds ?? 0) < LIMITS.lasts
    && run.slices.every(s => isSettled(s) && !undoDue(s)) && !planReason(run) && !tryDue(run)
}

/** Somebody works in the copy, or will. */
function placeNeeded(run: SliceRun, place: string): boolean {
  if (place === PLAN) return run.now?.doing === 'plan' || !!planReason(run) || tryDue(run)
  if (place === LAST) return lastDue(run)
  const s = sliceOf(run, place)
  if (s) return !isSettled(s)
  return run.slices.some(x => undoPlace(x.id) === place && undoDue(x))
}

/** The step still is what the record asks for: same turn, same state. Asked before every result is applied. */
export function isCurrent(run: SliceRun, step: Step): boolean {
  if (run.status !== 'running') return false
  const approved = run.plan?.approvedAt !== undefined
  if (step.kind === 'start') return !run.target
  if (step.kind === 'branch') return approved && !!run.target && branchDue(run)
  if (step.kind === 'close') return !!step.place && !!run.folders[step.place] && !placeNeeded(run, step.place)
  if (step.slice === undefined) {
    if (step.turn !== run.planner.turn || !run.target) return false
    return step.kind === 'plan' || (step.kind === 'try' ? !!run.plan : step.kind === 'last' && approved && lastDue(run))
  }
  const s = sliceOf(run, step.slice)
  if (!s || s.turn !== step.turn) return false
  switch (step.kind) {
    case 'build': return s.state === 'building'
    case 'review': return s.state === 'reviewing'
    // A commit that is about to land may be on the branch already: its result always counts.
    case 'merge': return s.state === 'merging' && (approved || !!s.landing)
    case 'check': return s.state === 'checking' && approved
    case 'open': return (s.state === 'waiting' || inWork(s)) && approved
    case 'undo': return undoDue(s) && approved
    default: return false
  }
}

/** When a step that is on hold may go on; null when nothing waits for time. */
export function wakeAt(run: SliceRun, now: number): number | null {
  const waiting = new Set(dueSteps(run, () => false).map(s => agentOf(run, s.kind)))
  const times = run.holds.filter(h => waiting.has(h.agent) && h.until !== null && h.until > now).map(h => h.until!)
  return times.length ? Math.min(...times) : null
}

/** The agents that have a step to do and wait for the person to sign in. */
export function signInsNeeded(run: SliceRun): AgentId[] {
  const waiting = new Set(dueSteps(run, () => false).map(s => agentOf(run, s.kind)))
  return run.holds.filter(h => h.until === null && waiting.has(h.agent)).map(h => h.agent)
}

export function planReason(run: SliceRun): PlanReason | null {
  if (run.status === 'draft') return null
  if (!run.plan) return 'new'
  if (waitingWords(run).length) return 'words'
  // The plan stands on what was assumed already: that answer changes nothing.
  if (run.plan.questions.some(q => q.answer && q.answer !== q.assumed)) return 'answers'
  return !isBuilt(run) && run.plan.corrections < LIMITS.corrections && planTrouble(run) ? 'correct' : null
}

/** The setup command ran as it is now, and failed: nothing can be tried on such a copy. */
export const setupFailed = (run: SliceRun) => !!run.setup && run.setupRun?.command === run.setup && !passed(run.setupRun)

/** Something has to run on a new copy of what is there now. */
export function tryDue(run: SliceRun): boolean {
  if (!run.plan) return false
  if (!isBuilt(run) && run.setup && run.setupRun?.command !== run.setup) return true
  return !!commandsDue(run, { kind: 'try', turn: run.planner.turn }).length
}

/** Slices that are to make it true, or were. */
export const buildersOf = (run: SliceRun, c: Check): Slice[] => run.slices.filter(s => s.state !== 'dropped' && s.checks.includes(c.id))

/** It has no copy yet, also when it was set aside before it got one. */
const notBegun = (s: Slice) => s.state === 'waiting' || s.aside?.back === 'waiting'

/** Whoever was to make it true has landed, so no slice will prove it any more. What was true before (`already`) every slice proves. */
export function nobodyBuilds(run: SliceRun, c: Check): boolean {
  if (c.already) return run.slices.every(isSettled) && !!landedSlices(run).length
  const builders = buildersOf(run, c)
  return !!builders.length && builders.every(s => s.state === 'merged')
}

/** Nobody has begun to build it, so its command has to fail now. */
export function notBegunOn(run: SliceRun, c: Check): boolean {
  const builders = buildersOf(run, c)
  return !c.already && !!builders.length && builders.every(notBegun)
}

/** Once building goes on: only the trial can say how its command does on what is there now. */
const toTry = (run: SliceRun, c: Check): boolean => !!c.command && c.state === 'open'
  && (nobodyBuilds(run, c) || (c.run?.command !== c.command && (!!c.already || notBegunOn(run, c))))

/** Its builder has to know first whether a command of its own checks proves anything. */
export const triesFirst = (run: SliceRun, s: Slice): boolean => !setupFailed(run) && run.checks.some(c => s.checks.includes(c.id) && toTry(run, c))

/**
 * What running the plan's commands on a copy without changes found. Null: nothing.
 * `setup`: the setup command failed. `failing`: runs of commands that have to pass there, the project's own and those of
 * checks that were true before (`already`). `passing`: checks that have to be built and pass now, so they prove nothing.
 */
export interface PlanTrouble { setup?: CommandRun; failing: CommandRun[]; passing: Check[] }
export function planTrouble(run: SliceRun): PlanTrouble | null {
  if (setupFailed(run)) return { setup: run.setupRun, failing: [], passing: [] }
  const ran = (x: { command: string | null; run?: CommandRun }) => !!x.run && x.run.command === x.command
  const failing = [...run.project.filter(p => p.state === 'untried'), ...run.checks.filter(c => c.already && c.command)]
    .filter(x => ran(x) && !passed(x.run)).map(x => x.run!)
  const passing = run.checks.filter(c => !c.already && c.state !== 'left-out' && ran(c) && passed(c.run))
  return failing.length || passing.length ? { failing, passing } : null
}

/**
 * The commands to run for a step, each once, in the order of the plan, without those that have a result that counts:
 * - `try`: none when the setup command failed, for then nothing can be tried. Before approval: the project's that are
 *   `untried` and every check's that has not run as it is now. Afterwards: the project's that are `untried`; those that have
 *   not run as they are now of open checks nobody has begun to build, and of `already` ones; and those of open checks nobody
 *   builds any more (`nobodyBuilds`). None while a changed plan waits for a new yes.
 * - `check` and `merge`: those `provenBy` names, without a result in `slice.runs` on exactly `slice.change.tree`, passed or
 *   failed.
 * - `undo`: what holds now and has to hold without the slice: the project's that work, and those of proven checks, except
 *   the ones only this slice made true.
 */
export function commandsDue(run: SliceRun, step: Step): string[] {
  if (step.kind === 'try') {
    if (setupFailed(run)) return []
    const project = run.project.filter(p => p.state === 'untried' && p.run?.command !== p.command).map(p => p.command)
    if (isBuilt(run)) return run.plan?.approvedAt === undefined ? [] : [...new Set([...project, ...run.checks.filter(c => toTry(run, c)).map(c => c.command!)])]
    return [...new Set([...project, ...run.checks.filter(c => c.command && c.run?.command !== c.command).map(c => c.command!)])]
  }
  const s = sliceOf(run, step.slice)
  if (!s) return []
  if (step.kind === 'undo') {
    const others = run.checks.filter(c => c.command && holdsNow(c) && holdsWithout(run, c, s))
    return [...new Set([...projectCommands(run), ...others.map(c => c.command!)])]
  }
  if (step.kind !== 'check' && step.kind !== 'merge') return []
  return provenBy(run, s).filter(command => !resultOf(s, command))
}

/** Every slice that names the check, except `but`, has landed or was dropped. */
const landedAll = (run: SliceRun, c: Check, but: Slice) => run.slices.every(x => x.id === but.id || !x.checks.includes(c.id) || isSettled(x))

/** It has to be true also when this slice is taken out: it was not its to make true, or somebody else has done that too. */
export const holdsWithout = (run: SliceRun, c: Check, s: Slice): boolean =>
  !s.checks.includes(c.id) || !!c.already || (buildersOf(run, c).some(x => x.id !== s.id && hasLanded(x)) && landedAll(run, c, s))

/** Only what is known to have passed without a slice can be held against it. */
export const projectCommands = (run: SliceRun) => run.project.filter(p => p.state === 'works').map(p => p.command)

/** It was true on what is there now, so whoever comes next must not break it. */
const holdsNow = (c: Check): boolean => c.state === 'passed' || (!!c.already && c.state === 'open' && c.run?.command === c.command && passed(c.run))

/**
 * The checks that have to be true once this slice has landed, also those without a command: its own that are due with it
 * (every other slice that names them is settled), and all that hold now. What is not proven, or stands on the person's word
 * (`accepted`), is never held against a slice that was not to make it true.
 */
export function checksDue(run: SliceRun, s: Slice): Check[] {
  return run.checks.filter(c => holdsNow(c) || (s.checks.includes(c.id) && landedAll(run, c, s)))
}

/** Every command that has to pass on the slice's content before it lands, each once. */
export function provenBy(run: SliceRun, s: Slice): string[] {
  return [...new Set([...projectCommands(run), ...checksDue(run, s).map(c => c.command).filter(c => c !== null)])]
}

/** How a command went on exactly the content the slice has now. */
export const resultOf = (s: Slice, command: string): CommandRun | undefined =>
  s.change && s.runs.find(r => r.command === command && r.tree === s.change!.tree)

/** Whether files that came into a copy may ask for the setup command again (manifests, lock files). */
export function needsSetup(files: string[]): boolean {
  return files.some(f => {
    const name = f.replaceAll('\\', '/').split('/').pop()!.toLowerCase()
    return MANIFESTS.has(name) || /\.(lock|lockb|csproj|fsproj|vbproj|sln|gemspec|podspec|cabal)$/.test(name) || /^requirements.*\.(txt|in)$/.test(name)
  })
}

const MANIFESTS = new Set([
  'package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.npmrc', '.pnpmfile.cjs', '.yarnrc.yml', '.nvmrc', '.node-version',
  '.tool-versions', 'mise.toml', 'deno.json', 'deno.jsonc', 'cargo.toml', 'rust-toolchain', 'rust-toolchain.toml', 'go.mod', 'go.sum', 'go.work', 'pyproject.toml',
  'setup.py', 'setup.cfg', 'pipfile', '.python-version', 'gemfile', 'composer.json', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'settings.gradle',
  'settings.gradle.kts', 'gradle.properties', 'libs.versions.toml', 'gradle-wrapper.properties', 'directory.packages.props', 'packages.config', 'global.json',
  'nuget.config', 'package.swift', 'package.resolved', 'pubspec.yaml', 'mix.exs', 'rebar.config', 'cmakelists.txt', 'conanfile.txt', 'conanfile.py', 'vcpkg.json',
  'makefile', 'justfile', 'dockerfile', '.gitmodules', 'flake.nix', 'build.sbt', 'stack.yaml', 'manifest.toml', 'project.toml',
])

import type { Orchestration, Phase, PhaseDelivery } from '../types/orchestration.ts'
import type { IssueThread, TrackerDeps } from './orchestrationTracker.ts'
import { MAX_CHECKS, canFinalize, findingsOf, nextJob, parseRepo, reviewersOf, unconfirmed, waitingMessages, type Job } from './orchestration.ts'
import { awaitingPlan, closureHolds } from './runDecisions.ts'
import { automaticPush, workflowRef, runRepository, sha } from './executionPolicy.ts'
import { creationMarker, phaseIssue, taskIssue } from './orchestrationTracker.ts'
import { recordId } from './runWorkflow.ts'
import { cancellableSleep, ciProblem, ciWaitMs, waitForChecks } from './runCi.ts'

/** The desktop and the environment implement the same narrow set of Git and GitHub operations. */
export type WorkflowAction =
  | { kind: 'inspect' }
  | { kind: 'checkout'; branch: string; base: string; start: string; fetch: boolean }
  /** `dirty`: only that `head` is checked out and builds on `start`; uncommitted work and an empty difference are fine. */
  | { kind: 'verify'; branch: string; start: string; head: string; dirty?: boolean }
  /** `previous`: what this run pushed there before (a fix after a red check); only that may be on the remote branch, and `head` builds on it. */
  | { kind: 'publish'; branch: string; head: string; previous?: string }
  | { kind: 'repository' }
  | { kind: 'branch' | 'rules' | 'find'; branch: string }
  | { kind: 'open'; branch: string; base: string; title: string; body: string }
  | { kind: 'pull'; number: number }
  | { kind: 'merge'; number: number; head: string }
  | { kind: 'checks'; head: string }

/**
 * `authorize` comes with every mutation (`checkout`, `publish`, `open`, `merge`). It is synchronous and process-local and
 * throws when the mutation is no longer allowed: Pause, Stop, lost ownership, the person's waiting message, a pending
 * decision, a changed policy, plan, phase, task or reviewed head. A driver that waits (a queue, a lock, a refresh) calls it
 * again immediately before the mutation. It never crosses a process boundary and is never saved.
 */
export type Workflow = (repo: string | undefined, action: WorkflowAction, authorize?: () => void) => Promise<unknown>

const MUTATIONS: ReadonlySet<WorkflowAction['kind']> = new Set(['checkout', 'publish', 'open', 'merge'])

/** Distinguish a refused operation from a failed operation already attempted. */
export class WorkflowInterrupted extends Error {}

function requireThat(condition: unknown, why: string): asserts condition {
  if (!condition) throw new Error(why)
}

function object(value: unknown): Record<string, unknown> {
  requireThat(value && typeof value === 'object' && !Array.isArray(value), 'Missing Git or GitHub evidence.')
  return value as Record<string, unknown>
}

function repository(o: Orchestration) {
  const repo = parseRepo(runRepository(o))
  requireThat(repo, 'Connect the project to its GitHub repository before continuing.')
  const name = repo.owner + '/' + repo.repo
  return { name, url: 'https://' + repo.host + '/' + name }
}

export function verifyIssue(o: Orchestration, p: Pick<Phase, 'issue' | 'issueStale'>, issue: IssueThread) {
  const url = repository(o).url + '/issues/' + p.issue?.number
  requireThat(p.issue && !p.issueStale && issue.state === 'open' && issue.number === p.issue.number &&
    issue.url.toLowerCase() === url.toLowerCase() && p.issue.url.toLowerCase() === url.toLowerCase(),
  'Expected an open, current phase issue at ' + url + '.')
}

/** The same saved review evidence is required by the live workflow and its historical view. */
export function managedReviewComplete(o: Orchestration, p: Phase) {
  // An unattended run went on without the rest, and says so: its pull request stays open (`deliver`).
  if (p.waived !== undefined) return true
  const reviews = p.rounds.flatMap(r => r.reviews)
  const reviewers = reviewersOf(o)
  const required = o.policy?.review || (reviewers.length > 0 && o.settings.reviewRounds > 0)
  const last = p.rounds.at(-1)
  return !findingsOf(p).some(f => f.status !== 'fixed') &&
    !reviews.some(r => r.verdict === 'incomplete') &&
    (!required || (reviewers.length > 0 && o.settings.reviewRounds > 0 && !!last?.reviews.length &&
      reviewers.every(w => reviews.filter(v => v.persona === w.id).at(-1)?.verdict === 'approve'))) &&
    last?.fixed === undefined && !last?.reviews.some(v => v.verdict !== 'approve')
}

function reviewGate(o: Orchestration, p: Phase) {
  requireThat(!o.policy!.validation || p.delivery?.validation || p.waived !== undefined, 'Missing successful validation evidence for ' + p.title + '.')
  requireThat(managedReviewComplete(o, p),
  'Review is incomplete or changes remain on “' + p.title + '”. Increase review rounds or resolve the review before continuing.')
}

export function phaseBranch(p: Phase) {
  const branch = 'feat/mango-' + (p.issue ? p.issue.number : p.id)
  requireThat(/^feat\/mango-[\w-]{1,80}$/.test(branch), 'Invalid phase branch.')
  return branch
}

export function checkedCheckout(value: unknown) {
  const { branch, head, dirty } = object(value)
  requireThat(workflowRef(branch) && sha(head) && typeof dirty === 'boolean', 'Check out a named branch with an initial commit.')
  return { branch, head, dirty }
}

/** The clock and sleep of the optional CI wait (`runCi.ts`); tests give fake ones. */
export interface CiClock { now(): number; sleep?(ms: number): Promise<void> }

export function workflowFor(o: Orchestration, execute: Workflow | undefined, tracker: TrackerDeps | null, save: () => void,
  interrupted: () => boolean, checkpoint?: () => Promise<void>, clock?: CiClock) {
  let activePolicy = o.policy
  const checkControl = () => {
    if (interrupted() || activePolicy !== o.policy) throw new WorkflowInterrupted('Workflow interrupted. Resume to verify the current requirements.')
  }
  /** A mutation is authorized here and again by the driver after its own waits; a read only checks control. */
  const call = async (action: WorkflowAction, authorize?: () => void) => {
    const guard = () => { checkControl(); authorize?.() }
    requireThat(!MUTATIONS.has(action.kind) || authorize, 'A workflow mutation needs its authorization.')
    guard()
    requireThat(execute, 'Git workflow operations are unavailable.')
    return MUTATIONS.has(action.kind) ? execute(runRepository(o), action, guard) : execute(runRepository(o), action)
  }
  const inspect = async () => checkedCheckout(await call({ kind: 'inspect' }))
  const buildsOn = (branch: string, start: string, head: string) => call({ kind: 'verify', branch, start, head, dirty: true })
  const defaultBranch = async () => {
    const data = object(await call({ kind: 'repository' }))
    requireThat(workflowRef(data.default_branch) && data.full_name === repository(o).name, 'Verify the GitHub repository and default branch.')
    return data.default_branch
  }
  const remoteHead = async (branch: string) => {
    const data = object(await call({ kind: 'branch', branch }))
    const head = object(data.commit).sha
    requireThat(data.name === branch && sha(head), 'Could not verify branch ' + branch + '.')
    return head
  }

  async function prepare(i: number, job: Job) {
    const p = o.phases[i]!
    const policy = o.policy!
    const separate = policy.branches || automaticPush(o)
    // Captured before the first read: the checkout is for exactly this policy, plan, phase revision and job.
    const identity = () => JSON.stringify([o.goal, o.plan?.revision, o.plan?.approved, o.plan?.request, o.settings.planFirst,
      p.id, p.revision, p.assignment, p.tasks?.map(t => [t.id, t.status, t.dispatch, t.writes, t.assigned])])
    const asked = identity()
    const authorizeCheckout = () => {
      const next = nextJob(o)
      requireThat(o.status === 'running' && policy === o.policy && o.phases[i] === p && !p.delivery && p.status === 'pending' &&
        identity() === asked && !awaitingPlan(o) && !o.plan?.request && !waitingMessages(o).length &&
        !o.decisions?.some(x => x.status === 'pending' && (x.kind !== 'question' || x.phase === p.id)) &&
        next.kind === job.kind && 'phase' in next && next.phase === i,
      'The phase or plan changed before checkout. Resume to verify the current requirements.')
    }
    let current = await inspect()
    if (!p.delivery) {
      // A validated proposal is not evidence that implementation has begun.
      // Keep every checkout and delivery check before the first dispatch.
      const planned = o.settings.planFirst ? o.plan && o.plan.approved === o.plan.revision : o.format === 2 && p.assignment
      const untouchedPlan = planned && p.tasks?.every(t => t.status === 'pending' && t.startedAt === undefined &&
        t.endedAt === undefined && !t.dispatch && !t.workspace && !t.report && !t.changes && !t.integration && !t.handoff && !t.fix)
      requireThat(p.status === 'pending' && p.startedAt === undefined && p.summary === undefined && (!p.tasks || untouchedPlan), 'This phase already started without verified workflow evidence. Start a new run for this work.')
      const previous = o.phases[i - 1]?.delivery
      const stack = previous && !previous.merged && previous.pushed
      const remote = separate && !!runRepository(o)
      const base = remote ? (stack ? previous.branch : policy.base ?? await defaultBranch()) : current.branch
      requireThat(workflowRef(base), 'Invalid base branch.')
      if (!remote && !previous && policy.base) requireThat(base === policy.base, 'Check out the requested base ' + policy.base + ' first.')
      const start = remote ? await remoteHead(base) : current.head
      if (stack) requireThat(start === previous.head, 'The previous phase branch moved.')
      const branch = separate ? phaseBranch(p) : current.branch
      if (separate) {
        requireThat(!current.dirty && base !== branch && (!remote || branch !== await defaultBranch()), 'A dedicated branch needs a clean working tree and a distinct base.')
        if (current.branch !== branch) await call({ kind: 'checkout', branch, base, start, fetch: remote }, authorizeCheckout)
        current = await inspect()
        requireThat(current.branch === branch && current.head === start && !current.dirty, 'Could not verify the new branch at the expected base commit.')
      }
      p.delivery = { branch, base, start }
      save()
    }
    const d = p.delivery
    requireThat(current.branch === d.branch && (!separate || (d.branch === phaseBranch(p) && d.base !== d.branch)),
      'Switch back to the verified phase branch ' + d.branch + '.')
    if (separate && runRepository(o)) requireThat(d.branch !== await defaultBranch(), 'The phase branch is now the default branch.')
    return { d, current }
  }

  /** The last phase before `i` that was not left out. */
  const phaseBefore = (i: number) => o.phases.slice(0, i).findLast(x => !x.skipped)

  /**
   * Work that began before the person asked for delivery: it is all in the current commit. That commit gets the phase's
   * branch, on top of the last pull request still open or the default branch, so what this phase delivers includes it.
   */
  async function adopt(i: number) {
    const p = o.phases[i]!
    const policy = o.policy!
    const separate = policy.branches || automaticPush(o)
    let current = await inspect()
    requireThat(!current.dirty || !separate && !o.settings.commit, 'Commit all phase changes on ' + current.branch + ' before continuing.')
    const { head } = current
    let { branch } = current
    let base = branch
    if (separate) {
      requireThat(!o.tracker || p.issue, 'An open phase issue is required.')
      const main = runRepository(o) ? await defaultBranch() : undefined
      const open = o.phases.slice(0, i).findLast(x => x.delivery?.pushed && !x.delivery.merged)?.delivery
      base = open?.branch ?? policy.base ?? main ?? current.branch
      branch = phaseBranch(p)
      requireThat(base !== branch && branch !== main, 'A dedicated branch needs a distinct base.')
      if (current.branch !== branch) {
        await call({ kind: 'checkout', branch, base, start: head, fetch: false }, () => {
          requireThat(o.status === 'running' && policy === o.policy && o.phases[i] === p && !p.delivery && !waitingMessages(o).length &&
            !awaitingPlan(o) && !o.decisions?.some(x => x.status === 'pending'), 'The run changed before checkout. Resume to verify the current requirements.')
        })
        current = await inspect()
      }
      requireThat(current.branch === branch && current.head === head && !current.dirty, 'Could not verify the new branch at the expected commit.')
    }
    p.delivery = { branch, base, start: head, head }
    save()
    return p.delivery
  }

  async function verifyPull(d: PhaseDelivery) {
    requireThat(d.pull && d.head, 'Missing pull request or phase commit.')
    const v = object(await call({ kind: 'pull', number: d.pull.number }))
    const repo = repository(o)
    const head = object(v.head)
    const base = object(v.base)
    requireThat(v.number === d.pull.number && v.html_url === repo.url + '/pull/' + v.number &&
      object(head.repo).full_name === repo.name && object(base.repo).full_name === repo.name &&
      head.ref === d.branch && base.ref === d.base && head.sha === d.head &&
      (v.state === 'open' || v.merged === true), 'Expected a live pull request for ' + d.branch + ' at ' + d.head + ' targeting ' + d.base + '.')
    d.pull.url = v.html_url as string
    if (v.merged === true) d.merged = true
    else delete d.merged
  }

  async function deliver(i: number, d: PhaseDelivery, authorize: () => void) {
    const p = o.phases[i]!
    const policy = o.policy!
    const { branch, head, base } = d
    if (!policy.pullRequests && !automaticPush(o) && !policy.ci) return
    requireThat(head, 'A verified commit is required before publication.')
    if (automaticPush(o) && d.pushed !== head) {
      requireThat(branch === phaseBranch(p) && branch !== await defaultBranch(), 'Direct pushes are prohibited.')
      const rules = await call({ kind: 'rules', branch })
      requireThat(Array.isArray(rules) && !rules.length, 'The phase branch has GitHub protection rules. Publish manually or choose an unprotected branch.')
      await checkpoint?.()
      // Pushed before a crash, ahead of the save: the branch is there already and is not pushed again.
      // (No branch yet, or an unreadable one: push, as always; the read after the push decides.)
      const there = await call({ kind: 'branch', branch }).then(v => object(object(v).commit).sha, () => undefined)
      if (there !== head) await call({ kind: 'publish', branch, head, ...(d.pushed ? { previous: d.pushed } : {}) }, authorize)
    }
    // Where the person pushes, the branch may not be there at all yet.
    requireThat(await (automaticPush(o) ? remoteHead(branch) : remoteHead(branch).catch(() => undefined)) === head, 'Publish ' + branch + ' at the verified commit before continuing.')
    d.pushed = head
    save()
    if (policy.pullRequests) {
      if (!d.pull) {
        const list = await call({ kind: 'find', branch })
        requireThat(Array.isArray(list) && list.length <= 1, 'Cannot identify a unique pull request for ' + branch + '.')
        const { title } = phaseIssue(o, i)
        const refs = [p.issue!, ...(p.tasks ?? []).flatMap(t => t.issue ? [t.issue] : [])].map(x => '#' + x.number)
        await checkpoint?.()
        authorize()
        const made = object(list[0] ?? await call({ kind: 'open', branch, base, title, body: 'Refs ' + refs.join(', ') + '\n\n' + p.summary +
          (p.waived === undefined ? '' : '\n\n**Not verified, please review before merging.** ' + p.waived) }, authorize))
        requireThat(typeof made.number === 'number' && Number.isSafeInteger(made.number) && made.number > 0, 'GitHub did not return a PR number.')
        d.pull = { number: made.number, url: repository(o).url + '/pull/' + made.number }
        save()
      }
      const number = d.pull.number
      await verifyPull(d)
      requireThat(d.pull.number === number, 'The pull request changed during verification.')
    }
    const pull = d.pull?.number
    if (policy.ci && p.waived === undefined) await checks(d)
    // Work nobody could prove is delivered for the person to look at, never merged.
    if (policy.merge && !d.merged && p.waived === undefined) {
      await checkpoint?.()
      const authorizeMerge = () => {
        authorize()
        requireThat(pull && pull === d.pull?.number && d.pushed === head && (!policy.ci || d.ciPassedHead === head),
          'The verified pull request or checks changed before merge.')
      }
      await call({ kind: 'merge', number: pull!, head }, authorizeMerge)
      await verifyPull(d)
      requireThat(d.merged, 'GitHub has not merged the verified PR.')
    }
    save()
  }

  async function checks(d: PhaseDelivery) {
    const head = d.head
    requireThat(head, 'Missing commit for GitHub checks.')
    delete d.ciPassedHead
    const limit = ciWaitMs(o.settings)
    if (limit) return waitChecks(d, head, limit)
    const v = object(await call({ kind: 'checks', head }))
    const runs = v.check_runs
    requireThat(Array.isArray(runs) && runs.length && runs.length === v.total_count &&
      runs.every(x => x.head_sha === head && x.status === 'completed' && x.conclusion === 'success'),
    'Required GitHub checks are missing, pending or failed. Resume after they pass.')
    requireThat(d.head === head, 'The submitted commit changed during GitHub checks.')
    d.ciPassedHead = head
  }

  /**
   * The opted-in bounded wait (`settings.ciWaitMs`). Pause, Stop, lost ownership, the person's message, a revoked plan
   * approval or a changed policy end it at once without publishing. A pass is checked again before anything goes on:
   * the same submitted commit, the branch's remote head, and the pull request.
   */
  async function waitChecks(d: PhaseDelivery, head: string, limit: number) {
    const cancelled = () => {
      if (o.status !== 'running' || waitingMessages(o).length || awaitingPlan(o)) return true
      try { checkControl(); return false } catch { return true }
    }
    const now = () => clock?.now() ?? Date.now()
    const w = await waitForChecks(head, limit, d.ci, {
      read: () => call({ kind: 'checks', head }), now, cancelled,
      sleep: clock?.sleep ?? cancellableSleep(cancelled),
      progress: (x) => { d.ci = x; save() },
    })
    if (w.state === 'cancelled') {
      checkControl()
      throw new WorkflowInterrupted(ciProblem(w))
    }
    requireThat(w.state === 'passed', ciProblem(w))
    requireThat(d.head === head, 'The submitted commit changed during GitHub checks.')
    if (d.pushed) requireThat(d.pushed === head && await remoteHead(d.branch) === head, 'The branch ' + d.branch + ' moved while GitHub checks ran.')
    if (d.pull) {
      const number = d.pull.number
      await verifyPull(d)
      requireThat(d.pull.number === number, 'The pull request changed while GitHub checks ran.')
    }
    checkControl()
    requireThat(d.head === head, 'The submitted commit changed during GitHub checks.')
    d.ciPassedHead = head
  }

  async function verifyCompleted(p: Phase) {
    const policy = o.policy!
    const d = p.delivery
    // Part of the branch the next phase makes; the last one of a run makes its own (`beforeJob`).
    if (p.undelivered && !d) return
    requireThat(!p.skipped && p.status === 'done' && d && (!policy.issues || p.issue), 'Missing workflow evidence for ' + p.title + '.')
    reviewGate(o, p)
    if (o.settings.commit || policy.ci || policy.pullRequests || automaticPush(o)) requireThat(d.head && (d.head !== d.start || p.undelivered), 'Missing commit for ' + p.title + '.')
    if (policy.pullRequests) {
      requireThat(d.branch === phaseBranch(p) && d.branch !== d.base && d.pushed === d.head, 'Missing implementation branch for ' + p.title + '.')
      await verifyPull(d)
      if (policy.merge && p.waived === undefined) requireThat(d.merged, 'A required merge is missing.')
    } else if (automaticPush(o)) requireThat(d.head === await remoteHead(d.branch), 'Published branch changed.')
    if (policy.ci && p.waived === undefined) await checks(d)
  }

  async function audit() {
    const policy = o.policy!
    requireThat(canFinalize(o), 'The lead did not confirm completion. Review the remaining work before continuing.')
    for (const p of o.phases) {
      if (policy.taskIssues && !p.undelivered) requireThat((p.tasks ?? []).every(t => t.issue && t.issueClosed), 'Missing task issue for ' + p.title + '.')
      await verifyCompleted(p)
    }
    const last = o.phases.at(-1)!.delivery!
    const current = await inspect()
    const head = last.head ?? last.start
    // Work Mango does not publish may go on in the same folder: the verified commit only has to be part of it still.
    if (current.branch === last.branch && !policy.branches && !automaticPush(o)) {
      if (current.head !== head) await buildsOn(last.branch, head, current.head)
      return
    }
    requireThat(current.branch === last.branch && current.head === head && (!last.head || !current.dirty), 'The checkout changed after the last phase.')
  }

  async function beforeJob(job: Job) {
    const policy = o.policy!
    activePolicy = policy
    if (policy.review) requireThat(reviewersOf(o).length && o.settings.reviewRounds, 'Add a reviewer and enable review rounds.')
    // Delivery asked for once the last phase was closed: everything goes out on one branch, before the goal check.
    if (job.kind === 'check' || job.kind === 'wrap' || job.kind === 'done') {
      const i = o.phases.findLastIndex(x => !x.skipped)
      const last = o.phases[i]
      if (last?.undelivered && last.status === 'done' && (!last.delivery || automaticPush(o) && last.delivery.pushed !== last.delivery.head ||
        policy.pullRequests && !last.delivery.pull)) {
        const d = last.delivery ?? await adopt(i)
        const { head } = d
        await deliver(i, d, () => {
          checkControl()
          requireThat(o.status === 'running' && policy === o.policy && o.phases[i] === last && last.delivery === d && d.head === head &&
            !waitingMessages(o).length && !o.decisions?.some(x => x.status === 'pending'),
          'Publication paused. Resolve pending messages and decisions before continuing.')
        })
      }
    }
    if (job.kind === 'wrap' || job.kind === 'done') return audit()
    if (job.kind === 'plan' && runRepository(o)) await inspect()
    if (!('phase' in job)) return
    const p = o.phases[job.phase]!
    if (!p.delivery) {
      const before = phaseBefore(job.phase)
      // A branch made from the remote now would leave the work before it out.
      if (p.status === 'pending' && before?.undelivered && !before.delivery) p.undelivered = true
      if (p.undelivered && (job.kind === 'review' || job.kind === 'close')) await adopt(job.phase)
    }
    const delivery = p.delivery
    let reviewedHead = delivery?.head
    let reviewedRound = delivery?.round
    // Capture before the first read. Delivery receipts (push, PR, CI) are
    // produced below and must never invalidate their own authorization.
    const inputs = () => JSON.stringify([o.goal, o.runningSince, o.plan?.revision, o.plan?.approved, o.policy,
      runRepository(o), automaticPush(o), o.settings, o.workflow, o.checks, o.lastCheck,
      reviewersOf(o).map(w => [w.id, w.agent, w.model, w.strictness]),
      p.id, p.revision, p.status, p.title, p.goal, p.checks, p.summary, p.issue, p.issueStale, p.issueClosed, p.signOff,
      p.tasks?.map(t => [t.id, t.status, t.dispatch, t.integration, t.issue, t.issueClosed]),
      p.rounds, p.criteria, p.closure, p.delivery?.branch, p.delivery?.start, p.delivery?.base, p.delivery?.validation])
    const initial = job.kind === 'close' ? inputs() : undefined
    if (o.tracker) {
      requireThat(tracker && p.issue && !p.issueClosed, 'An open phase issue is required.')
      verifyIssue(o, p, await tracker.read(p.issue.number))
      if (policy.taskIssues && job.kind !== 'assign' && !p.undelivered) {
        requireThat(!o.tracker.dropped?.length, 'Sync retired issues before dispatching revised tasks.')
        for (const task of p.tasks ?? []) {
          if (task.issue && task.issueStale) {
            requireThat(task.status === 'pending' && !task.issueClosed, 'Check the revised task issue before dispatch.')
            const issue = task.issue
            verifyIssue(o, { issue }, await tracker.read(issue.number))
            const { title, body } = taskIssue(o, p, task)
            await checkpoint?.()
            const currentTask = () => !interrupted() && o.phases[job.phase] === p && p.tasks?.includes(task) &&
              task.issue === issue && task.issueStale && task.status === 'pending' &&
              taskIssue(o, p, task).title === title && taskIssue(o, p, task).body === body
            requireThat(currentTask(), 'Task issue update interrupted.')
            await tracker.edit(issue.number, body, title)
            const updated = await tracker.read(issue.number)
            verifyIssue(o, { issue }, updated)
            requireThat(currentTask() && updated.title === title && updated.body.replaceAll('\r', '').trim() === body.replaceAll('\r', '').trim(),
              'The revised task issue is not synchronized. Check issue #' + issue.number + ' and resume.')
            delete task.issueStale
            save()
            continue
          }
          if (!task.issue) {
            requireThat(task.status === 'pending' && !interrupted(), 'Missing issue before task ' + task.title)
            const { title, body, labels } = taskIssue(o, p, task)
            // Durable intent first: GitHub may accept the issue and the answer still be lost.
            const token = recordId('issue')
            o.tracker.creating = { token, title, at: Date.now(), phase: p.id, task: task.id }
            save()
            await checkpoint?.()
            if (interrupted() || o.phases[job.phase] !== p || !p.tasks?.includes(task) || task.issue || task.status !== 'pending') {
              delete o.tracker.creating
              save()
              checkControl()
              throw new WorkflowInterrupted('Task issue creation interrupted. Resume to verify the current requirements.')
            }
            task.issue = await tracker.create(title, body + '\n' + creationMarker(token), labels)
            delete o.tracker.creating
            save()
          }
          if (['build', 'fix', 'close'].includes(job.kind) || task.status === 'pending') verifyIssue(o, task, await tracker.read(task.issue.number))
        }
      }
    }
    // It gets its branch at its first review, once its work is committed.
    if (p.undelivered && !p.delivery) return
    const { d, current } = await prepare(job.phase, job)
    // The lead amended a commit nobody was given yet: the whole phase is reviewed again from where it began.
    if (o.settings.unattended && job.kind !== 'close' && d.head && !d.pushed && current.head !== d.head) {
      try { await buildsOn(d.branch, d.head, current.head) } catch {
        await buildsOn(d.branch, d.start, current.head)
        delete d.head
        delete d.round
        delete d.ciPassedHead
        reviewedHead = reviewedRound = undefined
        save()
      }
    }
    if (job.kind === 'close') requireThat(delivery === d && reviewedHead === d.head && reviewedRound === d.round,
      'The reviewed revision changed before delivery.')
    const round = p.rounds.filter(r => r.fixed !== undefined).length
    const commit = o.settings.commit || policy.ci || policy.pullRequests || automaticPush(o)
    if (job.kind === 'review' || job.kind === 'close') {
      if (commit) {
        requireThat(!current.dirty, 'Commit all phase changes on ' + d.branch + ' before continuing.')
        if (d.round !== round) {
          const start = d.head ?? d.start
          // A revision (a sign-off rewrite, a revised goal after the check limit) may keep the implementation it
          // already verified on this branch. A normal fix round still needs a new commit.
          requireThat(current.head !== start || d.head && d.round === undefined || p.waived !== undefined, 'No new implementation commit on ' + d.branch + '.')
          if (current.head !== start) {
            await call({ kind: 'verify', branch: d.branch, start, head: current.head })
            requireThat(o.phases[job.phase] === p && p.delivery === d && reviewedHead === d.head && reviewedRound === d.round,
              'The reviewed revision changed during verification.')
            d.head = current.head
            delete d.ciPassedHead
          }
          d.round = round
          save()
        }
      }
      // Where the person commits, their commit of the reviewed files is no change to them.
      if (!commit && current.head !== d.start) await buildsOn(d.branch, d.start, current.head)
      else requireThat(current.head === (d.head ?? d.start), 'The reviewed commit changed.')
    } else if (current.head !== (d.head ?? d.start)) {
      // Commits on top of the verified one: the lead's (a fix the person's message reopened before its review, a turn cut
      // off after committing) or the person's. The next review pins and covers them; history that was rewritten is refused.
      await buildsOn(d.branch, d.head ?? d.start, current.head)
    }
    if (job.kind === 'close') {
      const head = d.head
      const authorize = () => {
        checkControl()
        const next = nextJob(o)
        requireThat(o.status === 'running' && policy === o.policy && initial === inputs() &&
          o.phases[job.phase] === p && p.delivery === d && delivery === d && d.head === head && (!commit || d.round === round),
          'The phase or workflow changed. Resume to verify the current requirements.')
        requireThat(next.kind === 'close' && next.phase === job.phase && !p.skipped && !p.revisionRequested &&
          !waitingMessages(o).length && !p.tasks?.some(t => t.status === 'working' || t.status === 'pending' ||
            t.isolated && t.status === 'done' && t.integration !== 'integrated') &&
          !o.decisions?.some(x => x.status === 'pending') && !closureHolds(o, p).length && !d.integrating &&
          o.outcome?.kind !== 'incomplete' && (o.checks === 0 && !o.lastCheck ||
            o.checks > 0 && o.checks < MAX_CHECKS && o.lastCheck === 'added' || unconfirmed(o)),
          'Publication paused. Resolve pending messages, decisions and phase requirements before continuing.')
        reviewGate(o, p)
      }
      authorize()
      await deliver(job.phase, d, authorize)
      authorize()
    }
  }
  return { beforeJob, verifyCompleted }
}

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import test from 'node:test'
import { WORKLOADS, WORKLOAD_VERSION } from './fixtures/orchestratorWorkloads.ts'
import { EXTRA_WORKLOAD_VERSION, EXTRA_WORKLOADS } from './fixtures/orchestratorWorkloadsExtra.ts'

const release = '4fd8f0408abe74db2b4726474d64307ffdae89cc'
const baseline = 'docs/benchmarks/orchestrator-simulated-before.json'
const script = 'scripts/benchmark-orchestrator.ts'
const run = (...args: string[]) => spawnSync(process.execPath, [script, ...args], {
  windowsHide: true, encoding: 'utf8', timeout: 60000, stdio: 'pipe', maxBuffer: 64 << 20,
})
/** Shallow CI checkouts lack the release commit: tests that need it skip instead of failing. */
const hasRelease = spawnSync('git', ['cat-file', '-e', `${release}^{commit}`], { windowsHide: true, stdio: 'ignore' }).status === 0

test('release benchmark separates verified simulated runs from the three known incorrect completions', () => {
  const before = JSON.parse(readFileSync(baseline, 'utf8'))
  assert.equal(before.source.commit, release)
  assert.equal(before.workloadVersion, WORKLOAD_VERSION)
  assert.equal(before.workloads.length, WORKLOADS.length)
  for (const [i, w] of WORKLOADS.entries()) {
    const { id, result } = before.workloads[i]
    assert.equal(id, w.id)
    assert.equal(result.verified, !w.diagnostic)
    assert.equal(result.end.status, 'done')
    assert.equal(result.turns.total, result.timeline.length)
    assert.ok(result.timing.activeMs <= result.timing.wallMs)
    assert.ok(result.timing.agentMs >= result.timing.activeMs)
    if (w.diagnostic) {
      assert.equal(result.timing.verifiedCompletionMs, null)
      assert.equal(result.acceptance[0].pass, false)
      continue
    }
    assert.equal(result.timing.verifiedCompletionMs, result.timing.wallMs)
    assert.equal(result.verifications.lastCheck, 'complete')
    assert.ok(result.verifications.evidence.tool >= w.phases.length)
    for (const reviewer of w.reviewers) {
      const observed = result.reviewerCoverage.reviewers[reviewer.id]
      assert.equal(observed.phasesReviewed, w.phases.length)
      assert.equal(observed.reviewTurns, w.verifications.reviewTurns[reviewer.id])
    }
  }
})

test('the worktree replay is deterministic with the frozen inputs, including overlapping work and rechecks', () => {
  // CI uses shallow checkouts. Replay the available engine, without requiring the release object.
  const replay = () => JSON.parse(execFileSync(process.execPath, ['scripts/benchmark-orchestrator.ts',
    '--source', 'worktree', '--compare', baseline, '--stdout'], {
    windowsHide: true, encoding: 'utf8', timeout: 30000, stdio: 'pipe',
  }))
  const first = replay()
  assert.deepEqual(replay().workloads, first.workloads)
  assert.equal(first.summary.performance.length, WORKLOADS.filter(w => !w.diagnostic).length)
  for (const item of first.summary.performance) assert.ok(item.verifiedCompletionMs > 0, item.id)
})

test('the worktree is judged by its own runOutcome, and the three diagnostics never count as verified', () => {
  const r = run('--source', 'worktree', '--stdout')
  assert.equal(r.status, 0, r.stderr)
  const report = JSON.parse(r.stdout)
  assert.equal(report.source.classifier, 'runOutcome')
  const diagnostics = WORKLOADS.filter(w => w.diagnostic).map(w => w.id)
  assert.deepEqual(diagnostics, ['diag-strict-major-approve', 'diag-check-incomplete', 'diag-check-limit'])
  for (const w of report.workloads) {
    assert.notEqual(w.result.end.classified, 'unavailable', w.id)
    // Verified completion needs the classifier's own "complete": nothing else lets a run count.
    if (w.result.verified) assert.equal(w.result.end.classified, 'complete', w.id)
    if (w.result.end.classified !== 'complete') assert.equal(w.result.timing.verifiedCompletionMs, null, w.id)
  }
  const classified = Object.fromEntries(report.workloads.map((w: { id: string; result: { end: { classified: string } } }) => [w.id, w.result.end.classified]))
  assert.equal(classified['diag-strict-major-approve'], 'complete')
  assert.equal(classified['diag-check-incomplete'], 'incomplete')
  assert.equal(classified['diag-check-limit'], 'incomplete')
  for (const id of diagnostics) {
    const w = report.workloads.find((x: { id: string }) => x.id === id)
    assert.ok(w.result.acceptance.every((a: { pass: boolean }) => a.pass), id)
    assert.equal(w.result.end.outcome, classified[id])
    if (id === 'diag-strict-major-approve') {
      assert.equal(w.result.end.status, 'done')
      assert.equal(w.result.turns.byJob.fix, 1)
      assert.equal(w.result.turns.byJob.review, 2)
    } else {
      assert.equal(w.result.end.status, 'paused', id)
      assert.equal(w.result.turns.byJob.wrap, undefined, id)
    }
    assert.equal(w.result.verified, false, id)
    assert.equal(w.result.timing.verifiedCompletionMs, null, id)
    assert.ok(!report.summary.performance.some((p: { id: string }) => p.id === id), id)
  }
  for (const p of report.summary.performance) assert.equal(classified[p.id], 'complete', p.id)
})

test('comparison reports new saved outcomes and corrected diagnostics against the frozen release', () => {
  const r = run('--source', 'worktree', '--compare', baseline)
  assert.equal(r.status, 0, r.stderr)
  assert.match(r.stderr, /classifier absent \(release gates\) -> runOutcome/)
  for (const w of WORKLOADS) assert.match(r.stderr, new RegExp(`^${w.id} .* classified absent -> (complete|incomplete)$`, 'm'))
  assert.match(r.stderr, /results differ/)
})

test('the untouched release, without runFacts, is classified unavailable and keeps the release gates', { skip: !hasRelease && 'release object missing (shallow clone)' }, () => {
  const r = run('--source', release, '--only', 'lead-only,diag-check-incomplete', '--stdout')
  assert.equal(r.status, 0, r.stderr)
  const report = JSON.parse(r.stdout)
  assert.equal(report.source.commit, release)
  assert.equal(report.source.classifier, 'unavailable')
  const [lead, diag] = report.workloads
  assert.equal(lead.result.end.classified, 'unavailable')
  assert.equal(lead.result.verified, true)
  assert.equal(lead.result.timing.verifiedCompletionMs, lead.result.timing.wallMs)
  assert.equal(diag.result.end.classified, 'unavailable')
  assert.equal(diag.result.verified, false)
  // Apart from the new field, the release replays exactly as its committed baseline.
  const before = JSON.parse(readFileSync(baseline, 'utf8'))
  for (const w of report.workloads) {
    const { classified: _, ...end } = w.result.end
    assert.deepEqual({ ...w.result, end }, before.workloads.find((b: { id: string }) => b.id === w.id).result, w.id)
  }
})

test('without --out nothing is written, the release baseline included', () => {
  const files = () => Object.fromEntries(readdirSync('docs/benchmarks').map(f => [f, readFileSync(`docs/benchmarks/${f}`, 'utf8')]))
  const before = files()
  const r = run()
  assert.deepEqual(files(), before)
  assert.equal(r.stdout, '')
  // Without the release object (shallow clone) the run fails to read it, and still writes nothing.
  if (hasRelease) {
    assert.equal(r.status, 0, r.stderr)
    assert.match(r.stderr, /nothing written: pass --out/)
  } else assert.notEqual(r.status, 0)
})

test('Git baseline counts both paths, real snapshots and desktop refreshes only on success', () => {
  const git = JSON.parse(readFileSync('docs/benchmarks/orchestrator-git-before.json', 'utf8'))
  assert.equal(git.source.commit, release)
  assert.equal(git.workload.trackedFiles, 201)
  for (const name of Object.keys(git.workload.scenarios)) {
    const row = git.results[name]
    const local = row['in-process'], desktop = row['desktop-process']
    for (const path of [local, desktop]) {
      assert.equal(path.wallMs.n, git.workload.repeats)
      assert.equal(path.checkpoints.mockedMs.n, path.wallMs.n)
      assert.equal(path.refusedRequests, name === 'conflict-resolve' ? 1 : 0)
    }
    assert.ok(local.gitSubprocesses.median > 0)
    assert.equal(local.treeComputations, local.gitBySubcommand['write-tree']?.calls ?? 0)
    assert.ok(local.repeatedUnchangedTrees <= local.treeComputations)
    assert.equal(local.driverRefreshes.count, 0)
    assert.equal(desktop.driverRefreshes.count, (desktop.driverRequests.open ?? 0) +
      (desktop.driverRequests.integrate ?? 0) - desktop.refusedRequests)
    assert.equal(local.snapshotRequests, desktop.snapshotRequests)
    assert.equal(local.checkpoints.count, desktop.checkpoints.count)
  }
})

test('the extra set is labelled apart from the frozen workloads, runs verified on the worktree and refuses the frozen baseline', () => {
  const frozenHash = JSON.parse(readFileSync(baseline, 'utf8')).harness.workloadHash
  const r = run('--set', 'extra', '--source', 'worktree', '--stdout')
  assert.equal(r.status, 0, r.stderr)
  const report = JSON.parse(r.stdout)
  assert.equal(report.workloadVersion, `extra-${EXTRA_WORKLOAD_VERSION}`)
  assert.equal(report.harness.workloads, 'tests/fixtures/orchestratorWorkloadsExtra.ts')
  assert.notEqual(report.harness.workloadHash, frozenHash)
  assert.deepEqual(report.workloads.map((w: { id: string }) => w.id), EXTRA_WORKLOADS.map(w => w.id))
  assert.ok(!report.workloads.some((w: { id: string }) => WORKLOADS.some(f => f.id === w.id)))
  for (const w of report.workloads) {
    assert.equal(w.result.verified, true, w.id)
    assert.equal(w.result.end.classified, 'complete', w.id)
    assert.ok(!w.result.turns.byJob.other, w.id)
  }
  // Plan first is answered by the simulated person: the overlap workload's later phase starts beside the first.
  const overlap = report.workloads.find((w: { id: string }) => w.id === 'x-overlap').result.timeline
  const csv = overlap.find((t: { task?: string }) => t.task === 'csv')
  const build = overlap.find((t: { job: string }) => t.job === 'build')
  assert.ok(csv.start < build.start, 'phase 2 starts before phase 1 is built')
  const refused = run('--set', 'extra', '--source', 'worktree', '--compare', baseline)
  assert.notEqual(refused.status, 0)
  assert.match(refused.stderr, /not comparable/)
})

test('the release runs the extra set with the same scripts, every workload verified', { skip: !hasRelease && 'release object missing (shallow clone)' }, () => {
  const r = run('--set', 'extra', '--source', release, '--stdout')
  assert.equal(r.status, 0, r.stderr)
  const report = JSON.parse(r.stdout)
  assert.equal(report.source.classifier, 'unavailable')
  for (const w of report.workloads) assert.equal(w.result.verified, true, w.id)
})

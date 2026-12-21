import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { WORKLOADS, WORKLOAD_VERSION } from './fixtures/orchestratorWorkloads.ts'

const release = '4fd8f0408abe74db2b4726474d64307ffdae89cc'
const baseline = 'docs/benchmarks/orchestrator-simulated-before.json'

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

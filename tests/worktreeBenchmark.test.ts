import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { previewWorkspace, workspaceSession } from '../app/utils/workerWorktrees.ts'
import { CHECKPOINTS, SharedFolders } from '../app/coordinator/shared.ts'
import {
  MAX_NOISE_FLOOR, MIN_NOISE_FLOOR, args, checkpointer, compareCounts, compareRounds, envelope, measureCheckpoints,
  roundOrder, runPadding, sampleRun, signTest, stats, valueImports, workerLifecycle, type Round,
} from '../scripts/benchmark-worktrees.ts'

/** Rounds whose candidate runs take `ratio` times the reference's, each run off by the given factors. */
function rounds(ratio: number, jitter: number[][]): Round[] {
  return jitter.map(([a1, b1, b2, a2]) => ({ reference: [100 * a1!, 100 * a2!], candidate: [100 * ratio * b1!, 100 * ratio * b2!] }))
}
const quiet = (n: number) => Array.from({ length: n }, (_, i) => [1, 1 + (i % 2 ? 0.01 : -0.01), 1, 1.01])

test('importing the benchmark runs nothing and leaves child_process alone', async () => {
  const cp = await import('node:child_process')
  assert.equal(cp.execFileSync.name, 'execFileSync')
})

test('the worktree benchmark exercises the real launch and integration guards', async () => {
  const task = { id: 'one', title: 'One', isolated: true, writes: ['src/a'] }
  const phase = { id: 'phase', status: 'working', tasks: [task] }
  const o = sampleRun('run', [phase])
  const authorized: string[] = []
  // The benchmark loads several Git revisions against a minimal structural fixture.
  const real = workspaceSession(o as unknown as Parameters<typeof workspaceSession>[0], async (r, authorize) => {
    if (authorize) { authorize(); authorized.push(r.op) }
    return previewWorkspace('/app', r)
  }, async () => {})
  const s = workerLifecycle(real as unknown as Parameters<typeof workerLifecycle>[0])
  await s.before(phase, task)
  await s.after(phase, task)
  await s.integrate(phase, task)
  assert.deepEqual(authorized, ['open', 'integrate'])
})

test('stats are the usual order statistics', () => {
  assert.deepEqual(stats([5, 1, 3, 2, 4]), { n: 5, median: 3, min: 1, max: 5, p25: 2, p75: 4, mad: 1 })
})

test('rounds alternate ABBA and BAAB so neither side always runs first or last', () => {
  assert.deepEqual(roundOrder(0), ['reference', 'candidate', 'candidate', 'reference'])
  assert.deepEqual(roundOrder(1), ['candidate', 'reference', 'reference', 'candidate'])
  for (let i = 0; i < 6; i++) {
    const o = roundOrder(i)
    assert.equal(o.filter(s => s === 'reference').length, 2)
    assert.equal(o[0], o[3])
  }
})

test('the sign test is the exact two-sided binomial', () => {
  assert.equal(signTest(0, 0), 1)
  assert.equal(signTest(5, 0), 0.0625)
  assert.equal(signTest(0, 6), 0.03125)
  assert.equal(signTest(3, 3), 1)
  assert.ok(Math.abs(signTest(1, 6) - 0.125) < 1e-12)
})

test('unchanged code on a quiet machine is "unchanged", never faster or slower', () => {
  const r = compareRounds(rounds(1, quiet(7)))
  assert.equal(r.verdict, 'unchanged')
  assert.equal(r.rounds, 7)
  assert.equal(r.noiseFloorPct, MIN_NOISE_FLOOR * 100)
  assert.ok(Math.abs(r.changePct!) < 2)
})

test('a clear, consistent speed-up beyond the noise floor is "faster" with its ratio and spread', () => {
  const r = compareRounds(rounds(0.6, quiet(7)))
  assert.equal(r.verdict, 'faster')
  assert.equal(r.candidateFasterRounds, 7)
  assert.ok(r.signTestP <= 0.05)
  assert.ok(Math.abs(r.ratio!.median - 0.6) < 0.01)
  assert.ok(r.ratio!.p25 <= r.ratio!.median && r.ratio!.median <= r.ratio!.p75)
  assert.ok(Math.abs(r.changePct! + 40) < 1.5)
  assert.equal(compareRounds(rounds(1.5, quiet(7))).verdict, 'slower')
})

test('a speed-up seen in too few rounds stays inconclusive', () => {
  const five = compareRounds(rounds(0.6, quiet(5)))
  assert.equal(five.verdict, 'inconclusive')
  assert.match(five.reason, /sign test/)
  const two = compareRounds(rounds(0.6, quiet(2)))
  assert.equal(two.verdict, 'inconclusive')
  assert.match(two.reason, /at least 3/)
})

test('noisy timing is inconclusive, even when the medians differ by 25-45%', () => {
  // The review's case: identical Git code differed by 13-45% between sessions. Within a session the same code
  // differs as much, so no verdict is given.
  const noisy = [[1, 1.3, 0.8, 1.4], [1.2, 0.7, 1.1, 0.75], [0.9, 1.35, 1, 1.4], [1.3, 1, 0.7, 1], [1, 0.8, 1.3, 1.25], [0.8, 1.1, 0.7, 1.3], [1.1, 0.75, 1.2, 0.8]]
  for (const ratio of [1, 0.7, 0.6]) {
    const r = compareRounds(rounds(ratio, noisy))
    assert.equal(r.verdict, 'inconclusive', `ratio ${ratio}`)
    assert.match(r.reason, /unreliable/)
    assert.ok(r.noiseFloorPct! > MAX_NOISE_FLOOR * 100)
  }
})

test('a change smaller than the session\'s noise floor is not claimed', () => {
  // Same code differs by about 12% within rounds; a 10% difference is not a verdict either way.
  const mid = Array.from({ length: 8 }, (_, i) => i % 2 ? [1, 1.12, 1, 1.12] : [1.12, 1, 1.12, 1])
  const r = compareRounds(rounds(0.9, mid))
  assert.notEqual(r.verdict, 'faster')
  assert.ok(r.noiseFloorPct! >= 11)
})

test('unusable rounds (missing, zero or non-finite times) are dropped and counted', () => {
  const r = compareRounds([...rounds(1, quiet(3)), { reference: [0, 100], candidate: [100, 100] }, { reference: [100], candidate: [100, 100] }, { reference: [NaN, 1], candidate: [1, 1] }])
  assert.equal(r.rounds, 3)
  assert.equal(r.droppedRounds, 3)
  assert.equal(compareRounds([]).verdict, 'inconclusive')
  assert.equal(compareRounds([]).ratio, null)
})

test('counts are compared exactly and apart from timing', () => {
  const a = { gitSubprocesses: 31, driverRequests: { open: 3 }, checkpoints: 9 }
  const same = compareCounts([a, { ...a }], [{ ...a }, { ...a }])
  assert.equal(same.equal, true)
  assert.deepEqual(same.differences, [])
  assert.deepEqual(same.stable, { reference: true, candidate: true })
  const fewer = compareCounts([a, a], [{ ...a, gitSubprocesses: 24 }, { ...a, gitSubprocesses: 25 }])
  assert.equal(fewer.equal, false)
  assert.deepEqual(fewer.differences, [{ field: 'gitSubprocesses', reference: 31, candidate: 24 }])
  assert.deepEqual(fewer.stable, { reference: true, candidate: false })
  assert.equal(compareCounts([a, a], [a, { ...a, checkpoints: 8 }]).equal, false)
  assert.equal(compareCounts([], []).equal, false)
  // A timing verdict never touches the counts, nor do counts change the verdict.
  assert.equal(compareRounds(rounds(1, quiet(7))).verdict, 'unchanged')
})

test('paired mode keeps standalone options and refuses mixed ones', () => {
  const s = args([])
  assert.equal(s.source, '4fd8f04')
  assert.equal(s.compare, undefined)
  assert.deepEqual(s.checkpointSizes, [2000, 20000, 200000, 2000000])
  const p = args(['--compare', '4fd8f04', '--repeats', '6', '--scenarios', 'preflight,shared-lead', '--modes', 'in-process', '--checkpoint-sizes', 'none'])
  assert.equal(p.compare, '4fd8f04')
  assert.equal(p.candidate, 'worktree')
  assert.deepEqual(p.checkpointSizes, [])
  assert.throws(() => args(['--compare', '4fd8f04', '--source', 'worktree']), /--source is for standalone/)
  assert.throws(() => args(['--candidate', 'worktree']), /needs --compare/)
  assert.throws(() => args(['--compare']), /needs the reference/)
  assert.throws(() => args(['--scenarios', 'nope']), /Unknown scenarios/)
})

test('the measured sources pull in their value imports only', () => {
  const text = readFileSync('app/coordinator/shared.ts', 'utf8')
  assert.deepEqual(valueImports(text), ['../utils/attachments/shared.ts'])
  assert.deepEqual(valueImports('import type { A } from \'./a.ts\'\nexport { b } from "./b.ts"\nimport \'./c.ts\'\nimport x from \'node:fs\''), ['./b.ts', './c.ts'])
})

test('a representative run serializes to about the requested size', () => {
  for (const bytes of [2000, 200_000]) {
    const json = envelope(JSON.stringify({ id: 'r', events: runPadding(bytes) }))
    assert.ok(json.length >= bytes && json.length < bytes * 1.1 + 400, `${json.length} for ${bytes}`)
    assert.ok(json.startsWith('{"mango":"orchestration-v2","v":2,"driver":"environment","run":'))
  }
})

test('checkpoints use the real SharedFolders.put in a scratch home: lock released, history pruned to its cap, home removed', () => {
  const before = new Set(readdirSync(tmpdir()).filter(n => n.startsWith('mango-bench-home-')))
  const r = measureCheckpoints(SharedFolders, CHECKPOINTS, 4000, 3)
  assert.equal(r.samples.length, 3)
  assert.equal(r.historyKept, CHECKPOINTS)
  assert.ok(r.bytes >= 4000)
  for (const s of r.samples) {
    assert.ok(s.ms >= s.putMs && s.putMs > 0)
    assert.ok(Math.abs(s.ms - s.putMs - s.serializeMs) < 1)
  }
  const after = readdirSync(tmpdir()).filter(n => n.startsWith('mango-bench-home-') && !before.has(n))
  assert.deepEqual(after, [])
})

test('a checkpointer saves exactly as the coordinator does and prunes the oldest copies', () => {
  const home = mkdtempSync(join(tmpdir(), 'mango-bench-test-'))
  try {
    const keep = CHECKPOINTS
    const c = checkpointer(SharedFolders, home, 'run-a', keep)
    const run = { id: 'run-a', revision: 0 }
    c.seed(run, [])
    const dir = c.folders.dir('runs')
    assert.equal(c.history(), keep)
    for (let i = 0; i < 3; i++) { run.revision++; c.save(run, []) }
    assert.equal(c.history(), keep)
    const revs = readdirSync(join(dir, 'run-a.history')).map(n => Number(n.split('.')[0])).sort((a, b) => a - b)
    // Only the newest copies replaced are kept: the revisions just before the current one.
    assert.deepEqual(revs, Array.from({ length: keep }, (_, i) => c.rev - keep + i))
    assert.equal(existsSync(join(dir, '.run-a.lock')), false)
    const saved = c.folders.read('runs', 'run-a')!
    assert.equal(saved.rev, c.rev)
    assert.equal(JSON.parse(saved.text).run.revision, 3)
    assert.equal(JSON.parse(saved.text).driver, 'environment')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

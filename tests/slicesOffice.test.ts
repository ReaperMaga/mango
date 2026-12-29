/**
 * Who sits where in a run's Office (`app/slices/office.ts`), without the scene that draws it.
 *
 *   node --test tests/slicesOffice.test.ts      (or: pnpm test)
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { Slice, SliceRun } from '../app/types/slices.ts'
import { desksOf, handoffOf, PLANNER, seatsOf } from '../app/slices/office.ts'
import { sliceRuns } from './fixtures/sliceRuns.ts'

const runs = sliceRuns(Date.UTC(2026, 4, 12, 10, 0))
/** The run with only these slices at work, in these states. */
const at = (states: Record<string, Slice['state']>, atOnce = 3): SliceRun => ({
  ...runs.building, settings: { ...runs.building.settings, atOnce },
  slices: runs.building.slices.map(s => ({ ...s, now: undefined, state: states[s.id] ?? 'waiting' })),
})
const [a, b, c] = runs.building.slices.map(s => s.id) as [string, string, string]
const desks = (run: SliceRun, seats: (string | null)[]) => desksOf(run, seats)

test('nobody changes desks while they work, and a free desk is taken first', () => {
  const first = seatsOf(at({ [a]: 'building', [b]: 'building' }))
  assert.deepEqual(first, [a, b, null])
  const second = seatsOf(at({ [a]: 'merged', [b]: 'reviewing' }), first)
  assert.deepEqual(second, [null, b, null])
  assert.deepEqual(seatsOf(at({ [a]: 'merged', [b]: 'reviewing', [c]: 'building' }), second), [c, b, null])
})

test('a lower number at once sends nobody away who still works', () => {
  const seats = seatsOf(at({ [a]: 'building', [b]: 'building', [c]: 'building' }))
  const fewer = seatsOf(at({ [a]: 'building', [b]: 'building', [c]: 'building' }, 1), seats)
  assert.deepEqual([...fewer].sort(), [a, b, c].sort())
  assert.deepEqual(seatsOf(at({ [b]: 'building' }, 1), seats), [b])
})

test('every run has a planner, and each builder a reviewer beside it', () => {
  for (const [name, run] of Object.entries(runs)) {
    const all = desks(run, seatsOf(run))
    assert.equal(all[0]!.id, PLANNER, name)
    assert.equal(all.filter(d => d.role === 'worker').length, all.filter(d => d.role === 'reviewer').length, name)
    assert.equal(new Set(all.map(d => d.id)).size, all.length, name)
  }
})

test('a change goes to its reviewer and back, and a slice that lands or is new flies nowhere', () => {
  const seats = [a, b, null]
  const building = desks(at({ [a]: 'building', [b]: 'building' }), seats)
  const reviewing = desks(at({ [a]: 'reviewing', [b]: 'building' }), seats)
  assert.deepEqual(handoffOf(building, reviewing), { from: 'builder-1', to: 'reviewer-1' })
  assert.deepEqual(handoffOf(reviewing, building), { from: 'reviewer-1', to: 'builder-1' })
  assert.equal(handoffOf(building, building), null)
  const landed = at({ [a]: 'merged', [b]: 'building' })
  assert.equal(handoffOf(reviewing, desks(landed, seatsOf(landed, seats))), null)
  assert.equal(handoffOf(desks(landed, [null, b, null]), reviewing), null)
})

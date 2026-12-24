import { describe, expect, it, vi } from 'vitest'
import { demoOrchestration } from '~/utils/orchestration'
import type { TeamRun } from '@/remote/teams'
import { freshnessOf, runData } from './data'

// The stores bring React Native; the data is worked out without them.
vi.mock('@/state/threads', () => ({ useThreads: () => undefined }))

const NOW = 1_800_000_000_000
const run = demoOrchestration('env://h/dev/app')
const team = (driver: string | null, patch: Partial<TeamRun['run']> = {}, where: 'environment' | 'here' = 'environment'): TeamRun =>
  ({ run: { ...run, ...patch, settings: { ...run.settings, where } } as TeamRun['run'], driver, rev: 3 })
const options = { now: NOW, freshness: 'remote-current', observedAt: NOW } as const

describe('a run\'s data on the phone', () => {
  it('has the record\'s phases, steps and pictures and leaves the record alone', () => {
    const t = team('environment')
    const before = JSON.stringify(t)
    const data = runData(t, options)
    expect(data.path).toBe('env://h/dev/app')
    expect(data.steps.phases.map(p => p.id)).toEqual(run.phases.map(p => p.id))
    expect(data.steps.all.size).toBeGreaterThan(run.phases.length)
    expect(data.groups.flat()).toHaveLength(data.shots.length)
    expect(JSON.stringify(t)).toBe(before)
  })

  it('steers only what the environment or nobody drives, and never a run put away or one of a computer', () => {
    const mine = (t: TeamRun) => runData(t, options).mine
    expect(mine(team('environment'))).toBe(true)
    expect(mine(team(null))).toBe(true)
    expect(mine(team('laptop'))).toBe(false)
    expect(mine(team('environment', { archived: true }))).toBe(false)
    expect(mine(team(null, {}, 'here'))).toBe(false)
  })

  it('says when what it shows may be behind', () => {
    const read = { offline: false, failing: false, observedAt: NOW }
    expect(freshnessOf(read)).toBe('remote-current')
    expect(freshnessOf({ ...read, offline: true })).toBe('remote-stale')
    expect(freshnessOf({ ...read, failing: true })).toBe('remote-stale')
    expect(freshnessOf({ ...read, observedAt: null })).toBe('unknown')
    expect(runData(team('environment'), { ...options, freshness: 'remote-stale' }).projection.live.freshness).toBe('remote-stale')
  })
})

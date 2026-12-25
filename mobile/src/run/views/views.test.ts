import { describe, expect, it } from 'vitest'
import type { Step } from '~/utils/runSteps'
import type { TimelineBar } from '~/utils/runTimeline'
import { mockRunGraph } from '~/utils/mockRunGraph'
import { projectRun } from '~/utils/runGraph'
import { runSteps } from '~/utils/runSteps'
import { hitsOf } from './hits'
import { axisTicks, beganAt, drawn, memberRows, phaseMark, share } from './time'

describe('the timeline\'s drawing', () => {
  it('names a phase where its name fits, numbers it where only that does, and else leaves it out', () => {
    const p = { ms: 50, title: 'Refund model', n: 2 }
    expect(phaseMark(p, 100, 358)).toBe('Refund model')
    expect(phaseMark(p, 100, 100)).toBe('2')
    expect(phaseMark(p, 100, 200, 1.6)).toBe('2')
    expect(phaseMark({ ...p, ms: 1 }, 100, 358)).toBe('')
    expect(phaseMark(p, 100, 0)).toBe('')
  })

  it('shows as many times as fit beside each other', () => {
    const times = (...words: string[]) => (f: number) => words[f * 4]!
    const en = times('Start', '15m 3s', '30m 6s', '45m 8s', '1h 0m')
    const de = times('Start', '15 min 3 s', '30 min 6 s', '45 min 8 s', '1 h 0 min')
    expect(axisTicks(en, 358)).toEqual([0, 0.25, 0.5, 0.75, 1])
    expect(axisTicks(de, 358)).toEqual([0, 0.5, 1])
    expect(axisTicks(de, 358, 2)).toEqual([0, 1])
    expect(axisTicks(en, 0)).toEqual([0, 1])
  })

  it('stays on the axis', () => {
    expect([share(-5, 100), share(25, 100), share(900, 100)]).toEqual(['0%', '25%', '100%'])
  })

  it('draws what counted over the rest, and what runs over all', () => {
    const bar = (id: string, state = 'done'): TimelineBar => ({ key: id, node: id, step: { id, state } as Step, kind: 'work', from: 0, ms: 1, who: 'a' })
    expect(drawn([bar('now', 'run'), bar('long'), bar('x')], new Set(['long'])).map(b => b.key)).toEqual(['x', 'long', 'now'])
  })

  it('lists what a member did in the order it began, a step\'s tries as one', () => {
    const bar = (key: string, from: number, step: string | null): TimelineBar => ({ key, node: key, step: step ? { id: step } as Step : null, kind: 'assign', from, ms: 10, who: 'a' })
    const rows = memberRows([bar('1', 0, 'a'), bar('2', 40, 'b'), bar('3', 20, null), bar('4', 60, 'a')])
    expect(rows.map(r => [r.key, r.ms])).toEqual([['a', 20], ['3', 10], ['b', 10]])
  })

  it('gives the date too once a run went on past midnight', () => {
    const noon = new Date(2026, 0, 5, 12).getTime()
    const short = beganAt(noon, { from: noon, total: 60_000 })
    const long = beganAt(noon, { from: noon, total: 48 * 3_600_000 })
    expect(long.length).toBeGreaterThan(short.length)
  })
})

describe('find in a run', () => {
  const run = mockRunGraph('review-loop')
  const projection = projectRun(run, { now: run.updatedAt, freshness: 'local', observedAt: null })
  const data = { projection, steps: runSteps(run, projection.graph, projection.live) }

  it('finds nothing for no words', () => {
    expect(hitsOf(data, '  ', n => n.title ?? '')).toEqual([])
  })

  it('names the finding a step was found by', () => {
    const finding = projection.graph.nodes.find(n => n.kind === 'finding' && n.title)!
    const hits = hitsOf(data, finding.title!, n => n.title ?? '')
    expect(hits.find(h => h.id === data.steps.of.get(finding.id))?.inside).toBe(finding.title)
  })
})

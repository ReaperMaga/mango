import { afterEach, describe, expect, it } from 'vitest'
import type { Part } from '~/types/chat'
import { t } from '@/i18n'
import { usePrefs } from '@/state/prefs'
import { endedSteps, failedSteps, segmentsOf, summaryOf, tookOf, type Step } from './segments'

type Tool = Extract<Part, { type: 'tool' }>
const tool = (extra: Partial<Tool> = {}): Tool => ({ type: 'tool', tool: 'bash', target: 'ls', status: 'ok', ...extra })
const thought = (seconds: number, id?: string): Step => ({ type: 'thinking', text: 'Hm.', seconds, ...(id ? { id } : {}) })
const text = (s: string): Part => ({ type: 'text', text: s })

/** `steps:2` for a folded run, else the part's kind and position. */
const shape = (...args: Parameters<typeof segmentsOf>) =>
  segmentsOf(...args).map(s => (s.kind === 'steps' ? `steps:${s.steps.length}` : `${s.part.type}@${s.i}`))

afterEach(() => usePrefs.setState({ locale: 'system' }))

describe('segmentsOf', () => {
  it('folds steps in a row, one or many, and keeps the rest on its own', () => {
    expect(shape([thought(3), tool(), text('a'), tool(), text('b')], 'all')).toEqual(['steps:2', 'text@2', 'steps:1', 'text@4'])
  })

  it('never folds a delegated task, a call that made a pull request or issue, or one with pictures', () => {
    const made = tool({ target: 'gh pr create --fill', output: 'https://github.com/acme/shop/pull/12' })
    const shot = tool({ tool: 'other', images: [{ id: 'i', name: 'a.png', path: '/a.png', mime: 'image/png', size: 1, kind: 'image' }] })
    expect(shape([tool(), tool({ childId: 'c' }), tool(), made, shot, tool()], 'all'))
      .toEqual(['steps:1', 'tool@1', 'steps:1', 'tool@3', 'tool@4', 'steps:1'])
  })

  it('leaves out the step under way while the reply is live, and counts it once it is over', () => {
    const parts = [tool(), tool({ status: 'running' }), thought(0)]
    expect(shape(parts, 'all', true)).toEqual(['steps:1'])
    expect(shape(parts, 'all', false)).toEqual(['steps:3'])
    expect(shape([tool({ status: 'running' })], 'all', true)).toEqual([])
    expect(shape([tool({ status: 'running', childId: 'c' })], 'all', true)).toEqual(['tool@0'])
  })

  it('keeps the name of a run while its first steps end, so an open list stays open', () => {
    const key = (first: Tool['status']) => segmentsOf([tool({ id: 'x', status: first }), tool({ id: 'y' })], 'all', true)[0]!.key
    expect(key('running')).toBe(key('ok'))
  })

  it('shows the rows Settings asks for', () => {
    const made = tool({ target: 'gh issue create', output: 'https://github.com/acme/shop/issues/3' })
    const parts: Part[] = [
      thought(2), tool(), tool({ status: 'error' }), made, tool({ childId: 'c' }), text('first'),
      { type: 'approval', command: 'rm x', reason: '', state: 'pending' },
      { type: 'notice', level: 'error', text: 'Stopped.' }, text('last'),
    ]
    expect(shape(parts, 'all')).toEqual(['steps:3', 'tool@3', 'tool@4', 'text@5', 'approval@6', 'notice@7', 'text@8'])
    expect(shape(parts, 'hide-ok')).toEqual(['steps:2', 'tool@3', 'tool@4', 'text@5', 'approval@6', 'notice@7', 'text@8'])
    expect(shape(parts, 'hide')).toEqual(['steps:1', 'tool@3', 'tool@4', 'text@5', 'approval@6', 'notice@7', 'text@8'])
    expect(shape(parts, 'zen')).toEqual(['approval@6', 'notice@7', 'text@8'])
  })
})

describe('the line of a run of steps', () => {
  const steps = [thought(4), tool(), tool({ status: 'error' }), tool({ tool: 'read' }), tool({ tool: 'web', label: 'Browser' }), thought(3)]

  it('counts each kind in order of first appearance, in the language shown', () => {
    usePrefs.setState({ locale: 'en' })
    expect(summaryOf(steps, t)).toBe('Thought for 7s, ran 2 commands, read 1 file, used the browser')
    usePrefs.setState({ locale: 'ru' })
    expect(summaryOf([tool(), tool()], t)).toBe('Выполнены 2 команды')
  })

  it('counts failures, and only what has ended while it is live', () => {
    expect(failedSteps(steps)).toBe(1)
    expect(endedSteps([tool(), thought(0), tool({ status: 'running' })], true)).toHaveLength(1)
    expect(endedSteps([tool(), thought(0), tool({ status: 'running' })], false)).toHaveLength(3)
  })
})

describe('tookOf', () => {
  it('is the bare time, or how it ended when that was not done', () => {
    usePrefs.setState({ locale: 'en' })
    expect(tookOf({}, t)).toBeNull()
    expect(tookOf({ elapsedMs: 5000, outcome: 'done' }, t)).toEqual({ text: '5s', said: 'Worked for 5s' })
    expect(tookOf({ elapsedMs: 5000, outcome: 'stopped' }, t)?.text).toBe('Stopped after 5s')
    expect(tookOf({ elapsedMs: 5000, outcome: 'error' }, t)?.text).toBe('Failed after 5s')
  })
})

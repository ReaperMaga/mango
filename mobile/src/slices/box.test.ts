import { describe, expect, it } from 'vitest'
import type { SliceRun } from '~/types/slices'
import { sliceRuns } from '../../../tests/fixtures/sliceRuns'
import { asksOf, boxOn, followed, stillPicked } from './box'
import type { SlicePage } from './page'

const runs = sliceRuns(Date.UTC(2026, 4, 12, 10, 0))
const rule: SliceRun = { ...runs.done, leftAt: Date.UTC(2026, 4, 12, 10, 0), hints: [{ id: 'h1', text: 'Round once' }] }
/** The slice whose builder is stuck, with nothing else asked before it. */
const stuck = runs.checks

/** One page as it is drawn: what is typed, and what the run does meanwhile. */
class Page {
  page: SlicePage = { text: '', meant: null, at: null, wrong: null, focus: 0, picked: {}, closed: '', rules: null }
  writing = false
  constructor(public run: SliceRun, public step: string | null = null) {}
  get asks() { return asksOf(this.run, this.step, this.page.wrong, this.page.picked) }
  private drawn() {
    // As often as it takes, and it has to come to rest.
    for (let i = 0; i < 5; i++) {
      const now = followed(this.run, this.asks, this.step, this.page, !!this.page.text)
      if (!now) return this
      this.page = { ...this.page, ...now }
    }
    throw new Error('It never comes to rest.')
  }
  type(text = 'Leave the history out') { this.writing = true; this.page = { ...this.page, text }; return this.drawn() }
  leave() { this.writing = false; return this }
  since(run: SliceRun) { this.run = run; return this.drawn() }
  set(patch: Partial<SlicePage>) { this.page = { ...this.page, ...patch }; return this.drawn() }
  get shows() {
    const { question, typed, tell } = boxOn(this.run, this.asks, this.step, this.page, this.writing)
    return [question?.key ?? '-', ...Object.values(typed), ...(tell ? ['told'] : [])].join(' ')
  }
}

describe('the box of a page', () => {
  it('keeps words for the whole run away from every question that comes up', () => {
    for (const [run, key] of [[stuck, 'charge'], [rule, 'rule h1'], [runs.questions, 'pick q1'], [runs.look, 'look vat']] as const) {
      const p = new Page(runs.building).type()
      expect(p.shows).toBe('- run')
      expect(p.since(run).shows, key).toBe('- run')
      expect(p.leave().shows, key).toBe(`${key} run told`)
      // Sent or taken back, the box is for what is asked.
      expect(p.type('').shows, key).not.toContain('told')
    }
  })

  it('keeps an answer with its question, whichever one is looked at', () => {
    const p = new Page(runs.questions).type('PayPal')
    expect(p.shows).toBe('pick q1 pick q1')
    expect(p.set({ at: 'pick q2' }).shows).toBe('pick q2 pick q1 told')
    expect(p.since(runs.plan).shows).toBe('plan run told')
  })

  it('has words for one slice on its own page, and only its questions', () => {
    const p = new Page(runs.building, 'charge').type()
    expect(p.shows).toBe('- slice charge')
    expect(p.since(stuck).shows).toBe('charge slice charge')
    expect(new Page(stuck, 'receipt').asks.map(q => q.key)).toEqual(['receipt'])
    expect(new Page(runs.look, 'check:vat').asks.map(q => q.key)).toEqual(['look vat'])
  })

  it('lets go of what somebody else has settled', () => {
    const p = new Page(runs.done).set({ wrong: 'saved' }).type()
    expect(p.shows).toBe('wrong saved wrong saved')
    const again = { ...runs.done, status: 'running' as const, checks: runs.done.checks.map(c => (c.id === 'saved' ? { ...c, state: 'open' as const } : c)), slices: runs.done.slices.map(s => (s.checks.includes('saved') ? { ...s, state: 'building' as const } : s)) }
    expect(p.since(again).page.wrong).toBeNull()
    expect(p.shows).toMatch(/ run( |$).*told$/)
  })

  it('drops what was picked for a question the plan does not ask any more', () => {
    const picked = { q1: 'Adyen', q9: 'Gone' }
    expect(stillPicked(runs.questions, picked)).toEqual({ q1: 'Adyen' })
    expect(stillPicked(runs.plan, picked)).toEqual({})
    const all = { q1: 'Adyen' }
    expect(stillPicked(runs.questions, all)).toBe(all)
  })
})

import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { LinkedItem } from '~/types/chat'
import type { GhListItem, GhOpenItems } from '~/types/ipc'
import type { GhDetail } from '@/remote/github'
import { usePrefs } from '@/state/prefs'
import { linkRows, opens, rowLabel, type LinkRow, type LinkRowsInput } from './linkRows'

beforeEach(() => usePrefs.setState({ locale: 'en' }))
afterEach(() => usePrefs.setState({ locale: 'system' }))

const GH = 'https://github.com/acme/shop'
const GL = 'https://gitlab.com/acme/apps/app'
const item = (kind: GhListItem['kind'], number: number, title: string, url: string, headRef: string | null = null, state: GhListItem['state'] = 'open'): GhListItem =>
  ({ kind, number, title, url, headRef, state, author: 'ana', updatedAt: '' })

const github: GhOpenItems = {
  provider: 'github', host: 'github.com', owner: 'acme', repo: 'shop',
  items: [
    item('pr', 12, 'Retry refunds', `${GH}/pull/12`, 'fix/refunds'),
    item('issue', 120, 'Cart loses items', `${GH}/issues/120`),
    item('pr', 7, 'Cart badge', `${GH}/pull/7`, 'feat/badge', 'draft'),
  ],
}
const gitlab: GhOpenItems = {
  provider: 'gitlab', host: 'gitlab.com', owner: 'acme/apps', repo: 'app',
  items: [item('pr', 12, 'Use bun', `${GL}/-/merge_requests/12`, 'feat/bun'), item('issue', 12, 'Bench is slow', `${GL}/-/issues/12`)],
}
const linked = (over: Partial<LinkedItem> = {}): LinkedItem => ({
  key: 'github.com/acme/shop#12', kind: 'pr', url: `${GH}/pull/12`, host: 'github.com', owner: 'acme', repo: 'shop', number: 12,
  title: 'Retry refunds', state: 'open', source: 'user', linkedAt: 1, ...over,
})
const onGithub = (over: Partial<LinkRowsInput> = {}) => linkRows({ links: [], list: github, repo: 'acme/shop', provider: 'github', query: '', ...over })
const onGitlab = (over: Partial<LinkRowsInput> = {}) => linkRows({ links: [], list: gitlab, repo: 'acme/apps/app', provider: 'gitlab', query: '', ...over })
const said = (rows: LinkRow[]) => rows.map(r => [r.number, ...r.meta.map(m => m.text)].join(' · '))

describe('the rows on GitHub', () => {
  it('lists what is linked first, and never twice', () => {
    const rows = onGithub({ links: [linked()] })
    expect(said(rows.linked)).toEqual(['#12'])
    expect(said(rows.open)).toEqual(['#120 · Issue', '#7 · Draft · feat/badge'])
    expect(rows.reference).toBeNull()
  })

  it('searches both, by title and branch', () => {
    const rows = onGithub({ links: [linked()], query: 'cart' })
    expect(rows.linked).toEqual([])
    expect(rows.open.map(r => r.number)).toEqual(['#120', '#7'])
    expect(rows.open[0]!.title).toEqual([{ text: 'Cart', hit: true }, { text: ' loses items', hit: false }])
    expect(onGithub({ query: 'fix/refunds' }).open.map(r => r.number)).toEqual(['#12'])
    expect(onGithub({ query: 'nothing like it' })).toEqual({ reference: null, linked: [], open: [] })
  })

  it('finds a number, and offers one the list lacks', () => {
    const rows = onGithub({ query: '12' })
    expect(rows.open.map(r => [r.number, r.hit])).toEqual([['#12', 2], ['#120', 2]])
    expect(rows.reference).toBeNull()
    expect(onGithub({ query: '99' }).reference).toMatchObject({ reference: '#99', title: [{ text: 'Link #99' }], meta: [{ text: 'Looked up in acme/shop' }] })
  })

  it('takes links as people paste them', () => {
    expect(onGithub({ query: 'github.com/acme/shop/pull/12/files?w=1' }).open.map(r => r.number)).toEqual(['#12'])
    const other = 'https://github.com/other/repo/issues/3'
    expect(onGithub({ query: other }).reference).toMatchObject({ reference: other, meta: [{ text: other }] })
    expect(onGithub({ query: 'other/repo#3' }).reference?.reference).toBe('other/repo#3')
  })

  it('still takes a reference while the list could not be read', () => {
    const rows = onGithub({ list: null, repo: null, query: '#5' })
    expect(rows.open).toEqual([])
    expect(rows.reference).toMatchObject({ reference: '#5', meta: [{ text: 'Looked up in this project’s repository' }] })
  })

  it('says what wants a look: checks, review, another repository, the branch', () => {
    const run = (state: 'failure' | 'success') => ({ name: state, workflow: null, state, url: null, description: null, required: false })
    const read = { kind: 'pr', state: 'open', headRef: 'fix/refunds', reviewDecision: 'changes_requested', checks: 'failure', checkRuns: [run('failure'), run('success')] } as unknown as GhDetail
    const [row] = onGithub({ links: [linked()], repo: 'acme/other', details: { 'github.com/acme/shop#12': { item: read } } }).linked
    expect(row!.meta).toEqual([{ text: '1 failed, 1 passed', tone: 'error' }, { text: 'Changes requested', tone: 'waiting' }, { text: 'acme/shop' }, { text: 'fix/refunds' }])
    expect(rowLabel(row!)).toBe('Retry refunds, #12, Open, 1 failed, 1 passed, Changes requested, acme/shop, fix/refunds')
  })

  it('names no repository before it knows the project\'s own', () => {
    expect(said(onGithub({ links: [linked()], list: null, repo: null }).linked)).toEqual(['#12'])
  })

  it('shows the state read just now, and opens only what can be read', () => {
    const item = { kind: 'pr', title: 'Renamed', state: 'merged', stateReason: null } as unknown as GhDetail
    const [row] = onGithub({ links: [linked()], details: { 'github.com/acme/shop#12': { item } } }).linked
    expect(row).toMatchObject({ title: [{ text: 'Renamed' }], look: { word: 'Merged' } })
    expect(opens(row!)).toBe(true)
    expect(opens(onGithub({ links: [linked({ key: 'x', host: 'evil.example' })] }).linked[0]!)).toBe(false)
  })
})

describe('the rows on GitLab', () => {
  const mr = linked({ key: 'gitlab.com/acme/apps/app!12', provider: 'gitlab', host: 'gitlab.com', owner: 'acme/apps', repo: 'app', url: `${GL}/-/merge_requests/12`, title: 'Use bun' })

  it('keeps !12 and #12 apart', () => {
    expect(onGitlab().open.map(r => r.number)).toEqual(['!12', '#12'])
    expect(onGitlab({ query: '!12' }).open.map(r => r.number)).toEqual(['!12'])
    expect(onGitlab({ query: '#12' }).open.map(r => r.number)).toEqual(['#12'])
    // The merge request is linked: the issue with its number still is not.
    const rows = onGitlab({ links: [mr] })
    expect([rows.linked, rows.open].map(l => l.map(r => r.number))).toEqual([['!12'], ['#12']])
  })

  it('offers a number as it was typed, and a project\'s own reference', () => {
    expect(onGitlab({ query: '!40' }).reference).toMatchObject({ reference: '!40', title: [{ text: 'Link !40' }] })
    expect(onGitlab({ query: '40' }).reference?.reference).toBe('40')
    expect(onGitlab({ query: 'acme/apps/other!3' }).reference?.reference).toBe('acme/apps/other!3')
  })
})

it('speaks German', () => {
  usePrefs.setState({ locale: 'de' })
  expect(said(onGithub().open)[2]).toBe('#7 · Entwurf · feat/badge')
  expect(onGitlab({ query: '!40' }).reference).toMatchObject({ title: [{ text: '!40 verknüpfen' }], meta: [{ text: 'Wird in acme/apps/app gesucht' }] })
})

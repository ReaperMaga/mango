import { describe, expect, it, vi } from 'vitest'
import type { GitGraph, GitGraphCommit } from '~/types/ipc'
import { createLaneLayout } from '~/utils/gitLog'
import type { GraphQuery } from '@/remote/gitBatch/graph'
import { graphLines, graphWidth, laneX, MAX_LANES } from './graph'
import { createLog, listed, PAGE } from './log'

const hashOf = (n: number) => n.toString(16).padStart(40, 'a')
/** A line of `n` commits, newest first; every tenth one merges the one three before its parent. */
const history = (n: number): GitGraphCommit[] => Array.from({ length: n }, (_, i) => {
  const id = n - i
  return {
    hash: hashOf(id), shortHash: hashOf(id).slice(0, 7), parents: [id - 1, ...(id % 10 === 0 ? [id - 4] : [])].filter(p => p > 0).map(hashOf),
    subject: `commit ${id}`, author: 'A', authorEmail: 'a@example.com', time: id, refs: [],
  }
})

function repository(n: number) {
  const repo = {
    commits: history(n),
    broken: '',
    asked: [] as GraphQuery[],
    read: async (q: GraphQuery): Promise<GitGraph> => {
      repo.asked.push(q)
      if (repo.broken) throw new Error(repo.broken)
      const head = repo.commits[0]?.hash ?? null
      if (q.refs?.[0]) {
        const at = repo.commits.findIndex(c => c.hash.startsWith(q.refs![0]!))
        if (at < 0) throw new Error('bad revision')
        return { head, branch: 'main', commits: repo.commits.slice(at, at + 1), more: true }
      }
      const all = repo.commits.filter(c => c.subject.includes(q.text ?? ''))
      const skip = q.skip ?? 0
      return { head, branch: 'main', commits: all.slice(skip, skip + q.limit), more: all.length > skip + q.limit }
    },
  }
  return repo
}

describe('the history as it is read', () => {
  it('lays pages out as one graph', async () => {
    const repo = repository(230)
    const log = createLog(repo.read)
    await log.load()
    expect(log.store.getState()).toMatchObject({ phase: 'ready', more: true })
    await log.loadMore()
    await log.loadMore()
    const s = log.store.getState()
    expect(s).toMatchObject({ more: false, loadingMore: false })
    expect(s.commits).toEqual(repo.commits)
    const whole = createLaneLayout()
    expect(s.rows).toEqual(repo.commits.map(whole.place))
    expect(s.lanes).toBe(Math.max(...s.rows.map(r => r.width)))
    const asked = repo.asked.length
    await log.loadMore()
    expect(repo.asked).toHaveLength(asked)
  })

  it('keeps the very same list when a refresh finds nothing new, and reads as far back as was shown', async () => {
    const repo = repository(230)
    const log = createLog(repo.read)
    await log.load()
    await log.loadMore()
    const before = log.store.getState()
    await log.refresh()
    expect(log.store.getState().commits).toBe(before.commits)
    expect(log.store.getState().rows).toBe(before.rows)
    expect(log.store.getState().refreshing).toBe(false)
    repo.commits = history(231)
    await log.refresh()
    expect(log.store.getState().commits).toEqual(repo.commits.slice(0, 2 * PAGE))
  })

  it('keeps the list when a page or a refresh fails, and goes on after a retry', async () => {
    const repo = repository(150)
    const log = createLog(repo.read)
    await log.load()
    repo.broken = 'gone'
    await log.loadMore()
    expect(log.store.getState()).toMatchObject({ phase: 'ready', more: true, moreError: 'gone', loadingMore: false })
    await log.refresh()
    expect(log.store.getState()).toMatchObject({ phase: 'ready', error: 'gone', refreshing: false })
    expect(log.store.getState().commits).toHaveLength(PAGE)
    repo.broken = ''
    await log.loadMore()
    expect(log.store.getState()).toMatchObject({ moreError: '', more: false })
    expect(log.store.getState().commits).toHaveLength(150)
    repo.broken = 'gone'
    await log.load()
    expect(log.store.getState()).toMatchObject({ phase: 'error', error: 'gone', commits: [] })
  })

  it('keeps what git said as it was said: the screen knows a folder without a repository by it, in any language', async () => {
    const repo = repository(150)
    const log = createLog(repo.read)
    repo.broken = '/w/shop in dev is not inside a git repository'
    await log.load()
    expect(log.store.getState()).toMatchObject({ phase: 'error', error: '/w/shop in dev is not inside a git repository' })
  })

  it('reads the next page after a refresh that was under way at the end of the list', async () => {
    const repo = repository(250)
    const log = createLog(repo.read)
    await log.load()
    const refreshing = log.refresh()
    await log.loadMore()
    expect(log.store.getState().commits).toHaveLength(PAGE)
    await refreshing
    expect(log.store.getState().commits).toHaveLength(2 * PAGE)
  })

  it('reads again from the top when commits came in between two pages', async () => {
    const repo = repository(250)
    const log = createLog(repo.read)
    await log.load()
    repo.commits = history(253)
    await log.loadMore()
    const s = log.store.getState()
    expect(s.commits).toEqual(repo.commits.slice(0, 2 * PAGE))
    expect(new Set(s.commits.map(c => c.hash)).size).toBe(s.commits.length)
    expect(s).toMatchObject({ loadingMore: false, refreshing: false, more: true })
  })

  it('searches as a plain list, by text and author, and comes back to the graph', async () => {
    const repo = repository(120)
    const log = createLog(repo.read)
    await log.load()
    await log.search('commit 11 author:"A B"')
    expect(repo.asked.at(-1)).toMatchObject({ text: 'commit 11', author: 'A B', skip: 0 })
    expect(log.store.getState().commits.map(c => c.subject)).toEqual(['commit 119', 'commit 118', 'commit 117', 'commit 116', 'commit 115', 'commit 114', 'commit 113', 'commit 112', 'commit 111', 'commit 110', 'commit 11'])
    expect(log.store.getState().rows).toEqual([])
    const asked = repo.asked.length
    await log.search(' commit  11   author:"A B" ')
    expect(repo.asked).toHaveLength(asked)
    await log.search('')
    expect(log.store.getState().rows).toHaveLength(PAGE)
  })

  it('opens the commit of a pasted hash, shows that of a short one, and takes the rest as text', async () => {
    const repo = repository(300)
    const open = vi.fn()
    const log = createLog(repo.read, open)
    await log.load()
    // Older than what is loaded.
    await log.search(hashOf(3).toUpperCase())
    expect(open).toHaveBeenCalledExactlyOnceWith(hashOf(3))
    expect(listed(log.store.getState()).map(c => c.hash)).toEqual([hashOf(3)])
    await log.search('aaaa')
    expect(open).toHaveBeenCalledTimes(1)
    expect(log.store.getState().hit?.hash).toBe(hashOf(300))
    await log.search('deadbeef')
    expect(open).toHaveBeenCalledTimes(1)
    expect(log.store.getState()).toMatchObject({ hit: null, text: 'deadbeef', phase: 'ready', commits: [] })
  })

  it('is held to one branch, together with a search, and shows all of them again', async () => {
    const asked: GraphQuery[] = []
    const all = history(130)
    const log = createLog(async (q) => {
      asked.push(q)
      const some = (q.refs?.[0] === 'feat/x' ? all.slice(0, 120) : q.refs?.[0] === 'gone' ? [] : all).filter(c => c.subject.includes(q.text ?? ''))
      return { head: all[0]!.hash, branch: 'main', commits: some.slice(q.skip, (q.skip ?? 0) + q.limit), more: some.length > (q.skip ?? 0) + q.limit }
    })
    await log.load()
    expect(asked.at(-1)!.refs).toBeNull()
    await log.show('feat/x')
    expect(log.store.getState()).toMatchObject({ ref: 'feat/x', branch: 'main', phase: 'ready' })
    expect(log.store.getState().rows).toHaveLength(PAGE)
    await log.loadMore()
    expect(asked.at(-1)).toMatchObject({ refs: ['feat/x'], skip: PAGE })
    expect(log.store.getState().commits).toHaveLength(120)
    await log.search('commit 13')
    expect(asked.at(-1)).toMatchObject({ refs: ['feat/x'], text: 'commit 13' })
    await log.show('gone')
    expect(log.store.getState()).toMatchObject({ text: 'commit 13', commits: [], phase: 'ready' })
    const before = asked.length
    await log.show('gone')
    expect(asked).toHaveLength(before)
    await log.show(null)
    expect(log.store.getState().commits.length).toBeGreaterThan(0)
  })

  it('goes on looking a hash up when the branch changes meanwhile, and reads its marks again on a refresh', async () => {
    const repo = repository(300)
    const waiting: Array<() => void> = []
    let held = false
    const log = createLog(async (q) => {
      if (held) await new Promise<void>(resolve => waiting.push(resolve))
      return repo.read(q)
    })
    await log.load()
    held = true
    const first = log.search(hashOf(7))
    held = false
    const second = log.show(hashOf(300))
    waiting.forEach(go => go())
    await Promise.all([first, second])
    expect(log.store.getState()).toMatchObject({ ref: hashOf(300), hit: { hash: hashOf(7) } })
    repo.commits = repo.commits.map(c => (c.hash === hashOf(7) ? { ...c, refs: [{ name: 'here', kind: 'branch' as const, current: false }] } : c))
    await log.refresh()
    expect(log.store.getState().hit!.refs).toHaveLength(1)
  })

  it('drops an answer that comes after a newer question', async () => {
    const waiting: Array<() => void> = []
    const repo = repository(20)
    const log = createLog(async (q) => {
      await new Promise<void>(resolve => waiting.push(resolve))
      return repo.read(q)
    })
    const first = log.load()
    const second = log.search('commit 7')
    waiting[1]!()
    await second
    waiting[0]!()
    await first
    expect(log.store.getState().commits.map(c => c.subject)).toEqual(['commit 7'])
  })
})

describe('a row of the graph', () => {
  it('starts and ends its lines on the row\'s edges at any height, where the next row goes on', () => {
    const layout = createLaneLayout()
    const rows = history(60).map(layout.place)
    for (const height of [60, 73, 96]) {
      const ends = (i: number, edge: 'top' | 'bottom') => graphLines(rows[i]!, height, i === 0).flatMap(({ d, color }) => {
        const [, x, y] = /^M([\d.]+) ([\d.]+)/.exec(d)!
        if (edge === 'top') return y === '0' ? [`${x}/${color}`] : []
        const [, to, bottom] = /([\d.]+)? ?(?:V| )([\d.]+)$/.exec(d)!
        return Number(bottom) === height ? [`${d.includes('C') ? to : x}/${color}`] : []
      })
      for (let i = 0; i + 1 < rows.length; i++) expect(new Set(ends(i, 'bottom')), `row ${i} at ${height}`).toEqual(new Set(ends(i + 1, 'top')))
    }
  })

  it('is never wider than eight lanes', () => {
    expect(graphWidth(1)).toBeLessThan(graphWidth(2))
    expect(graphWidth(30)).toBe(graphWidth(MAX_LANES))
    expect(laneX(MAX_LANES - 1)).toBeLessThan(graphWidth(MAX_LANES))
    expect(laneX(MAX_LANES)).toBeGreaterThan(graphWidth(MAX_LANES))
  })
})

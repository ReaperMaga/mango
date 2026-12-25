import { describe, expect, it } from 'vitest'
import type { GitRef } from '~/types/ipc'
import { branchesToShow, checkoutsOf, typedName } from './menu'

const branch = (name: string, current = false): GitRef => ({ name, kind: 'branch', current })
const remote = (name: string): GitRef => ({ name, kind: 'remote', current: false })
const tag = (name: string): GitRef => ({ name, kind: 'tag', current: false })
const names = (refs: GitRef[], at: { head: string | null; branch: string | null } = { head: 'h', branch: 'main' }) =>
  checkoutsOf({ hash: 'c', refs }, at).branches.map(b => `${b.remote ? 'remote' : 'local'} ${b.name}`)

describe('what of a commit can be checked out', () => {
  it('is the revision, unless HEAD already sits on it without a branch', () => {
    const revision = (hash: string, head: string | null, on: string | null) => checkoutsOf({ hash, refs: [] }, { head, branch: on }).revision
    expect(revision('c', 'h', 'main')).toBe(true)
    expect(revision('c', 'c', 'main')).toBe(true)
    expect(revision('c', 'c', null)).toBe(false)
    expect(revision('c', 'h', null)).toBe(true)
    // No commit yet on the current branch.
    expect(revision('c', null, 'main')).toBe(true)
  })

  it('is every other branch on it, never a tag or HEAD', () => {
    expect(names([tag('v1'), branch('main', true), branch('feat/x'), branch('a')])).toEqual(['local a', 'local feat/x'])
    expect(names([{ name: 'HEAD', kind: 'head', current: true }, tag('v1')], { head: 'c', branch: null })).toEqual([])
  })

  it('is a remote branch only without its local one here or checked out', () => {
    expect(names([remote('origin/feat/x'), branch('feat/x')])).toEqual(['local feat/x'])
    expect(names([remote('origin/main')])).toEqual([])
    expect(names([remote('origin/main')], { head: 'c', branch: null })).toEqual(['remote origin/main'])
    expect(names([remote('origin/feat/x'), branch('x')])).toEqual(['local x', 'remote origin/feat/x'])
  })
})

it('finds branches by any part of their name, the current one apart', () => {
  const b = (name: string) => ({ name }) as never
  const list = { current: 'main', local: [b('main'), b('feat/Pay')], remote: [b('origin/main'), b('origin/feat/pay')] }
  expect(branchesToShow(list, '')).toEqual({ local: ['feat/Pay'], remote: ['origin/main', 'origin/feat/pay'] })
  expect(branchesToShow(list, ' PAY ')).toEqual({ local: ['feat/Pay'], remote: ['origin/feat/pay'] })
  expect(branchesToShow(null, 'x')).toEqual({ local: [], remote: [] })
})

it('writes spaces in a new branch\'s name as dashes', () => {
  expect(typedName('  fix the  tax')).toBe('fix-the-tax')
  expect(typedName('feat/a\tb ')).toBe('feat/a-b-')
})

import type { GitBranchList, GitGraphCommit } from '~/types/ipc'
import { sortGitRefs } from '~/utils/gitLog'

/** What can be done to a commit, and which branches the history can be held to: `rowItems` and `branchItems` of the desktop's `GitLogPanel.vue`. */

/** Where the folder is: the commit HEAD is on, and the branch it has checked out (null: none). */
export interface Place {
  head: string | null
  branch: string | null
}

export type MarkedCommit = Pick<GitGraphCommit, 'hash' | 'shortHash' | 'subject' | 'refs'>

export interface BranchTarget {
  name: string
  remote: boolean
}

export interface Checkouts {
  /** The commit itself, without a branch. */
  revision: boolean
  /** The branches on it, in the order of its marks. */
  branches: BranchTarget[]
}

/** What of a commit can be checked out: nothing that is where the folder already stands. */
export function checkoutsOf(commit: Pick<MarkedCommit, 'hash' | 'refs'>, at: Place): Checkouts {
  const locals = new Set(commit.refs.filter(r => r.kind === 'branch').map(r => r.name))
  const branches = sortGitRefs(commit.refs).flatMap((r): BranchTarget[] => {
    if (r.kind === 'branch') return r.current ? [] : [{ name: r.name, remote: false }]
    if (r.kind !== 'remote') return []
    // Its local branch is one row up, or the one that is checked out.
    const tracking = r.name.slice(r.name.indexOf('/') + 1)
    return tracking === at.branch || locals.has(tracking) ? [] : [{ name: r.name, remote: true }]
  })
  return { revision: commit.hash !== at.head || at.branch !== null, branches }
}

/** The filter's "Current branch": git follows HEAD, so a checkout needs no new choice. */
export const CURRENT_BRANCH = 'HEAD'

/** The branches a search leaves: the current one has a row of its own, before them. */
export function branchesToShow(list: Pick<GitBranchList, 'current' | 'local' | 'remote'> | null, query: string): { local: string[]; remote: string[] } {
  const q = query.trim().toLowerCase()
  const names = (all: readonly { name: string }[]) => all.map(b => b.name).filter(n => n.toLowerCase().includes(q))
  return { local: names(list?.local ?? []).filter(n => n !== list!.current), remote: names(list?.remote ?? []) }
}

/** A branch's name as it is typed: git takes no spaces. */
export const typedName = (text: string) => text.trimStart().replace(/\s+/g, '-')

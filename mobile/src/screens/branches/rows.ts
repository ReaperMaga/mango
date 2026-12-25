import type { GitOperationKind, GitRemoteBranch } from '~/types/ipc'
import { worktreeName } from '~/utils/worktrees'
import type { Key, Params, Translate } from '@/i18n'
import type { BranchList, BranchWorktree, LocalBranch } from '@/remote/gitBatch'

/**
 * What the Branches screen offers, and why something can't run: the desktop's `GitBranchPopup.vue` as plain decisions.
 * Words are keys with their values, so nothing here knows the language.
 */

/** A message to be said in the language shown. */
export type Said = readonly [key: Key, params?: Params, count?: number]
export const say = (tr: Translate, [key, params, count]: Said) => tr(key, params, count)

export type BranchRow = { kind: 'local'; b: LocalBranch } | { kind: 'remote'; b: GitRemoteBranch }

/** Long-lived branches that "Delete local branches" never touches, besides the current one. */
const KEPT = new Set(['main', 'master', 'develop', 'trunk'])

export const matches = (query: string, text: string) => text.toLowerCase().includes(query.trim().toLowerCase())

/** The branch checked out has no commit yet. */
const unborn = (b: LocalBranch) => b.isCurrent && !b.time && !b.subject

/** What a worktree is called: its folder, or that it is the project's own. */
export const treeName = (w: BranchWorktree): Said | string => (w.isMain ? ['worktrees.projectFolder'] : worktreeName(w.path))
export const checkedOutIn = (w: BranchWorktree, tr: Translate): string => {
  const name = treeName(w)
  return tr('git.branches.checkedOutIn', { name: typeof name === 'string' ? name : say(tr, name) })
}

/* ---------- the branch checked out ---------- */

export type HereId = 'update' | 'fetch' | 'push' | 'new'
export interface HereAction {
  id: HereId
  label: Said
  /** How many commits it is about. */
  count?: Said
  /** Why it can't run now. */
  why?: Said
}

const commits = (n: number): Said | undefined => (n ? ['git.branches.commits', undefined, n] : undefined)

/** What can be done where you are: Update, Fetch, Push or Publish, New branch. */
export function hereActions(list: BranchList, operation: GitOperationKind | null): HereAction[] {
  const at = list.local.find(b => b.isCurrent) ?? null
  const upstream = at?.upstream ?? null
  const noRemote: Said | undefined = !list.remotes.length && !upstream ? ['m.git.noRemote'] : undefined
  const stopped: Said | undefined = operation ? ['m.git.finishFirst'] : undefined
  // A rebase stands on no branch until it is over, and git lets no one switch before.
  const noBranch: Said | undefined = at ? undefined : stopped ?? ['m.git.noBranch']
  return [
    {
      id: 'update',
      label: upstream ? ['git.branches.updateFrom', { upstream }] : ['git.branches.update'],
      count: commits(at?.behind ?? 0),
      why: stopped ?? noBranch ?? noRemote ?? (!upstream ? ['git.branches.noTracking'] : at!.upstreamGone ? ['git.branches.upstreamGone', { upstream }] : undefined),
    },
    { id: 'fetch', label: ['git.branches.fetch'], why: noRemote },
    {
      id: 'push',
      label: upstream || !at ? ['git.branches.push'] : ['git.branches.publish'],
      count: commits(at?.ahead ?? 0),
      why: noBranch ?? noRemote ?? (unborn(at!) ? ['git.noCommits'] : undefined),
    },
    { id: 'new', label: ['git.newBranch'], why: stopped },
  ]
}

/* ---------- a branch ---------- */

/** A branch's second line, only for what matters. The current one's counts stand on its actions. */
export function branchLine(row: BranchRow, tr: Translate): string {
  if (row.kind === 'remote') return ''
  const { b } = row
  return [
    !b.isCurrent && b.ahead ? tr('worktrees.ahead', { n: b.ahead }) : '',
    !b.isCurrent && b.behind ? tr('worktrees.behind', { n: b.behind }) : '',
    b.worktree && !b.worktree.gone ? checkedOutIn(b.worktree, tr) : '',
    b.upstreamGone && b.upstream ? tr('git.branches.upstreamGone', { upstream: b.upstream }) : '',
  ].filter(Boolean).join(' · ')
}

/** What is known about a branch, over its actions. `age`: how long ago its last commit was ("3 hours ago"). */
export function branchMeta(row: BranchRow, tr: Translate, age: (time: number) => string): string {
  const out: string[] = []
  if (row.kind === 'local') {
    const { b } = row
    if (b.isCurrent) out.push(tr('git.branches.current'))
    if (b.worktree && !b.worktree.gone) out.push(checkedOutIn(b.worktree, tr))
    out.push(b.upstream ? tr(b.upstreamGone ? 'git.branches.upstreamGone' : 'git.branches.tracks', { upstream: b.upstream }) : tr('git.branches.notPublished'))
  } else out.push(tr('git.branches.onRemote', { remote: row.b.remote }))
  if (row.b.time) out.push(age(row.b.time))
  return out.join(' · ')
}

export type BranchActionId = 'goToTree' | 'checkout' | 'newFrom' | 'merge' | 'rebase' | 'rename' | 'delete'
export interface BranchAction {
  id: BranchActionId
  label: Said
  why?: Said
}

/** A branch's actions in the desktop's order, in groups. */
export function branchActions(row: BranchRow, current: string | null, operation: GitOperationKind | null, tr: Translate): BranchAction[][] {
  const stopped: Said | undefined = operation ? ['m.git.finishFirst'] : undefined
  const local = row.kind === 'local' ? row.b : null
  const isCurrent = !!local?.isCurrent
  const tree = local?.worktree && !local.worktree.gone ? local.worktree : null
  const work: BranchAction[] = []
  // Git checks a branch out in one folder only: one that is out elsewhere is gone to instead.
  if (tree) work.push({ id: 'goToTree', label: ['git.branches.goToTree', { term: tr('shell.vcs.git.worktree') }] })
  else if (!isCurrent) work.push({ id: 'checkout', label: ['git.branches.checkout'], why: stopped })
  work.push({ id: 'newFrom', label: ['git.branches.newFromHere'], why: stopped })
  if (!isCurrent && current !== null) {
    work.push(
      { id: 'merge', label: ['git.branches.mergeInto', { branch: current }], why: stopped },
      { id: 'rebase', label: ['git.branches.rebaseOnto', { branch: current }], why: stopped },
    )
  }
  if (!local) return [work]
  return [work, [
    { id: 'rename', label: ['git.branches.renameItem'], why: unborn(local) ? ['git.noCommits'] : undefined },
    {
      id: 'delete',
      label: ['git.branches.deleteItem'],
      // The repository's own folder never goes with a branch, so git would refuse.
      why: isCurrent ? ['git.branches.switchFirst'] : tree?.isMain ? ['git.branches.checkedOutIn', { name: tr('worktrees.projectFolder') }] : undefined,
    },
  ]]
}

/* ---------- names, and deleting many ---------- */

/** Branch names can't hold spaces: they are typed as dashes. */
export const typedName = (text: string) => text.replace(/\s+/g, '-')

/** Which local branches "Delete local branches" would take, and which it leaves. */
export function clearable(local: readonly LocalBranch[]): { go: LocalBranch[]; stay: LocalBranch[] } {
  const stays = (b: LocalBranch) => b.isCurrent || KEPT.has(b.name) || !!(b.worktree && !b.worktree.gone && b.worktree.isMain)
  return { go: local.filter(b => !stays(b)), stay: local.filter(stays) }
}

export interface Cleared {
  deleted: string[]
  /** Skipped: some of their commits are nowhere else. */
  unmerged: string[]
  failed: { name: string; why: string }[]
  trees: number
}

/** What deleting many came to, as the desktop says it, then why any failed. The unmerged ones are listed by the question about them. */
export function clearedText({ deleted, unmerged, failed, trees }: Cleared, tr: Translate): string {
  const branches = tr('git.branches.count', undefined, deleted.length)
  const done = !deleted.length
    ? ''
    : trees ? tr('git.branches.deletedAndTrees', { branches, trees: tr('git.branches.treeCount', undefined, trees) }) : tr('git.branches.deleted', { branches })
  const left = unmerged.length ? tr('git.branches.unmerged', undefined, unmerged.length) : failed.length ? tr('git.branches.notDeleted', undefined, failed.length) : ''
  return [[done, left].filter(Boolean).join(' '), ...failed.map(f => `${f.name}: ${f.why}`)].join('\n')
}

/** A sentence and the lines under it: "Pulled 3 commits into main." then "12 files changed, +80 −10". */
export function resultLines(text: string): { title: string; detail: string } {
  const at = text.indexOf('\n')
  return at < 0 ? { title: text.trim(), detail: '' } : { title: text.slice(0, at).trim(), detail: text.slice(at + 1).trimEnd() }
}

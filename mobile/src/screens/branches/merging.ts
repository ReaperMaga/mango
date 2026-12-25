import type { GitOperation, GitOperationKind } from '~/types/ipc'
import type { Key, Translate } from '@/i18n'
import type { RemoteBackend } from '@/remote'
import { DIFF_TRUNCATED } from '@/remote/git'
import { takenWhole } from '@/remote/gitBatch/operation'
import type { Said } from './rows'

/** What the banner over a stopped merge or rebase says and offers: the desktop's `GitMergeBanner.vue` as plain decisions. */

/** The headline, its branch names and commits as its values. */
export function headline(o: GitOperation): Said {
  const { branch, incoming, commit } = o
  switch (o.kind) {
    case 'rebase': return branch && incoming ? ['git.merge.rebasing', { branch, incoming }] : ['git.merge.rebasingPlain']
    case 'cherry-pick': return !commit ? ['git.merge.pickingAny'] : branch ? ['git.merge.picking', { commit, branch }] : ['git.merge.pickingPlain', { commit }]
    case 'revert': return !commit ? ['git.merge.revertingAny'] : branch ? ['git.merge.reverting', { commit, branch }] : ['git.merge.revertingPlain', { commit }]
    default: return !branch ? ['git.merge.mergingPlain'] : incoming ? ['git.merge.merging', { incoming, branch }] : ['git.merge.mergingInto', { branch }]
  }
}

/** A message cut where its values stand, so names can be set in mono. */
export function parts(tr: Translate, [key, params = {}]: Said): { text: string; value: boolean }[] {
  const marked = Object.fromEntries(Object.entries(params).map(([name, value]) => [name, `\u0001${value}\u0001`]))
  return tr(key, marked).split('\u0001').map((text, i) => ({ text, value: i % 2 === 1 })).filter(p => p.text)
}

/** Where a rebase is, and the commit being applied. */
export function progress(o: GitOperation, tr: Translate): string {
  return [
    o.kind === 'rebase' && o.step && o.steps ? tr('git.merge.step', { n: o.step, m: o.steps }) : '',
    o.kind !== 'merge' && o.subject ? o.subject : '',
  ].filter(Boolean).join(' · ')
}

/** What the two sides are called. In a rebase "ours" is what the branch goes onto, "theirs" the commit being applied. */
export const sides = (kind: GitOperationKind): { ours: Key; theirs: Key } =>
  (kind === 'rebase' ? { ours: 'git.merge.use.onto', theirs: 'git.merge.use.applied' } : { ours: 'git.merge.use.ours', theirs: 'git.merge.use.theirs' })

/** What stands behind each side, as the desktop's merge editor names it: a branch, or the commit being applied. Empty when git does not say. */
export function sideNames(o: Pick<GitOperation, 'kind' | 'branch' | 'incoming' | 'commit' | 'subject'>): { ours: string; theirs: string } {
  const applied = [o.commit, o.subject].filter(Boolean).join(' ')
  if (o.kind === 'rebase') return { ours: o.incoming ?? '', theirs: applied }
  return { ours: o.branch ?? '', theirs: o.kind === 'merge' ? o.incoming ?? '' : applied }
}

const WORD = { merge: 'merge', rebase: 'rebase', 'cherry-pick': 'cherryPick', revert: 'revert' } as const
export const abortWords = (kind: GitOperationKind): { ask: Key; act: Key } =>
  ({ ask: `git.merge.abortAsk.${WORD[kind]}`, act: `git.merge.abortDo.${WORD[kind]}` })

/** "Abort the merge? Every file goes back …" as a question and what it means. */
export function question(text: string): { title: string; message: string } {
  const at = text.indexOf('? ')
  return at < 0 ? { title: text, message: '' } : { title: text.slice(0, at + 1), message: text.slice(at + 2) }
}

/** What marking a file resolved would keep: conflict markers, or a whole file no side was picked for. Null: it is ready. */
export type Unready = { markers: number } | 'noSide' | null

/**
 * `diff` is the file's against HEAD, `whole` whether a side has to be picked for it (`takenWhole`). Only added lines count
 * as markers: they are what git would commit. In a diff that was cut off there may be more of them.
 */
export function unready(diff: string, whole: boolean, taken: boolean): Unready {
  const markers = diff.match(/^\+{1,2}<{7}(?= |\r?$)/gm)?.length ?? 0
  if (markers) return { markers }
  return !taken && (whole || diff.endsWith(`\n${DIFF_TRUNCATED}\n`)) ? 'noSide' : null
}

/** The same for a file in conflict as it is now. `taken`: a side was picked for it. */
export async function readUnready(git: Pick<RemoteBackend, 'gitBatch' | 'gitDiff'>, path: string, file: string, taken: boolean): Promise<Unready> {
  const [diff, whole] = await Promise.all([git.gitDiff(path, file), takenWhole(git, path, file)])
  return unready(diff, whole, taken)
}

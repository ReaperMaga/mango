import { create } from 'zustand'
import type { GitStatus } from '~/types/ipc'
import { expectMarks, type Mark, type MarkKind } from '~/utils/gitMarks'
import { t } from '@/i18n'
import type { RemoteBackend } from '@/remote'
import { ChangesRefusal, commit, discard, readChanges, stage, stageAll, unstage, type Changes } from '@/remote/gitBatch/changes'
import { messageOf } from '@/screens/names'

/**
 * What the Changes screen and a file's diff know about a folder (the desktop's `stores/git.ts`): a press on a box shows
 * at once and git follows, one action after another; a read that began before an action never undoes what it shows.
 */
type Git = Pick<RemoteBackend, 'gitBatch' | 'gitPush'>

interface Pending extends Mark {
  /** Every file there is, not only the ones named (stage and unstage). */
  all: boolean
  done: (ok: boolean) => void
}

/** Worded each time it is shown: a notice stays while the person changes the language. */
export type Said = () => string
export interface Notice { tone: 'info' | 'error'; title?: Said; text: Said }

export interface FolderState {
  /** As git last said, with what was done since. Undefined: not read yet; null: there is no repository. */
  known: Changes | null | undefined
  /** Why the last read failed. */
  error: Said | null
  pending: readonly Pending[]
  /** `step`: something of a merge under way (a side taken, resolved, continued, aborted). */
  busy: 'commit' | 'push' | 'step' | null
  /** What the last action did, or why it failed. */
  notice: Notice | null
}
const NEW: FolderState = { known: undefined, error: null, pending: [], busy: null, notice: null }

/** Why something failed: Mango's own refusals in the person's language, git's words as they are. */
export function reasonOf(e: unknown): string {
  if (e instanceof ChangesRefusal) return t(`m.gitChanges.${e.key}`, e.params, e.count)
  return messageOf(e)
}

/** `known` as it will read once `marks` are done. */
export function withMarks(known: Changes, marks: readonly Mark[]): Changes {
  if (!marks.length) return known
  const status = { vcs: 'git', isRepo: true, files: known.files } as GitStatus
  return { ...known, files: expectMarks(status, marks).files }
}

export interface CommitAsk {
  message: string
  amend?: boolean
  /** Nothing is staged: everything but conflicts goes in. */
  all?: boolean
  push?: boolean
}

/** `working`: whether a chat works in the folder right now. Nothing here changes it then. */
export function createChanges({ git, working }: { git: Git; working: (path: string) => boolean }) {
  const chains = new Map<string, Promise<unknown>>()
  /** Counts what may have changed a folder, and the reads that began and that are shown. */
  const epochs = new Map<string, number>()
  const failures = new Map<string, number>()
  let reads = 0
  const shown = new Map<string, number>()
  const count = (of: Map<string, number>, path: string) => of.set(path, (of.get(path) ?? 0) + 1)

  /** One action of a folder after another. */
  function inTurn<T>(path: string, work: () => Promise<T>): Promise<T> {
    const next = (chains.get(path) ?? Promise.resolve()).then(work)
    chains.set(path, next.catch(() => {}))
    return next
  }

  const store = create<{ folders: Readonly<Record<string, FolderState>> }>()(() => ({ folders: {} }))
  const of = (path: string) => store.getState().folders[path] ?? NEW
  const patch = (path: string, next: Partial<FolderState>) => store.setState(s => ({ folders: { ...s.folders, [path]: { ...(s.folders[path] ?? NEW), ...next } } }))
  const fail = (path: string, e: unknown, title?: Said) => patch(path, { notice: { tone: 'error', text: () => reasonOf(e), title } })
  const refuseWhileWorking = (path: string) => { if (working(path)) throw new Error(t('m.git.folderBusy')) }

  async function refresh(path: string): Promise<void> {
    const at = epochs.get(path) ?? 0
    const nth = ++reads
    let next: Partial<FolderState>
    try {
      next = { known: await readChanges(git, path), error: null }
    } catch (e) {
      next = { error: () => reasonOf(e) }
    }
    // Something was done since, which reads again itself; or a later read is shown already.
    if (at !== (epochs.get(path) ?? 0) || of(path).pending.length || nth < (shown.get(path) ?? 0)) return
    shown.set(path, nth)
    patch(path, next)
  }

  /** The marks that wait, one call for a run of the same kind. */
  async function runMarks(path: string): Promise<void> {
    const waiting = of(path).pending
    const first = waiting[0]
    if (!first) return
    const end = waiting.findIndex(m => m.kind !== first.kind)
    const batch = end < 0 ? waiting : waiting.slice(0, end)
    const files = [...new Set(batch.flatMap(m => m.files))]
    const all = batch.some(m => m.all)
    let ok = true
    try {
      refuseWhileWorking(path)
      if (first.kind === 'stage') await (all ? stageAll(git, path) : stage(git, path, files))
      else if (first.kind === 'unstage') await unstage(git, path, all ? 'all' : files)
      else await discard(git, path, files)
    } catch (e) {
      ok = false
      count(failures, path)
      fail(path, e)
    }
    count(epochs, path)
    const { known, pending } = of(path)
    patch(path, { pending: pending.filter(m => !batch.includes(m)), ...(ok && known ? { known: withMarks(known, batch) } : {}) })
    if (!of(path).pending.length) void refresh(path)
    for (const m of batch) m.done(ok)
  }

  /** Stage, unstage or discard these files; resolves to whether git did it. */
  function mark(path: string, kind: MarkKind, files: readonly string[], all = false): Promise<boolean> {
    if (!files.length || of(path).busy === 'commit' || of(path).busy === 'step') return Promise.resolve(false)
    try { refuseWhileWorking(path) } catch (e) { fail(path, e); return Promise.resolve(false) }
    return new Promise((done) => {
      count(epochs, path)
      patch(path, { notice: null, pending: [...of(path).pending, { kind, files: [...files], all, done }] })
      void inTurn(path, () => runMarks(path))
    })
  }

  /** Push what `known` says; `done`: what happened before it, so a failure does not read as if nothing did. */
  async function pushNow(path: string, known: Changes | null | undefined, done?: Said): Promise<boolean> {
    patch(path, { busy: 'push' })
    try {
      await git.gitPush(path)
      const branch = known?.branch ?? ''
      const said = () => known && !known.upstream && branch ? t('m.gitChanges.published', { branch })
        : known?.upstream && known.ahead ? t('m.gitChanges.pushed', { upstream: known.upstream }, known.ahead) : t('git.result.pushed')
      patch(path, { notice: { tone: 'info', text: () => done ? `${done()}. ${said()}` : said() } })
      return true
    } catch (e) {
      fail(path, e, done && (() => t('m.gitChanges.notPushed', { done: done() })))
      return false
    }
  }

  /** One slow action, with the folder's buttons off; read again after it. */
  async function act(path: string, busy: 'commit' | 'push', work: () => Promise<boolean>): Promise<boolean> {
    if (of(path).busy) return false
    patch(path, { busy, notice: null })
    const failed = failures.get(path)
    return inTurn(path, async () => {
      try {
        // A file that could not be staged or unstaged: this would commit something else than was shown.
        return failures.get(path) === failed && await work()
      } catch (e) {
        fail(path, e)
        return false
      } finally {
        count(epochs, path)
        patch(path, { busy: null })
        void refresh(path)
      }
    })
  }

  /**
   * One step of a merge under way, in its turn after what was pressed before it, with the folder's buttons off. Settles
   * once the files were read again: they say what is still in conflict.
   */
  function step<T>(path: string, work: () => Promise<T>): Promise<T> {
    return inTurn(path, async () => {
      patch(path, { busy: 'step', notice: null })
      try {
        refuseWhileWorking(path)
        return await work()
      } finally {
        count(epochs, path)
        await refresh(path)
        patch(path, { busy: null })
      }
    })
  }

  /** Commit what is staged (or add it to the last commit); `onCommitted` once it is, before any push. */
  function commitStaged(path: string, { message, amend = false, all = false, push = false }: CommitAsk, onCommitted: () => void): Promise<boolean> {
    return act(path, 'commit', async () => {
      refuseWhileWorking(path)
      if (all) await stageAll(git, path)
      const id = await commit(git, path, message, amend)
      onCommitted()
      const done = () => t(amend ? 'git.result.amended' : 'git.result.committed', { id }).trim()
      patch(path, { notice: { tone: 'info', text: done } })
      return push ? pushNow(path, await readChanges(git, path).catch(() => null), done) : true
    })
  }

  return {
    store,
    refresh,
    mark,
    commit: commitStaged,
    step,
    push: (path: string) => act(path, 'push', () => pushNow(path, of(path).known)),
    say: (path: string, notice: Notice | null) => patch(path, { notice }),
  }
}

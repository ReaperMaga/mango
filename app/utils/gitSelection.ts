/*
 * The Changes view's picked rows: which rows a click takes, which a Shift-click reaches, and what a
 * menu of actions over them can do. Plain Node (tests/gitSelection.test.ts): only types are imported.
 */

/** A row as the pick sees it: the same file can be picked on its staged and its working-tree side. */
export interface PickedRow {
  /** Its identity: `gitFileKey` of the path and side. */
  key: string
  /** The file's path, relative to the working copy; a folder ends with '/'. */
  path: string
  /** Which side of the file this row is. */
  staged: boolean
  /** Both sides' codes: a file git has deleted on either side is not on the disk. */
  index: string | null | undefined
  worktree: string | null | undefined
  /** Both sides changed it: a conflict, which staging or discarding would resolve by itself. */
  conflicted: boolean
}

/** What a pick can do to its files, by their sides and kinds. Paths, as the actions take them. */
export interface PickPlan {
  /** Working-tree rows to stage (conflicts left out: staging one marks it resolved). */
  stage: string[]
  /** Staged rows to unstage. */
  unstage: string[]
  /** Working-tree rows whose changes can be thrown away (conflicts left out). */
  discard: string[]
  /** Rows not tracked yet (git): files that `git add` gives up, or that .gitignore can take. */
  untracked: string[]
  /** The extension every untracked file shares, without its dot, when they all share one. */
  sharedExt: string | null
  /** Rows still on the disk: what deleting from it takes. */
  onDisk: string[]
  /** Rows Unity VCS can lock (a new file can only be locked once checked in). */
  lockable: string[]
  /** How many of the picked rows are conflicts. */
  conflicts: number
}

/** Every row between two of them, both included, in the order they are drawn; the anchor's row when either is gone. */
export function pickRange(keys: string[], from: string, to: string): string[] {
  const a = keys.indexOf(from)
  const b = keys.indexOf(to)
  if (b < 0) return []
  if (a < 0) return [to]
  const [lo, hi] = a <= b ? [a, b] : [b, a]
  return keys.slice(lo, hi + 1)
}

/** The picked rows that still exist, in their order: the others left the lists (staged, discarded, committed). */
export function keepPicked(picked: Iterable<string>, live: Iterable<string>): string[] {
  const there = new Set(live)
  return [...picked].filter(key => there.has(key))
}

/** An extension `.gitignore` can take as `*.<ext>`: letters, digits, `_` and `-`. */
export function ignoreExt(path: string): string | null {
  const name = path.slice(path.lastIndexOf('/') + 1)
  const dot = name.lastIndexOf('.')
  if (dot <= 0) return null
  const ext = name.slice(dot + 1)
  return /^[\p{L}\p{N}_-]+$/u.test(ext) ? ext : null
}

/**
 * What a pick can do, per kind. Two rows of one file (staged and working tree) count once in what the
 * disk and the locks are asked, since those act on the file rather than one side of it.
 */
export function pickPlan(rows: PickedRow[]): PickPlan {
  const stage: string[] = []
  const unstage: string[] = []
  const discard: string[] = []
  const untracked: string[] = []
  const onDisk: string[] = []
  const lockable: string[] = []
  let conflicts = 0
  for (const row of rows) {
    if (row.conflicted) {
      conflicts++
      continue
    }
    const code = row.staged ? row.index : row.worktree
    if (row.staged) unstage.push(row.path)
    else {
      stage.push(row.path)
      discard.push(row.path)
      if (code === '?') untracked.push(row.path)
    }
    if (row.index !== 'D' && row.worktree !== 'D') onDisk.push(row.path)
    // Unity VCS locks a file through a checkout: new files can be locked once checked in.
    if (row.index !== 'A' && row.worktree !== '?' && row.index !== 'D' && row.worktree !== 'D') lockable.push(row.path)
  }
  const exts = new Set(untracked.map(ignoreExt))
  const sharedExt = exts.size === 1 ? [...exts][0] ?? null : null
  const once = (paths: string[]) => [...new Set(paths)]
  return {
    stage: once(stage),
    unstage: once(unstage),
    discard: once(discard),
    untracked: once(untracked),
    sharedExt,
    onDisk: once(onDisk),
    lockable: once(lockable),
    conflicts,
  }
}

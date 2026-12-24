/**
 * Several git commands of a screen's own, run in a project's repository (`RemoteBackend.gitBatch`).
 * A feature keeps its commands, their parsers and the preview's answers (`previewGit`) in files of its
 * own in this folder: nothing in `types.ts` or the backends changes for it.
 */

/** One git command: the subcommand and its arguments, without `git` itself (`['status', '-z']`). */
export interface GitCommand {
  args: readonly string[]
  /** What a write reads from its standard input: a commit message (`commit -F -`), so it never shows in a process list. */
  stdin?: string
  /** The most output a read hands back, in bytes (default 4 MiB, at most 64). */
  cap?: number
}

/** What a command answered. A `code` other than 0 is the command's own answer, never thrown. */
export interface GitResult {
  code: number | null
  out: string
  err: string
  /** `out` passed the cap and the rest was dropped. */
  truncated: boolean
}

export interface GitBatchOptions {
  /** The commands change the repository: they run one after another and stop at the first that fails. */
  write?: boolean
}

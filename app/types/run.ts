/**
 * Run configurations: how a project (or one of its sub-projects) is started, like an IDE's run
 * configurations. Detected ones come from the project's manifests (`utils/runConfigs.ts`); the user's own
 * are kept per project (`stores/run.ts`). Types only, shared with plain-Node code.
 */
import type { RunEnvVar } from './ipc'

/** What a configuration runs; it picks the icon and nothing else. */
export type RunKind =
  | 'npm' | 'deno' | 'cargo' | 'go' | 'python' | 'make' | 'just' | 'compose'
  | 'gradle' | 'maven' | 'dotnet' | 'ruby' | 'php' | 'shell'

/** One command of a configuration: what runs, in which folder, and the ports it serves. */
export interface RunCommand {
  /** The command line, run through the shell: `pnpm run dev`. */
  command: string
  /** The folder it runs in, relative to the project, '/'-separated; '' is the project folder. */
  dir: string
  /**
   * The ports it serves, its own first. When something else already holds the first one, the run gets the
   * next free port instead (as `PORT`). Run proxied (a remote project), they are forwarded to this computer.
   */
  ports: number[]
}

export interface RunConfig extends RunCommand {
  /** Detected: `auto:<dir>:<kind>:<name>`, stable across detections. The user's own: `cfg-<random>`. */
  id: string
  /** Shown in the picker: the script or target, e.g. `dev`. */
  name: string
  kind: RunKind
  /**
   * More commands started along with the first (`command`, `dir`, `ports`), each in a tab of its own: a
   * frontend and its backend in one configuration. Absent or empty: one command.
   */
  also?: RunCommand[]
  env: RunEnvVar[]
  /** Also forward the ports its output mentions (`localhost:5173`) when it runs proxied. */
  autoPorts: boolean
  /** Found in the project's files rather than made by the user; not saved until the user changes it. */
  detected?: boolean
}

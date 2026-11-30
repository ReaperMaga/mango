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

export interface RunConfig {
  /** Detected: `auto:<dir>:<kind>:<name>`, stable across detections. The user's own: `cfg-<random>`. */
  id: string
  /** Shown in the picker: the script or target, e.g. `dev`. */
  name: string
  kind: RunKind
  /** The command line, run through the shell: `pnpm run dev`. */
  command: string
  /** The folder it runs in, relative to the project, '/'-separated; '' is the project folder. */
  dir: string
  env: RunEnvVar[]
  /** Ports to forward to this computer when it runs proxied (a remote project only). */
  ports: number[]
  /** Also forward the ports its output mentions (`localhost:5173`) when it runs proxied. */
  autoPorts: boolean
  /** Found in the project's files rather than made by the user; not saved until the user changes it. */
  detected?: boolean
}

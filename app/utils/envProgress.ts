import type { EnvComponentId } from '~/types/ipc'

/**
 * How far an install inside an environment is, read from what its script prints: every recipe starts with one
 * section line of its own (`==> Claude Code (install or update)`, `RECIPES` in crates/mango-envs/src/recipes.rs),
 * and setting up a server or launching a container has such lines too. Plain Node, tested in tests/envProgress.test.ts,
 * which holds this table to the scripts.
 */

/** What a section line starts with, per component. The first match wins. */
const SECTIONS: ReadonlyArray<readonly [string, EnvComponentId]> = [
  ['Base system', 'base'],
  ['Node.js', 'node'],
  ['Java', 'java'],
  ['GitHub CLI', 'gh'],
  ['GitLab CLI', 'glab'],
  ['Lore CLI', 'lore'],
  ['Lore server', 'lore-server'],
  ['Claude Code', 'claude'],
  ['Codex', 'codex'],
  ['OpenCode', 'opencode'],
  ['Chromium', 'chromium'],
  ['Desktop:', 'desktop'],
  ['GPU desktop', 'gpu-desktop'],
  ['Unity', 'unity'],
  ['Docker Engine', 'docker'],
  ['Tailscale', 'tailscale'],
]

/** The parts of setting Incus up on a server (`SETUP` in server.rs), in order. */
export type ServerStep = 'incus' | 'network' | 'access'
export const SERVER_STEPS: readonly ServerStep[] = ['incus', 'network', 'access']
const SERVER_SECTIONS: ReadonlyArray<readonly [RegExp, ServerStep]> = [
  [/^(Adding the Incus package repository|Installing Incus|Updating Incus|Incus .+ was installed outside apt|Starting the Incus daemon)/, 'incus'],
  [/^(Initialising Incus|Incus is already initialised)/, 'network'],
  [/^Letting .+ use Incus/, 'access'],
]

// eslint-disable-next-line no-control-regex
const ANSI = /\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-_]/g
export const stripAnsi = (s: string) => s.replace(ANSI, '')

/** The text of a section line (`==> …`), or null for any other line. */
export function sectionOf(line: string): string | null {
  const m = /^\s*==> (.+)$/.exec(line)
  return m ? m[1]!.trim() : null
}

export const componentOfSection = (section: string): EnvComponentId | null =>
  SECTIONS.find(([start]) => section.startsWith(start))?.[1] ?? null

export const serverStepOfSection = (section: string): ServerStep | null =>
  SERVER_SECTIONS.find(([re]) => re.test(section))?.[1] ?? null

/** What a job has said so far. `steps` are the parts it goes through, in order; `at` the one under way (-1: none yet). */
export interface Progress<T extends string = string> {
  steps: readonly T[]
  at: number
  /** The last line worth showing. */
  line: string
  /** An unfinished line, waiting for its end. */
  rest: string
}

export const newProgress = <T extends string>(steps: readonly T[]): Progress<T> => ({ steps, at: -1, line: '', rest: '' })

/** Read a chunk of output. A section of a part that is already behind (a terminal repainting itself) changes nothing. */
export function readProgress<T extends string>(p: Progress<T>, chunk: string, stepOf: (section: string) => T | null) {
  // The unfinished last line keeps its colour codes: one may be cut in two.
  const lines = (p.rest + chunk).split(/\r\n|\n/)
  p.rest = lines.pop()!.slice(-2000)
  for (const raw of lines) {
    // A progress bar rewrites its line: what it says last counts.
    const line = stripAnsi(raw).split('\r').filter(s => s.trim()).pop()?.trim() ?? ''
    if (!line) continue
    const section = sectionOf(line)
    if (section !== null) {
      const step = stepOf(section)
      const i = step === null ? -1 : p.steps.indexOf(step)
      if (i > p.at) {
        p.at = i
        p.line = ''
      }
      continue
    }
    p.line = line.slice(0, 200)
  }
}

export type StepState = 'done' | 'now' | 'failed' | 'waiting'
/** How one part stands: `running` while the job runs, `ok` once it ended well. */
export function stepState<T extends string>(p: Progress<T>, step: T, running: boolean, ok: boolean): StepState {
  const i = p.steps.indexOf(step)
  if (ok) return 'done'
  if (i < p.at) return 'done'
  if (i > p.at) return 'waiting'
  return running ? 'now' : 'failed'
}

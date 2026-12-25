import AsyncStorage from '@react-native-async-storage/async-storage'
import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { isProvider } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { leadOf, newOrchestration, normalizeOrchestration, type PersonaDefaults } from '~/utils/orchestration'

/**
 * A run being set up on this phone, one per project: the desktop's own draft record, kept here until it starts.
 * Nothing of it reaches the environment before Start.
 */
export interface RunDraft {
  run: Orchestration
  /** "Pull request per phase": bound to the goal only when the run starts (`prepareTeam`). */
  pulls: boolean
}

/** A changed copy of a run, or null when `change` could do nothing (it said false or null). */
export function edited(run: Orchestration, change: (copy: Orchestration) => unknown): Orchestration | null {
  const copy = JSON.parse(JSON.stringify(run)) as Orchestration
  const done = change(copy)
  return done === false || done === null ? null : copy
}

/** A new draft as the desktop makes one, driven in the environment: nobody is there to approve, so it is Full auto. */
export function newDraft(path: string, defaults: PersonaDefaults, now = Date.now()): RunDraft {
  const run = newOrchestration(path, { ...defaults, mode: 'auto' }, now)
  run.settings.unattended = true
  run.settings.where = 'environment'
  return { run, pulls: false }
}

/** A draft from whatever was saved; null for anything this build cannot go on with. */
export function readDraft(path: string, saved: unknown): RunDraft | null {
  const v = saved as RunDraft | null
  const run = v && typeof v === 'object' ? normalizeOrchestration(v.run) : null
  if (!run || run.projectPath !== path || run.status !== 'draft' || run.format !== 2 || !leadOf(run) || run.personas.some(p => isProvider(p.agent))) return null
  run.settings.where = 'environment'
  run.settings.mode = 'auto'
  return { run, pulls: v!.pulls === true }
}

/** Nobody has written in it: it may start over on other defaults. */
export const untouched = ({ run, pulls }: RunDraft) => !pulls && run.updatedAt === run.createdAt

const sameDefaults = (a: PersonaDefaults | undefined, b: PersonaDefaults) =>
  !!a && a.agent === b.agent && a.model === b.model && (a.effort ?? null) === (b.effort ?? null)

interface RunDrafts {
  /** What was saved has been read (or could not be): only then is a missing draft a new one. */
  ready: boolean
  drafts: Record<string, RunDraft>
  /** The project's draft: the one there is, else a new one. One nobody wrote in follows the project's defaults. */
  ensure: (path: string, defaults: PersonaDefaults) => void
  edit: (path: string, change: (run: Orchestration) => unknown) => void
  put: (path: string, run: Orchestration) => void
  setPulls: (path: string, on: boolean) => void
  drop: (path: string) => void
}

export const useRunDrafts = create<RunDrafts>()(persist((set, get) => ({
  ready: false,
  drafts: {},
  ensure(path, defaults) {
    const have = get().drafts[path]
    if (have && !(untouched(have) && !sameDefaults(have.run.defaults, defaults))) return
    set(s => ({ drafts: { ...s.drafts, [path]: newDraft(path, defaults) } }))
  },
  edit(path, change) {
    const have = get().drafts[path]
    const run = have && edited(have.run, change)
    if (run) get().put(path, run)
  },
  put(path, run) {
    set(s => (s.drafts[path] ? { drafts: { ...s.drafts, [path]: { ...s.drafts[path], run } } } : s))
  },
  setPulls(path, pulls) {
    set(s => (s.drafts[path] ? { drafts: { ...s.drafts, [path]: { ...s.drafts[path], pulls } } } : s))
  },
  drop(path) {
    set((s) => {
      const { [path]: _, ...drafts } = s.drafts
      return { drafts }
    })
  },
}), {
  name: 'run-drafts.v1',
  storage: createJSONStorage(() => AsyncStorage),
  partialize: s => ({ drafts: s.drafts }),
  merge: (saved, now) => {
    const drafts: Record<string, RunDraft> = {}
    const all = (saved as { drafts?: unknown } | undefined)?.drafts
    for (const [path, value] of Object.entries(all && typeof all === 'object' ? all : {})) {
      const draft = readDraft(path, value)
      if (draft) drafts[path] = draft
    }
    return { ...now, drafts: { ...drafts, ...now.drafts } }
  },
  // Also when what was saved is unreadable: the setup then starts from nothing.
  onRehydrateStorage: () => () => useRunDrafts.setState({ ready: true }),
}))

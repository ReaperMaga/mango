/**
 * Watching a turn nobody sits in front of (a persona's in the Orchestrator's old runs, a slice's in the new ones): background
 * work left running after the reply, and an agent that gives no sign of life. Plain timers, no state outside the turn.
 */

/**
 * A job's turn that answered while background work it started still runs (a command it put in the background, a
 * sub-agent) stays open for it: a build or a test run ends, and the agent takes it up by itself. Nobody is there to
 * stop what never ends, so, counted from the answer:
 * - Work that all looks endless (a dev or preview server, a watcher: `utils/backgroundWork.ts`) is stopped after
 *   `JOB_BACKGROUND_GRACE_MS`. It proves nothing, so the reply stands as it is.
 * - Anything else gets one reminder after `JOB_BACKGROUND_REMIND_MS` (the agent knows which is which: stop what it does
 *   not need, wait for what its report needs, then report again), and whatever still runs `JOB_BACKGROUND_LIMIT_MS`
 *   after its first answer is stopped, the reply marked unverified for the lead (`TurnResult.stoppedWork`).
 * Stopping is `AgentRun.wrapUp`. The desktop (`threads.runJob`) and the coordinator both hold to it through `watchBackground`.
 */
export const JOB_BACKGROUND_GRACE_MS = 5000
export const JOB_BACKGROUND_REMIND_MS = 5 * 60_000
export const JOB_BACKGROUND_LIMIT_MS = 30 * 60_000

const minutes = (ms: number) => {
  const n = Math.max(1, Math.round(ms / 60_000))
  return `${n} minute${n === 1 ? '' : 's'}`
}
const listed = (titles: string[]) => titles.length ? titles.map(t => `\`${t.replace(/`/g, "'").slice(0, 120)}\``).join(', ') : 'background work'

/** The one reminder the agent gets, as a message in its turn. `leftMs`: until whatever still runs is stopped. */
export function backgroundReminder(titles: string[], leftMs: number): string {
  return [
    `Mango: nobody is watching this job, and background work you started is still running: ${listed(titles)}.`,
    'Stop what you no longer need (dev servers, watchers, previews). If your report depends on something still running, wait for it to finish.',
    `Then give your complete final report again. Anything still running in ${minutes(leftMs)} will be stopped.`,
  ].join(' ')
}

/** What the persona's chat says when its background work was stopped: `endless` right after the reply, else at the limit. */
export function backgroundStoppedNotice(titles: string[], why: 'endless' | 'limit', limitMs = JOB_BACKGROUND_LIMIT_MS): string {
  return why === 'endless'
    ? `Stopped what was left running in the background after the reply (${listed(titles)}): a server or watcher never ends by itself, and the run goes on.`
    : `Background work was still running ${minutes(limitMs)} after the reply (${listed(titles)}), so it was stopped and the run went on with the reply. What it was to show is unverified.`
}

/** The line added to a report whose background work was stopped at the limit, so the lead (and whoever reads it) knows. */
export function backgroundStoppedNote(titles: string[], limitMs = JOB_BACKGROUND_LIMIT_MS): string {
  return `Mango: background work was still running ${minutes(limitMs)} after this reply and was stopped (${listed(titles)}). Whatever it was to build, test or show is unverified.`
}

export interface BackgroundWatch {
  /** The agent answered, and background work keeps the turn open (`answered`). */
  answered(): void
  /** The agent works again (`resume`, or a message went into its turn). */
  resumed(): void
  /** The turn ended: no timer is left. */
  end(): void
}

export interface BackgroundWatchHooks {
  /** Whether everything still running looks endless (`allEndless`). */
  endless(): boolean
  /** Send the reminder into the turn; whether it went in. */
  remind(leftMs: number): boolean | Promise<boolean>
  /** Stop what runs and end the turn (`AgentRun.wrapUp`), saying why. */
  wrapUp(why: 'endless' | 'limit'): void
}

/** The bounded wait above, for one job's turn. Plain timers, no state outside the turn. */
export function watchBackground(hooks: BackgroundWatchHooks, times: { graceMs?: number; remindMs?: number; limitMs?: number } = {}): BackgroundWatch {
  const graceMs = times.graceMs ?? JOB_BACKGROUND_GRACE_MS
  const remindMs = times.remindMs ?? JOB_BACKGROUND_REMIND_MS
  const limitMs = times.limitMs ?? JOB_BACKGROUND_LIMIT_MS
  let idle = false
  let reminded = false
  let overdue = false
  let over = false
  let firstAt = 0
  let graceTimer: ReturnType<typeof setTimeout> | undefined
  let remindTimer: ReturnType<typeof setTimeout> | undefined
  let limitTimer: ReturnType<typeof setTimeout> | undefined
  const clear = () => {
    clearTimeout(graceTimer)
    clearTimeout(remindTimer)
    clearTimeout(limitTimer)
  }
  const wrapUp = (why: 'endless' | 'limit') => {
    if (over) return
    over = true
    clear()
    hooks.wrapUp(why)
  }
  const endless = () => { try { return hooks.endless() } catch { return false } }
  return {
    answered() {
      if (over) return
      idle = true
      if (overdue) return wrapUp(endless() ? 'endless' : 'limit')
      if (!firstAt) {
        firstAt = Date.now()
        limitTimer = setTimeout(() => { if (idle) wrapUp(endless() ? 'endless' : 'limit'); else overdue = true }, limitMs)
      }
      // A server or watcher alone: a moment for the task list to settle (its task can show just after the answer), then stop it.
      clearTimeout(graceTimer)
      graceTimer = setTimeout(() => { if (idle && endless()) wrapUp('endless') }, graceMs)
      clearTimeout(remindTimer)
      if (reminded) return
      remindTimer = setTimeout(async () => {
        if (!idle || reminded || over) return
        if (endless()) return wrapUp('endless')
        reminded = true
        // Working again from the moment it is asked; its next answer may come before the ask resolves.
        idle = false
        let took = false
        try { took = await hooks.remind(Math.max(0, firstAt + limitMs - Date.now())) } catch { /* the limit still holds */ }
        if (!took && !over) idle = true
      }, remindMs)
    },
    resumed() {
      idle = false
      clearTimeout(graceTimer)
      clearTimeout(remindTimer)
    },
    end() {
      over = true
      clear()
    },
  }
}

/** A turn of an unattended run with no sign of life for this long is stopped; longer while a command or background work runs. */
export const SILENT_MS = 20 * 60_000
export const SILENT_BUSY_MS = 60 * 60_000
export const SILENT_ERROR = 'The agent gave no sign of life and was stopped'

/**
 * Stops a turn that hangs, so the run can repair it. `state`: when the agent last did anything, whether it runs a command
 * or waits for background work (`busy`), or waits for the person (`paused`: not counted). Time is counted in checks,
 * so a computer that slept does not make every turn look dead when it wakes.
 */
export function watchSilence(hooks: { state(): { at: number; busy?: boolean; paused?: boolean }; stop(): void },
  times: { everyMs?: number; silentMs?: number; busyMs?: number } = {}): { end(): void } {
  const everyMs = times.everyMs ?? 30_000
  let last = -1
  let quiet = 0
  const timer = setInterval(() => {
    const s = hooks.state()
    if (s.at !== last || s.paused) {
      last = s.at
      quiet = 0
      return
    }
    quiet += everyMs
    if (quiet < (s.busy ? times.busyMs ?? SILENT_BUSY_MS : times.silentMs ?? SILENT_MS)) return
    clearInterval(timer)
    hooks.stop()
  }, everyMs)
  ;(timer as { unref?: () => void }).unref?.()
  return { end: () => clearInterval(timer) }
}

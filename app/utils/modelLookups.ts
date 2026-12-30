/**
 * When a CLI is started to say which models it has (stores/models.ts). Each lookup is a process of its own, and the
 * composer asks each time it appears, so:
 * - an agent has one lookup at a time in a place (this computer or an environment);
 * - of the projects somebody switches through meanwhile only the last one is asked about, once the running lookup ended;
 * - one that failed is left alone for a while.
 *
 * Plain TypeScript (tests run in Node).
 */

/** How long a CLI that did not answer (missing, signed out, no connection) is not asked again by itself. */
export const PAUSE_MS = 60_000

/** Whether the CLI answered. Rejecting counts as no. */
type Look = () => Promise<boolean>
interface Waiting { cwd: string; look: Look; job: Promise<void>; settle: () => void }
interface Lane { cwd: string; job: Promise<void>; next?: Waiting }

export class Lookups {
  private lanes = new Map<string, Lane>()
  private failed = new Map<string, number>()
  private now: () => number

  constructor(now: () => number = Date.now) {
    this.now = now
  }

  /** `lane`: the agent and its place. Settles when the project was looked up, or gave way to a later one. */
  ask(lane: string, cwd: string, look: Look): Promise<void> {
    if (this.now() - (this.failed.get(`${lane}\n${cwd}`) ?? -PAUSE_MS) < PAUSE_MS) return Promise.resolve()
    const running = this.lanes.get(lane)
    if (!running) return this.start(lane, cwd, look)
    if (running.cwd === cwd) return running.job
    if (running.next?.cwd === cwd) return running.next.job
    running.next?.settle()
    let settle!: () => void
    const job = new Promise<void>((r) => { settle = r })
    running.next = { cwd, look, job, settle }
    return job
  }

  /** Whatever failed may be asked again at once: a CLI was installed or updated, or signed in. */
  forgive() {
    this.failed.clear()
  }

  private start(lane: string, cwd: string, look: Look): Promise<void> {
    const key = `${lane}\n${cwd}`
    const job = look().catch(() => false).then((answered) => {
      if (answered) this.failed.delete(key)
      else this.failed.set(key, this.now())
      const next = this.lanes.get(lane)?.next
      this.lanes.delete(lane)
      if (next) void this.start(lane, next.cwd, next.look).then(next.settle)
    })
    this.lanes.set(lane, { cwd, job })
    return job
  }
}

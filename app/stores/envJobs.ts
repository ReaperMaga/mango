import { defineStore } from 'pinia'
import type { EnvLoginTool } from '~/types/ipc'
import { call, on } from '~/composables/useBackend'
import { t } from '~/i18n'
import { useWorkspace } from '~/stores/workspace'
import { newProgress, readProgress, stripAnsi, type Progress, type StepState, stepState } from '~/utils/envProgress'
import { newSignIn, readSignIn, type SignInState } from '~/utils/envSignIn'

/**
 * What runs in the user's environments right now: installs, setups, sign-ins, shells. Each is a program in a PTY that
 * belongs to this store, not to the page showing it: it goes on when the page or Settings is left, and a page that comes
 * back shows it from its beginning (`source`). It ends when it is done, on `stop`, or with the window (which asks first, `mayQuit`).
 *
 * A place is an environment (`instanceKey`) or a server (its id). It has one job per slot at a time: `setup` (creating,
 * installing, a server's Incus), `signin`, `shell`, `lore` (a Lore server's own jobs).
 */
export type JobSlot = 'setup' | 'signin' | 'shell' | 'lore'

export interface EnvJobSpec {
  place: string
  slot: JobSlot
  /** The place's name, for the question before quitting. */
  name: string
  /** Its name for screen readers and the terminal. */
  label: string
  start: (cols: number, rows: number) => Promise<string>
  /** Creating the environment, a machine's first setup, or installing into what is there. */
  kind?: 'create' | 'machine' | 'server' | 'install' | 'update'
  /** The parts it goes through, in order (components, or the parts of a server's setup), and which one a section line begins. */
  steps?: readonly string[]
  stepOf?: (section: string) => string | null
  /** A sign-in: which tool's, and the GitLab server. */
  tool?: EnvLoginTool
  host?: string | null
  /** Asked for in the terminal instead of on a page. */
  typed?: boolean
  /** One line of help under its terminal. */
  hint?: string
  /** Each time a step begins. */
  onStep?: (step: string) => void
  /** Trying again, when that is more than the same thing once more. */
  again?: () => unknown
  /** Afterwards, whether or not anyone is looking; `null` when it was stopped or could not start. */
  after?: (code: number | null) => void | Promise<void>
}

export interface EnvJob extends Omit<EnvJobSpec, 'start' | 'after' | 'again' | 'onStep' | 'stepOf' | 'steps'> {
  id: number
  phase: 'running' | 'done' | 'failed'
  code: number | null
  /** Why it could not start. */
  error: string | null
  steps: readonly string[]
  /** The step under way (-1: before the first), and the last line it printed. */
  at: number
  line: string
  /** It waits for the user: a password, or an answer. */
  asks: 'password' | 'answer' | null
  signIn: SignInState | null
  /** What runs after it has ended (the state is read again): until then the rows keep what the job says. */
  settling: boolean
}

/** A job's terminal, for a view that shows it (`LoginTerminal`'s `attach`). */
export interface PtySource {
  output: () => string
  /** The exit code once it ended; undefined while it runs. */
  ended: () => number | null | undefined
  listen: (data: (chunk: string) => void, end: (code: number | null) => void) => () => void
  write: (data: string) => void
  resize: (cols: number, rows: number) => void
}

/** What a job keeps outside the store's reactive state: its output can be megabytes. */
interface Live {
  spec: EnvJobSpec
  pty: string | null
  output: string
  progress: Progress
  listeners: Set<{ data: (chunk: string) => void; end: (code: number | null) => void }>
  size: { cols: number; rows: number }
}
const live = new Map<number, Live>()
const byPty = new Map<string, number>()
/** Output of PTYs no job knows yet: a start is on its way, and its first lines may come before its id. */
let parked: Array<{ id: string; data?: string; code?: number | null }> = []
let starting = 0
let seq = 0
let subscribed: Promise<unknown> | null = null
const OUTPUT_MAX = 400_000

export const useEnvJobs = defineStore('envJobs', {
  state: () => ({
    jobs: [] as EnvJob[],
    /** Sign-ins being done one after the other, per place. */
    chains: {} as Record<string, { tools: EnvLoginTool[]; at: number }>,
    /** The user chose to quit over running jobs: not asked twice. */
    quitting: false,
  }),

  getters: {
    job: s => (place: string, slot: JobSlot) => s.jobs.find(j => j.place === place && j.slot === slot) ?? null,
    running: s => (place: string, slot: JobSlot) => s.jobs.find(j => j.place === place && j.slot === slot && j.phase === 'running') ?? null,
    /** The jobs that changing an environment would break: everything but shells and sign-ins. */
    working: s => s.jobs.filter(j => j.phase === 'running' && (j.slot === 'setup' || j.slot === 'lore')),
  },

  actions: {
    /** Start a job; the one before it in its slot goes. Null while one still runs there. */
    async run(spec: EnvJobSpec): Promise<EnvJob | null> {
      const before = this.job(spec.place, spec.slot)
      if (before?.phase === 'running') return null
      if (before) this.dismiss(before.id)
      subscribed ??= Promise.all([
        on('pty://data', e => this._data(e.id, e.data)),
        on('pty://exit', e => this._exit(e.id, e.code)),
      ])
      const id = ++seq
      const { start: _start, after: _after, again: _again, onStep: _onStep, stepOf: _stepOf, steps, ...shown } = spec
      const l: Live = { spec, pty: null, output: '', progress: newProgress(steps ?? []), listeners: new Set(), size: { cols: 100, rows: 24 } }
      live.set(id, l)
      this.jobs.push({
        ...shown, id, steps: steps ?? [], phase: 'running', code: null, error: null, at: -1, line: '', asks: null,
        signIn: spec.slot === 'signin' ? newSignIn() : null, settling: false,
      })
      starting++
      try {
        await subscribed
        const asked = l.size
        const pty = await spec.start(asked.cols, asked.rows)
        if (!live.has(id)) {
          // Stopped before it had begun.
          call('pty_kill', { id: pty }).catch(() => {})
          return null
        }
        l.pty = pty
        byPty.set(pty, id)
        // The page measured its terminal while the program was starting.
        if (l.size !== asked) call('pty_resize', { id: pty, ...l.size }).catch(() => {})
        const mine = parked.filter(p => p.id === pty)
        parked = parked.filter(p => p.id !== pty)
        for (const p of mine) {
          if (p.data !== undefined) this._data(pty, p.data)
          else this._exit(pty, p.code ?? null)
        }
      } catch (e) {
        const job = this.jobs.find(j => j.id === id)
        if (job) {
          job.error = e instanceof Error ? e.message : String(e)
          l.output += `\x1b[31m${job.error}\x1b[0m\r\n`
          void this._ended(job, null)
        }
      } finally {
        if (--starting === 0) parked = []
      }
      return this.jobs.find(j => j.id === id) ?? null
    },

    _data(pty: string, data: string) {
      const id = byPty.get(pty)
      if (id === undefined) {
        if (starting) parked.push({ id: pty, data })
        return
      }
      const l = live.get(id)
      const job = this.jobs.find(j => j.id === id)
      if (!l || !job) return
      l.output = (l.output + data).slice(-OUTPUT_MAX)
      for (const x of l.listeners) x.data(data)
      if (job.signIn) for (const reply of readSignIn(job.signIn, data)) this.write(id, reply)
      if (job.slot === 'shell' || job.slot === 'signin') return
      const stepOf = l.spec.stepOf ?? (() => null)
      const at = l.progress.at
      readProgress(l.progress, data, stepOf)
      if (l.progress.at > at) l.spec.onStep?.(l.progress.steps[l.progress.at]!)
      job.at = l.progress.at
      job.line = l.progress.line
      const last = stripAnsi(l.progress.rest).trimEnd()
      job.asks = /(password|passphrase)[^\n]*:$/i.test(last) ? 'password' : /(\?|\[y\/n\]|\(y\/n\)|\(yes\/no[^)]*\)\??)$/i.test(last) ? 'answer' : null
    },

    _exit(pty: string, code: number | null) {
      const id = byPty.get(pty)
      if (id === undefined) {
        if (starting) parked.push({ id: pty, code })
        return
      }
      byPty.delete(pty)
      const job = this.jobs.find(j => j.id === id)
      if (job && job.phase === 'running') void this._ended(job, code)
    },

    async _ended(job: EnvJob, code: number | null) {
      const l = live.get(job.id)
      const { place, slot } = job
      job.code = code
      job.asks = null
      job.phase = code === 0 || slot === 'shell' ? 'done' : 'failed'
      if (!l) return
      for (const x of l.listeners) x.end(code)
      l.listeners.clear()
      job.settling = true
      try {
        await l.spec.after?.(code)
      } finally {
        job.settling = false
      }
      if (slot !== 'signin') return
      if (code === 0) this.dismiss(job.id)
      const chain = this.chains[place]
      if (chain && code !== 0) delete this.chains[place]
    },

    /** Type into a job, as the user or for them. */
    write(id: number, data: string) {
      const pty = live.get(id)?.pty
      if (pty) call('pty_write', { id: pty, data }).catch(() => {})
    },

    /** End a job for good: its program is killed, and what it was about is read again (`after`). */
    async stop(id: number) {
      const l = live.get(id)
      const job = this.jobs.find(j => j.id === id)
      if (!l || !job) return
      const wasRunning = job.phase === 'running'
      delete this.chains[job.place]
      this.dismiss(id)
      if (wasRunning) await l.spec.after?.(null)
    },

    /** Forget a job (killing it when it still runs). */
    dismiss(id: number) {
      const l = live.get(id)
      const job = this.jobs.find(j => j.id === id)
      if (l?.pty) {
        byPty.delete(l.pty)
        if (job?.phase === 'running') call('pty_kill', { id: l.pty }).catch(() => {})
      }
      live.delete(id)
      this.jobs = this.jobs.filter(j => j.id !== id)
    },

    /** The same job again, after it failed. */
    retry(id: number) {
      const spec = live.get(id)?.spec
      return spec?.again ? spec.again() : spec && this.run(spec)
    },

    /** An environment (or with a server's id, everything on it) is gone or has another name: nothing of it goes on. */
    drop(place: string) {
      for (const j of this.jobs.filter(j => j.place === place || j.place.startsWith(`${place}/`))) this.dismiss(j.id)
      delete this.chains[place]
    },

    source(id: number): PtySource {
      const l = () => live.get(id)
      return {
        output: () => l()?.output ?? '',
        ended: () => {
          const job = this.jobs.find(j => j.id === id)
          return !job || job.phase !== 'running' ? job?.code ?? null : undefined
        },
        listen: (data, end) => {
          const x = { data, end }
          l()?.listeners.add(x)
          return () => { l()?.listeners.delete(x) }
        },
        write: data => this.write(id, data),
        resize: (cols, rows) => {
          const live = l()
          if (!live || (live.size.cols === cols && live.size.rows === rows)) return
          live.size = { cols, rows }
          if (live.pty) call('pty_resize', { id: live.pty, cols, rows }).catch(() => {})
        },
      }
    },

    /** How one of its steps stands; null when it has no such step. */
    step(job: EnvJob | null, step: string): StepState | null {
      if (!job || !job.steps.includes(step)) return null
      return stepState({ steps: job.steps, at: job.at, line: '', rest: '' }, step, job.phase === 'running', job.phase === 'done')
    },

    /** Quitting ends what runs here: ask first (once). Resolves with whether the window may go. */
    mayQuit(): Promise<boolean> {
      if (this.quitting || !this.working.length) return Promise.resolve(true)
      const ws = useWorkspace()
      const names = [...new Set(this.working.map(j => j.name))]
      return new Promise((resolve) => {
        ws.confirm = {
          title: t('envs.quit.title'),
          body: t('envs.quit.body', { name: names.join(', ') }, names.length),
          label: t('envs.quit.action'),
          danger: true,
          run: () => {
            this.quitting = true
            resolve(true)
          },
        }
        const asked = ws.confirm
        const stop = watch(() => ws.confirm === asked, (up) => {
          if (up) return
          stop()
          // Behind the answer: accepting takes the question away too.
          setTimeout(() => resolve(false))
        })
      })
    },
  },
})

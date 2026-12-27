import { emit } from '@/api/events'
import { useSession } from '@/stores/session'
import { call, on } from '~/composables/useBackend'
import { installTools, readTools, setupMachine, setupServer, signIn } from '~/composables/envActions'
import { type EnvJob, useEnvJobs } from '~/stores/envJobs'
import { useEnvironments } from '~/stores/environments'
import { componentOfSection, serverStepOfSection } from '~/utils/envProgress'
import type { EnvComponentId } from '~/types/ipc'

/**
 * Terminals outlive a reload. The server keeps each one for the sign-in that opened it, with what it said while nobody
 * listened; this tab keeps which ones it showed and what they had said (`sessionStorage`, taken out again at once). So an
 * install someone reloads in the middle of is still there, instead of going on unseen beside an offer to start it again.
 */
const KEY = 'mango.terminals'
const OUTPUT = 100_000
interface Kept { pty: string; job: Pick<EnvJob, 'place' | 'slot' | 'name' | 'label' | 'kind' | 'steps' | 'tool' | 'host' | 'typed' | 'hint'>; output: string }

export default defineNuxtPlugin(() => {
  const session = useSession()
  const jobs = useEnvJobs()
  const envs = useEnvironments()

  /* ---------- kept when the page goes ---------- */

  const ptys = new Map<number, string>()
  jobs.$onAction(({ name, args, after }) => {
    if (name !== 'run') return
    const spec = args[0]
    const { start } = spec
    let pty = ''
    spec.start = async (cols, rows) => (pty = await start(cols, rows))
    after((job) => {
      spec.start = start
      if (job && pty) ptys.set((job as EnvJob).id, pty)
    })
  })
  addEventListener('pagehide', () => {
    const kept = session.me
      ? jobs.jobs.filter(j => j.phase === 'running' && ptys.has(j.id)).map(({ id, place, slot, name, label, kind, steps, tool, host, typed, hint }): Kept =>
          ({ pty: ptys.get(id)!, job: { place, slot, name, label, kind, steps, tool, host, typed, hint }, output: jobs.source(id).output().slice(-OUTPUT) }))
      : []
    try {
      if (kept.length) sessionStorage.setItem(KEY, JSON.stringify(kept))
      else sessionStorage.removeItem(KEY)
    } catch { /* full or refused: the terminals go on without this tab */ }
  })

  /* ---------- taken up again ---------- */

  let kept: Kept[] = []
  try { kept = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') } catch { /* nothing to take up */ }
  sessionStorage.removeItem(KEY)
  if (!Array.isArray(kept) || !kept.length) return
  const stop = watch(() => session.admin, (admin) => {
    if (!admin) return
    void nextTick(() => stop())
    kept.forEach(takeUp)
  }, { immediate: true })

  function takeUp({ pty, job, output }: Kept) {
    const [hostId = '', instance = ''] = job.place.split('/')
    const at = { hostId, instance }
    const left = () => (jobs.job(job.place, 'setup')?.steps ?? []).slice(Math.max(0, jobs.job(job.place, 'setup')?.at ?? 0)) as EnvComponentId[]
    void jobs.run({
      ...job,
      stepOf: job.kind === 'server' ? serverStepOfSection : componentOfSection,
      start: async () => {
        // Heard before anything the server kept: those wait for this answer (`envJobs`).
        let ended = false
        const off = await on('pty://exit', (e) => { if (e.id === pty) ended = true })
        try { await call('pty_write', { id: pty, data: '' }) }
        catch {
          // Ended meanwhile: its end is among what was kept. Otherwise the server knows nothing of it any more.
          await new Promise(r => setTimeout(r, 500))
          if (!ended) emit('pty://exit', { id: pty, code: null })
        }
        off()
        return pty
      },
      again: () => job.slot === 'signin' && job.tool ? signIn(at, job.tool, job.host)
        : job.kind === 'machine' ? setupMachine(hostId, ['base', ...left()])
          : job.kind === 'server' ? setupServer(hostId)
            : installTools(at, left()),
      after: async () => {
        await envs.refreshHost(hostId)
        if (instance) await readTools(at)
      },
    })
    if (output) emit('pty://data', { id: pty, data: output })
  }
})

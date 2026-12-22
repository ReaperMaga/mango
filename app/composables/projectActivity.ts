import { useOrchestrator } from '~/stores/orchestrator'
import { useThreads } from '~/stores/threads'
import { t } from '~/i18n'
import { runState, runTone } from '~/utils/orchestratorView'
import { sidebarActivity } from '~/utils/sidebar'

/** What goes on in some projects, counted: their chats, and each Orchestrator run as one thing. */
export function projectActivity(paths: readonly string[]) {
  const threads = useThreads()
  const orch = useOrchestrator()
  const sum = { waiting: 0, failed: 0, running: 0 }
  for (const path of paths) {
    const chats = sidebarActivity(threads.forProject(path))
    sum.waiting += chats.waiting
    sum.failed += chats.failed
    sum.running += chats.running
    const run = orch.current(path)
    if (!run || run.status === 'draft') continue
    const tone = runTone(runState(run, orch.statsOf(run.id), !!orch.pausing[run.id]))
    if (tone === 'waiting' || run.decisions?.some(d => d.status === 'pending')) sum.waiting++
    else if (run.status === 'running') sum.running++
    else if (tone === 'error') sum.failed++
  }
  return sum
}

/** The most urgent of it, in words, with the class of its colour. Null while nothing goes on. */
export function activityWord({ waiting, failed, running }: ReturnType<typeof projectActivity>) {
  if (waiting) return { text: t('shell.sidebar.waitingCount', waiting), tone: 'is-wait' }
  if (failed) return { text: t('shell.sidebar.failedCount', { n: failed }), tone: 'is-fail' }
  if (running) return { text: t('shell.sidebar.runningCount', { n: running }), tone: 'is-run' }
  return null
}

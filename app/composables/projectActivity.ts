import { useThreads } from '~/stores/threads'
import { projectRunAt, runLine } from '~/composables/projectRun'
import { t } from '~/i18n'
import { sidebarActivity } from '~/utils/sidebar'

/** What goes on in some projects, counted: their chats, and its Orchestrator run: what needs the person in it, else as one thing. */
export function projectActivity(paths: readonly string[]) {
  const threads = useThreads()
  const sum = { waiting: 0, failed: 0, running: 0 }
  for (const path of paths) {
    const chats = sidebarActivity(threads.forProject(path))
    sum.waiting += chats.waiting
    sum.failed += chats.failed
    sum.running += chats.running
    const at = projectRunAt(path)
    const run = at && runLine(at)
    if (!run || run.draft) continue
    if (run.needs) sum.waiting += run.needs
    else if (run.going) sum.running++
    else if (run.tone === 'is-fail') sum.failed++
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

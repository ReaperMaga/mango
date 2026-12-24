import type { BackgroundTask } from '~/types/chat'
import { t } from '@/i18n'
import type { StatusTone } from '@/ui'
import { formatDuration } from './time'

/** The words for a run's background tasks (the desktop's `ChatTasks.vue`), in the language shown when they are asked for. */

/** "2 in background", or that all of it is over. */
export function tasksLabel(tasks: readonly BackgroundTask[]): string {
  const running = tasks.filter(x => x.status === 'running').length
  return running ? t('chat.tasks.inBackground', { n: running }) : t('chat.tasks.backgroundDone')
}

/** Where a task stands: a dot and a word. */
export function taskState(task: BackgroundTask): { word: string; tone: StatusTone } {
  switch (task.status) {
    case 'running': return { word: t('m.usage.running'), tone: 'busy' }
    case 'done': return { word: t('chat.tasks.done'), tone: 'good' }
    case 'error': return { word: t('chat.tasks.error'), tone: 'bad' }
    default: return { word: t('chat.tasks.stopped'), tone: 'idle' }
  }
}

/** How long a task has run (or ran). */
export const taskElapsed = (task: BackgroundTask, now: number): string =>
  formatDuration(Math.max(0, (task.endedAt ?? now) - task.startedAt))

/** What a task is doing, or what it said as it ended: the agent's own words. */
export const taskDetail = (task: BackgroundTask): string | null =>
  (task.status === 'running' ? task.activity : task.summary) || null

/** The end of a terminal's output can carry colour codes: plain text reads better here. */
export const plainOutput = (text: string): string => text.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '')

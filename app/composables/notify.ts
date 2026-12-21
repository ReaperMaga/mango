import { t } from '~/i18n'
import { call } from '~/composables/useBackend'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import type { Message, Thread, ThreadStatus } from '~/types/chat'
import { notificationFor, runNotificationFor, type NotifyKind, type RunNotifyKind } from '~/utils/notifications'

/** Which of the three things (if any) a status change is. A sub-agent's chat never counts: its parent speaks for it. */
function kindOf(chat: Thread, before: ThreadStatus, now: ThreadStatus, outcome: Message['outcome'] | undefined): NotifyKind | null {
  if (chat.parentId) return null
  if (now === 'waiting') return before === 'waiting' ? null : 'needsYou'
  // An Orchestrator persona's turns: its run says when it is done or stuck (`notifyRun`); only an approval is news.
  if (chat.team) return null
  // Only a run that was going can finish or fail; a user's stop is neither.
  if (!(before === 'running' || before === 'queued' || before === 'waiting')) return null
  if (now === 'error' && outcome === 'error') return 'failed'
  if (outcome === 'done') return 'done'
  return null
}

/**
 * Called by the threads store whenever a chat's status is set. Shows a desktop notification when it
 * is one of the moments Settings > Notifications asks for. A notification that cannot be shown must not
 * break the chat: the caller (threads._setStatus) catches anything this throws, and a refused one is dropped.
 */
export function notifyChange(chat: Thread, before: ThreadStatus, outcome: Message['outcome'] | undefined, runningTasks = 0) {
  const kind = kindOf(chat, before, chat.status, outcome)
  if (!kind) return
  const ws = useWorkspace()
  if (!ws.notify.enabled) return
  const threads = useThreads()
  // The next message in the queue starts at once: that is not a pause worth a ping.
  if (kind === 'done' && !runningTasks && (threads.queue[chat.id]?.length ?? 0) > 0) return
  const n = notificationFor(kind, chat, ws.notify, {
    backgroundReply: runningTasks ? t('chat.tasks.answered', { n: runningTasks }) : undefined,
    windowFocused: document.hasFocus() && document.visibilityState === 'visible',
    chatVisible: threads.panes.some(p => p.threadId === chat.id),
  }, {
    plain: { done: t('shell.notify.donePlain'), needsYou: t('shell.notify.needsYouPlain'), failed: t('shell.notify.failedPlain') },
    lead: { done: t('shell.notify.done'), needsYou: t('shell.notify.needsYou'), failed: t('shell.notify.failed') },
  })
  if (!n) return
  call('notify', { ...n, sound: ws.notify.sound }).catch(() => { /* the system declined it: the chat goes on */ })
}

/**
 * An Orchestrator run finished, paused by itself (`note`: why, in the person's language) or failed. The same
 * preferences as chats: finished is "done", paused is "needs you", failed is "failed".
 */
export function notifyRun(kind: RunNotifyKind, title: string, note?: string) {
  const ws = useWorkspace()
  const outcomes = { unverified: t('orchestrator.state.unverified'), incomplete: t('orchestrator.state.incomplete'), exceptions: t('orchestrator.state.exceptions') }
  const n = runNotificationFor(kind, title, ws.notify, document.hasFocus() && document.visibilityState === 'visible', {
    plain: { ...outcomes, done: t('orchestrator.engine.notify.donePlain'), paused: t('orchestrator.engine.notify.pausedPlain'), failed: t('orchestrator.engine.notify.failedPlain') },
    lead: { ...outcomes, done: t('orchestrator.engine.notify.done'), paused: t('orchestrator.engine.notify.paused'), failed: t('orchestrator.engine.notify.failed') },
  }, note)
  if (!n) return
  call('notify', { ...n, sound: ws.notify.sound }).catch(() => { /* the system declined it: the run goes on */ })
}

/** The Test button in Settings: shows a notification regardless of the toggles, and says why it failed. */
export async function sendTestNotification(sound: boolean) {
  await call('notify', { title: 'Mango', body: t('shell.notify.test'), sound })
}


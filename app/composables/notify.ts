import { t } from '~/i18n'
import { call } from '~/composables/useBackend'
import { formatLocale } from '~/i18n'
import { plain, sliceWords } from '~/slices/words'
import { askOf, questionsOf, type Question } from '~/slices/questions'
import { lineOf, type Need } from '~/slices/view'
import { useModels } from '~/stores/models'
import type { SliceRun } from '~/types/slices'
import { useWorkspace } from '~/stores/workspace'
import { useThreads } from '~/stores/threads'
import type { Message, Thread, ThreadStatus } from '~/types/chat'
import { notificationFor, runNotificationFor, type NotifyKind, type RunNotifyKind, type RunNotifyWords } from '~/utils/notifications'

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
export function notifyRun(kind: RunNotifyKind, title: string, note?: string, words = teamWords()) {
  const ws = useWorkspace()
  const n = runNotificationFor(kind, title, ws.notify, document.hasFocus() && document.visibilityState === 'visible', words, note)
  if (!n) return
  call('notify', { ...n, sound: ws.notify.sound }).catch(() => { /* the system declined it: the run goes on */ })
}

/** What a run with a team says of itself. */
function teamWords(): RunNotifyWords {
  const outcomes = { unverified: t('orchestrator.state.unverified'), incomplete: t('orchestrator.state.incomplete'), exceptions: t('orchestrator.state.exceptions') }
  return {
    plain: { ...outcomes, done: t('orchestrator.engine.notify.donePlain'), paused: t('orchestrator.engine.notify.pausedPlain'), failed: t('orchestrator.engine.notify.failedPlain') },
    lead: { ...outcomes, done: t('orchestrator.engine.notify.done'), paused: t('orchestrator.engine.notify.paused'), failed: t('orchestrator.engine.notify.failed') },
  }
}
/** A run of slices is done, done with something unproven, or needs the person. */
function sliceNotifyWords(): RunNotifyWords {
  const all = (done: string, open: string, needs: string) => ({ done, exceptions: open, paused: needs, failed: needs, unverified: needs, incomplete: needs })
  return { plain: all(t('slices.notify.done'), t('slices.notify.done'), t('slices.notify.needs')), lead: all(t('slices.q.done'), t('slices.q.doneOpen'), t('slices.needsYou')) }
}

/** A run of slices in the words its page uses. */
const wordsOf = (run: SliceRun) => sliceWords({
  t: (key, values = {}, count) => (count === undefined ? t(key, values) : t(key, values, count)),
  locale: formatLocale, model: c => useModels().label(c.agent, c.model, run.projectPath),
})

/** The run in a few words. */
export const sliceLine = (run: SliceRun): string => wordsOf(run).line(lineOf(run), Date.now())

const titleOf = (run: SliceRun): string => run.title || run.goal.trim().split('\n')[0]!.slice(0, 80)

/** A question as its page asks it: "Keep trying? “Save a card” still has 2 problems after 3 reviews." */
function asked(run: SliceRun, q: Question): string {
  const { title, said } = wordsOf(run).question(q, Date.now())
  return [/[.?!]$/.test(title) || !said.length ? title : `${title}.`, plain(said)].filter(Boolean).join(' ')
}

/** Something in a run needs the person while the rest of it goes on. */
export function notifyNeed(run: SliceRun, need: Need) {
  notifyRun('paused', titleOf(run), asked(run, askOf(run, need)), sliceNotifyWords())
}

/** A run of slices is done, waits for the person, or came to rest without them. Not for what they did themselves. */
export function notifySlices(run: SliceRun) {
  const title = titleOf(run)
  if (run.status === 'done') return notifyRun(run.checks.some(c => c.state !== 'passed' && c.state !== 'left-out') ? 'exceptions' : 'done', title, undefined, sliceNotifyWords())
  const [first] = questionsOf(run)
  notifyRun('paused', title, first ? asked(run, first) : sliceLine(run), sliceNotifyWords())
}

/** The Test button in Settings: shows a notification regardless of the toggles, and says why it failed. */
export async function sendTestNotification(sound: boolean) {
  await call('notify', { title: 'Mango', body: t('shell.notify.test'), sound })
}


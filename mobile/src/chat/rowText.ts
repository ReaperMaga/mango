import { displayStatus, hasUnreadResult, waitingFor, type Thread } from '~/types/chat'
import { baseName } from '~/utils/paths'
import { activeResponse } from '~/utils/replies'
import type { Translate } from '@/i18n'
import type { ElsewhereRun } from '@/state/threadModel'
import type { LiveState } from '@/state/threads'
import { noticeText, toolLabel } from './texts'

/** What goes on in a chat, in the ink of its state. */
export interface RowText { text: string; tone: 'waiting' | 'error' | 'running' | 'subtle' }

/** The run another computer has going counts while the chat here is only open: settled or archived here, it is that. */
export const runsElsewhere = (t: Thread, elsewhere: ElsewhereRun | null | undefined): ElsewhereRun | null =>
  (elsewhere && displayStatus(t) === 'working' ? elsewhere : null)

/** Nobody has looked at it yet: a result, or something it waits for. The chat's name is strong. */
export const isUnread = (t: Pick<Thread, 'status' | 'archived' | 'seen'>): boolean =>
  hasUnreadResult(t) || (!t.archived && !t.seen && t.status === 'waiting')

/** The tool the running turn is using now, said as its row in the chat says it: "Editing GitPanel.vue". */
function currentTool(t: Thread, tr: Translate): string | null {
  const last = activeResponse(t.messages)
  if (!last) return null
  for (let i = last.parts.length - 1; i >= 0; i--) {
    const p = last.parts[i]!
    if (p.type !== 'tool' || p.status !== 'running') continue
    const verb = p.label ? toolLabel(p.label) : tr(`chat.tool.doing.${p.tool}`)
    const raw = (p.target || '').split('\n')[0]!.trim()
    const target = p.tool === 'read' || p.tool === 'edit' || p.tool === 'write' ? baseName(raw) : raw
    return target ? `${verb} ${target}` : verb
  }
  return null
}

/** What went wrong, from the run's own notice: "Failed · Claude Code is not signed in". */
function failure(t: Thread, tr: Translate): string {
  const notice = t.messages.at(-1)?.parts.findLast(p => p.type === 'notice' && p.level === 'error')
  const why = notice?.type === 'notice' ? noticeText(notice.text).split('\n')[0]!.trim().replace(/\.$/, '') : ''
  return why ? `${tr('shell.status.error')} · ${why}` : tr('shell.status.error')
}

/**
 * A chat row's second line, in the words of the desktop's sidebar (`AppSidebarThread.vue`): only while the chat works,
 * needs the person, failed or runs on another computer. Null while nothing goes on: the row is one line then.
 */
export function rowText(t: Thread, tr: Translate, { elsewhere, live }: { elsewhere?: ElsewhereRun | null; live?: LiveState } = {}): RowText | null {
  const far = runsElsewhere(t, elsewhere)
  if (far) return far.status === 'waiting' ? { text: tr('m.home.waitsElsewhere'), tone: 'waiting' } : { text: tr('m.home.worksElsewhere'), tone: 'running' }
  switch (displayStatus(t)) {
    case 'waiting': return { text: tr(waitingFor(t) === 'answer' ? 'shell.chat.needsAnswer' : 'shell.chat.needsApproval'), tone: 'waiting' }
    case 'error': return { text: failure(t, tr), tone: 'error' }
    case 'working': {
      if (t.status === 'queued') return { text: tr('shell.chat.starting'), tone: 'subtle' }
      if (t.status !== 'running') return null
      if (live?.reconnecting) return { text: tr('m.home.reconnecting'), tone: 'subtle' }
      const background = live?.tasks.filter(x => x.status === 'running').length ?? 0
      if (background) return { text: live?.idle ? tr('shell.sidebar.waitingOnTasks', {}, background) : tr('shell.sidebar.inBackground', { n: background }), tone: 'running' }
      return { text: currentTool(t, tr) ?? tr('shell.chat.working'), tone: 'running' }
    }
    default: return null
  }
}

import type { Thread } from '~/types/chat'
import type { TreeLine } from '~/utils/treeLines'
import { useT } from '@/i18n'
import type { ElsewhereRun } from '@/state/threadModel'
import { useThreads } from '@/state/threads'
import { ListRow, RipenessDot, dotStatus } from '@/ui'
import { isUnread, rowText, runsElsewhere } from './rowText'
import { chatTitle } from './texts'
import { shortAgo } from './time'

export interface ThreadRowProps {
  thread: Thread
  /** Its project, when the list mixes projects. */
  projectName?: string
  /** For the relative time; pass `useNow()` from the list so every row ticks together. */
  now?: number
  /** Another computer has a run going in this chat (the phone only watches). */
  elsewhere?: ElsewhereRun | null
  /** The chat on screen beside the list (iPad). */
  current?: boolean
  /** How deep it is in a tree, with the tree's lines, and whether something hangs under it (`ListRow`). */
  level?: number
  lines?: readonly TreeLine[]
  opens?: boolean
  onPress?: () => void
  onLongPress?: () => void
  /** What a swipe on the row does, named for screen readers, who get it as the row's actions. */
  a11yActions?: readonly { id: string; label: string }[]
  onA11yAction?: (id: string) => void
}

/**
 * A chat in a list, as the desktop's sidebar has it (`AppSidebarThread.vue`): its dot, its title and its age. A second
 * line only while something goes on, in the ink of its state. A result nobody has looked at makes the title strong.
 */
export function ThreadRow({ thread, projectName, now = Date.now(), elsewhere, current, level, lines, opens, onPress, onLongPress, a11yActions, onA11yAction }: ThreadRowProps) {
  const tr = useT()
  const live = useThreads(st => st.live[thread.id])
  const doing = rowText(thread, tr, { elsewhere, live })
  const status = runsElsewhere(thread, elsewhere)?.status ?? dotStatus(thread)
  const unread = isUnread(thread)
  const age = shortAgo(thread.updatedAt, now)
  const title = chatTitle(thread.title)
  const old = thread.archived || thread.status === 'done'
  return (
    <ListRow
      title={title}
      titleTone={unread ? 'fg' : old ? 'subtle' : 'muted'}
      strong={unread}
      titleEnd={doing ? undefined : projectName}
      subtitle={doing ? [doing.text, projectName].filter(Boolean).join(' · ') : undefined}
      subtitleTone={doing?.tone}
      detail={age}
      accessory="none"
      leading={<RipenessDot status={status} />}
      level={level}
      lines={lines}
      opens={opens}
      selected={current}
      accessibilityLabel={[title, doing?.text ?? tr(`shell.status.${status}`), projectName, age].filter(Boolean).join(', ')}
      a11yActions={a11yActions}
      onA11yAction={onA11yAction}
      onPress={onPress}
      onLongPress={onLongPress}
    />
  )
}

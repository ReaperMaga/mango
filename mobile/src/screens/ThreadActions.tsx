import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Archive, GitPullRequest, Pencil, Search, Trash2 } from 'lucide-react-native'
import { displayStatus, type Thread } from '~/types/chat'
import { useT, type Key } from '@/i18n'
import { chatTitle } from '@/chat/texts'
import { isBusy } from '@/state/threadModel'
import { space, useTheme } from '@/theme'
import { Button, icon, ListRow, ListSection, RipenessDot, Sheet, TextField, haptic } from '@/ui'
import { useThreads } from '@/state/threads'
import { usePrefs } from '@/state/prefs'
import { knownProvider } from '@/state/forges'
import { ConfirmBox } from './ConfirmBox'

/** The statuses a person can pick, as the desktop's chat menu offers them; the others belong to runs. */
type Pickable = 'working' | 'done' | 'archived'
const CHOICES: readonly Pickable[] = ['working', 'done', 'archived']

/** Why the status rows are locked, or what the current one means when no row is it. */
function statusNote(th: Thread): Key | undefined {
  if (th.status === 'waiting') return 'm.tools.statusWaiting'
  if (isBusy(th)) return 'm.tools.statusBusy'
  if (th.status === 'error' && !th.archived) return 'm.tools.statusFailed'
  return undefined
}

/**
 * A chat's actions (the chat's "more" button, a long press on its row), named and ordered as in the
 * desktop's menu of a chat: rename, its status (Open, Settled, Archived: picking Open or Settled
 * brings an archived chat back), delete. Renaming and the questions take the place of the rows.
 * Deleting and archiving ask first unless Settings says otherwise; deleting also deletes it in the
 * environment, on every computer.
 */
export function ThreadActions({ threadId, visible, onClose, onDeleted, onLinks, onFind }: {
  threadId: string
  visible: boolean
  onClose: () => void
  onDeleted?: () => void
  /** Show the chat's pull requests and issues (where linking one by hand starts). */
  onLinks?: () => void
  /** Search the chat's messages and see the pinned ones. */
  onFind?: () => void
}) {
  const t = useTheme()
  const tr = useT()
  const thread = useThreads(st => st.threads[threadId] ?? null)
  const [title, setTitle] = useState('')
  /** What the sheet shows in place of its rows: the name to change, or a question waiting for an answer. */
  const [step, setStep] = useState<'rename' | 'delete' | 'archive' | null>(null)

  useEffect(() => { if (visible) setStep(null) }, [visible, threadId])

  if (!thread) return null
  const busy = isBusy(thread)
  const shown = displayStatus(thread)
  const name = chatTitle(thread.title)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const back = () => setStep(null)

  const save = () => {
    if (title.trim() && title.trim() !== thread.title) {
      useThreads.getState().rename(threadId, title)
      haptic('success')
    }
    onClose()
  }

  const archive = () => {
    useThreads.getState().archive(threadId)
    haptic('select')
    onClose()
  }

  const pick = (status: Pickable) => {
    if (status === shown) return onClose()
    if (status === 'archived') {
      if (usePrefs.getState().confirmArchive) { haptic('warning'); setStep('archive'); return }
      return archive()
    }
    useThreads.getState().setStatus(threadId, status)
    haptic('select')
    onClose()
  }

  const remove = () => {
    onClose()
    onDeleted?.()
    useThreads.getState().remove(threadId)
  }

  if (step === 'rename') {
    return (
      <Sheet visible={visible} onClose={onClose} title={tr('common.actions.rename')}>
        <View style={{ gap: space[4] }}>
          <TextField
            label={tr('shell.sidebar.chatTitle')}
            value={title}
            onChangeText={setTitle}
            onSubmitEditing={save}
            returnKeyType="done"
            autoFocus
            selectTextOnFocus
          />
          <Button label={tr('common.actions.save')} variant="primary" block disabled={!title.trim()} onPress={save} />
        </View>
      </Sheet>
    )
  }

  // The question takes the place of the rows, as a dialog takes the place of the desktop's menu.
  if (step) {
    return (
      <Sheet visible={visible} onClose={onClose} title={tr('shell.chat.actions')}>
        {step === 'delete'
          ? (
              <ConfirmBox
                title={tr('shell.chat.deleteTitle')}
                message={`${tr('shell.chat.deleteBody', { title: name })} ${tr('m.tools.deleteEverywhere')}`}
                actionLabel={tr('shell.chat.delete')}
                onKeep={back}
                onConfirm={remove}
              />
            )
          : (
              <ConfirmBox
                title={tr('shell.chat.archiveTitle')}
                message={tr('shell.chat.archiveBody', { title: name })}
                keepLabel={tr('common.actions.cancel')}
                actionLabel={tr('shell.chat.archiveLabel')}
                danger={false}
                onKeep={back}
                onConfirm={archive}
              />
            )}
      </Sheet>
    )
  }

  const note = statusNote(thread)
  return (
    <Sheet visible={visible} onClose={onClose} title={name}>
      <ListSection>
        <ListRow
          title={tr('common.actions.rename')}
          leading={<Pencil {...gray} />}
          accessory="none"
          onPress={() => { setTitle(thread.title); setStep('rename') }}
        />
        {onFind
          ? <ListRow title={tr('shell.shortcuts.labels.find-chat')} detail={thread.messages.some(m => m.pinned) ? tr('chat.pane.pinned') : undefined} leading={<Search {...gray} />} onPress={onFind} />
          : null}
        {onLinks
          ? (
              <ListRow
                title={tr(LINKS[knownProvider(thread.projectPath)])}
                detail={thread.links?.length ? String(thread.links.length) : undefined}
                leading={<GitPullRequest {...gray} />}
                onPress={onLinks}
              />
            )
          : null}
      </ListSection>
      <View accessibilityRole="radiogroup" accessibilityLabel={tr('shell.chat.statusGroup')}>
        <ListSection title={tr('shell.chat.statusGroup')} footer={note && tr(note)} line>
          {CHOICES.map((status) => {
            const on = shown === status || (status === 'working' && shown === 'waiting')
            return (
              <ListRow
                key={status}
                title={tr(`shell.status.${status}`)}
                leading={status === 'archived' ? <Archive {...gray} /> : <RipenessDot status={status} size={14} />}
                role="radio"
                checked={on}
                accessory={on ? 'check' : 'none'}
                disabled={busy}
                onPress={() => pick(status)}
              />
            )
          })}
        </ListSection>
      </View>
      <ListSection footer={busy ? tr('m.tools.deleteBusy') : undefined}>
        <ListRow
          title={tr('shell.chat.delete')}
          destructive
          leading={<Trash2 {...gray} />}
          accessory="none"
          disabled={busy}
          onPress={() => {
            if (!usePrefs.getState().confirmDelete) return remove()
            haptic('warning')
            setStep('delete')
          }}
        />
      </ListSection>
    </Sheet>
  )
}

const LINKS = { github: 'links.panel.label.github', gitlab: 'links.panel.label.gitlab' } as const

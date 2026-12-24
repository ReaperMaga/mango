import { useState, type ReactNode } from 'react'
import { X } from 'lucide-react-native'
import type { Attachment } from '~/types/chat'
import { MESSAGE_MAX } from '~/utils/orchestration'
import { ChatComposer, TextButton } from '@/chat/ChatComposer'
import { ComposerNotice, ComposerRow } from '@/chat/ComposerRow'
import { useT } from '@/i18n'
import { OptionSheet, type Option } from '@/screens/OptionSheet'
import { useAttachments, type AttachSource } from '@/screens/useAttachments'
import { IconButton, ListRow, ListSection, Sheet, SHEET_GONE, Text } from '@/ui'
import { runView, setRunDraft, type RunDraft } from '../view'

/** One choice in the bar: a word that opens its sheet. */
export interface DockChoice {
  /** The word in the bar. */
  label: string
  /** Its sheet's. */
  title: string
  value: string
  options: ReadonlyArray<Option<string>>
  onChange: (value: string) => void
}

/** The run's one field: what is written, its files, and in its bar who gets it and when. The text and the files go only once they were sent. */
export function DockField({ id, path, draft, about, choices, placeholder, busy, focus, status, hint, onSend }: {
  id: string
  path: string
  draft: RunDraft
  /** The task the message is about. */
  about?: string
  choices: readonly DockChoice[]
  placeholder: string
  busy: boolean
  focus: number
  status: ReactNode
  /** What happens to it, once something is written. */
  hint: (files: readonly Attachment[]) => string
  /** Whether it was sent. */
  onSend: (text: string, files: Attachment[]) => Promise<boolean>
}) {
  const t = useT()
  const files = useAttachments(path)
  const [picking, setPicking] = useState<number | 'files' | null>(null)
  const ready = files.files.flatMap(f => (f.state === 'ready' && f.attachment ? [f.attachment] : []))
  const long = draft.text.trim().length > MESSAGE_MAX
  const under = long ? t('m.runDock.messageLong') : draft.text.trim() || ready.length ? hint(ready) : ''
  const send = async (text: string) => {
    if (!await onSend(text.trim(), ready)) return
    files.take()
    // What was written meanwhile is the next message.
    setRunDraft(id, { task: '', ...(runView(id).draft.text === text ? { text: '' } : {}) })
  }
  const pick = (source: AttachSource) => {
    setPicking(null)
    setTimeout(() => { void files.add(source) }, SHEET_GONE)
  }
  return (
    <>
      <ChatComposer
        value={draft.text}
        onChangeText={text => setRunDraft(id, { text })}
        onSend={(text) => { void send(text) }}
        // The agent's own controls are not shown: a run's members each have their model.
        agent="claude"
        model="default"
        mode="auto"
        placeholder={placeholder}
        blocked={busy || long || files.files.some(f => f.state !== 'ready')}
        focus={focus}
        attachments={files.files}
        onAttach={() => setPicking('files')}
        onRemoveAttachment={files.remove}
        status={(
          <>
            {status}
            {about
              ? (
                  <ComposerRow end={<IconButton icon={X} size="sm" edge="end" label={t('runUI.remove')} onPress={() => setRunDraft(id, { task: '' })} />}>
                    <Text variant="caption" tone="muted" numberOfLines={2}>{`${t('runUI.task')}: ${about}`}</Text>
                  </ComposerRow>
                )
              : null}
            {files.error ? <ComposerNotice error text={files.error} onDismiss={files.clearError} /> : null}
          </>
        )}
        controls={choices.map((c, i) => (
          <TextButton key={c.title} label={c.label} a11y={`${c.title}: ${c.label}`} disabled={c.options.length < 2} onPress={() => setPicking(i)} />
        ))}
      />
      {under ? <Text variant="caption" tone={long ? 'error' : 'muted'} accessibilityLiveRegion="polite">{under}</Text> : null}
      {choices.map((c, i) => (
        <OptionSheet key={c.title} title={c.title} visible={picking === i} value={c.value} options={c.options} onChange={c.onChange} onClose={() => setPicking(null)} />
      ))}
      <Sheet visible={picking === 'files'} title={t('m.composer.attachFiles')} onClose={() => setPicking(null)}>
        <ListSection>
          <ListRow title={t('m.composer.photoLibrary')} onPress={() => pick('photos')} />
          <ListRow title={t('m.composer.takePhoto')} onPress={() => pick('camera')} />
          <ListRow title={t('m.composer.chooseFile')} onPress={() => pick('files')} />
        </ListSection>
      </Sheet>
    </>
  )
}

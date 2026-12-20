import { useState, type ReactNode } from 'react'
import { ChatComposer } from '@/chat/ChatComposer'
import { useAttachments, type AttachSource } from './useAttachments'
import { useStrings } from '@/state/strings'
import { Banner, Sheet, ListRow, ListSection, Text } from '@/ui'
import type { Attachment } from '~/types/chat'

/** One instance per question, goal or recipient. Clear prepared files only on successful delivery. */
export function TeamInput({ path, label, value, change, disabled, children }: {
  path: string; label: string; value: string; change: (v: string) => void; disabled: boolean
  children: (blocked: boolean, attachments: Attachment[], clear: () => void) => ReactNode
}) {
  const files = useAttachments(path)
  const [recording, setRecording] = useState(false)
  const [menu, show] = useState(false)
  const tr = useStrings()
  const pick = (source: AttachSource) => {
    show(false)
    setTimeout(() => { void files.add(source) }, 350)
  }
  return <>
    <Text variant="label">{label}</Text>
    {files.error ? <Banner tone="error" message={files.error} onDismiss={files.clearError} /> : null}
    <ChatComposer draftOnly value={value} onChangeText={change} onRecording={setRecording} onSend={() => {}}
      disabled={disabled} agent="codex" model="default" mode="auto" placeholder={label}
      attachments={files.files} onRemoveAttachment={files.remove} onAttach={() => show(true)} />
    <Sheet visible={menu} title={tr('Attach files')} onClose={() => show(false)}>
      <ListSection>
        <ListRow title={tr('Photo Library')} onPress={() => pick('photos')} />
        <ListRow title={tr('Take Photo')} onPress={() => pick('camera')} />
        <ListRow title={tr('Choose File')} onPress={() => pick('files')} />
      </ListSection>
    </Sheet>
    {children(disabled || recording || files.files.some(f => f.state !== 'ready'),
      files.files.flatMap(f => f.state === 'ready' && f.attachment ? [f.attachment] : []), files.take)}
  </>
}

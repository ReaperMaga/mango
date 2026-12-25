import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Attachment } from '~/types/chat'
import { MAX_ATTACHMENTS } from '@/attachments'
import { ChatComposer } from '@/chat/ChatComposer'
import { useT } from '@/i18n'
import { Banner, ListRow, ListSection, Sheet, SHEET_GONE, Text } from '@/ui'
import { useAttachments, type AttachSource } from './useAttachments'

/** One instance per question, goal or recipient. Clear prepared files only on successful delivery. */
export function TeamInput({ path, label, value, change, disabled, children, placeholder, labelHidden, autoFocus, saved, onSaved }: {
  path: string; label: string; value: string; change: (v: string) => void; disabled: boolean
  children: (blocked: boolean, attachments: Attachment[], clear: () => void) => ReactNode
  /** In the empty field, instead of the label. */
  placeholder?: string
  /** The page already asks for it above. */
  labelHidden?: boolean
  autoFocus?: boolean
  /** Files kept with a draft: they are shown with the new ones, and each new one joins them as soon as it is ready. */
  saved?: readonly Attachment[]
  onSaved?: (files: Attachment[]) => void
}) {
  const files = useAttachments(path)
  const [recording, setRecording] = useState(false)
  const [menu, show] = useState(false)
  const [full, setFull] = useState(false)
  const thumbs = useRef(new Map<string, string>())
  const tr = useT()
  const { files: picked, remove } = files
  useEffect(() => {
    if (!onSaved) return
    const ready = picked.flatMap(f => (f.state === 'ready' && f.attachment ? [{ key: f.key, thumb: f.thumb, file: f.attachment }] : []))
    if (!ready.length) return
    const kept = saved ?? []
    const room = MAX_ATTACHMENTS - kept.length
    for (const { key, thumb, file } of ready) {
      if (thumb) thumbs.current.set(file.id, thumb)
      remove(key)
    }
    if (ready.length > room) setFull(true)
    onSaved([...kept, ...ready.slice(0, Math.max(0, room)).map(r => r.file)])
  }, [picked, remove, saved, onSaved])
  const pick = (source: AttachSource) => {
    show(false)
    setFull(false)
    setTimeout(() => { void files.add(source) }, SHEET_GONE)
  }
  const shown = [
    ...(saved ?? []).map(f => ({ key: f.id, name: f.name, thumb: thumbs.current.get(f.id), state: 'ready' as const })),
    ...picked,
  ]
  const drop = (key: string) => {
    setFull(false)
    if (saved?.some(f => f.id === key)) onSaved?.(saved.filter(f => f.id !== key))
    else remove(key)
  }
  const error = files.error ?? (full ? tr('chat.composer.tooMany', { n: MAX_ATTACHMENTS }) : null)
  return <>
    {labelHidden ? null : <Text variant="label">{label}</Text>}
    {error ? <Banner tone="error" message={error} onDismiss={() => { files.clearError(); setFull(false) }} /> : null}
    <ChatComposer draftOnly value={value} onChangeText={change} onRecording={setRecording} onSend={() => {}}
      disabled={disabled} agent="codex" model="default" mode="auto" placeholder={placeholder ?? label} autoFocus={autoFocus}
      attachments={shown} onRemoveAttachment={drop} onAttach={() => show(true)} />
    <Sheet visible={menu} title={tr('m.composer.attachFiles')} onClose={() => show(false)}>
      <ListSection>
        <ListRow title={tr('m.composer.photoLibrary')} onPress={() => pick('photos')} />
        <ListRow title={tr('m.composer.takePhoto')} onPress={() => pick('camera')} />
        <ListRow title={tr('m.composer.chooseFile')} onPress={() => pick('files')} />
      </ListSection>
    </Sheet>
    {children(disabled || recording || picked.some(f => f.state !== 'ready'),
      picked.flatMap(f => f.state === 'ready' && f.attachment ? [f.attachment] : []), files.take)}
  </>
}

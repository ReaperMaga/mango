import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Image, KeyboardAvoidingView, Platform, Pressable, View } from 'react-native'
import { Stack, usePreventRemove } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { PictureViewer } from '@/chat/ChatPicture'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { MediaPreview } from '@/screens/MediaPreview'
import { messageOf, projectName } from '@/screens/names'
import { HeaderButton, ScreenScroll } from '@/screens/Screen'
import { makeStyles, space } from '@/theme'
import { Banner, Button, ButtonRow, EmptyState, haptic, line, Segmented, Sheet, Status, Text, TextField } from '@/ui'
import {
  createLatest, extensionOf, folderOf, isDirty, isMarkdown, isSecret, joinPath, kindOf, lastPart, opened, problemOf, savedAs, type Edit,
} from './files'

/** What each kind of file may weigh, as the scripts that read them say (`remote/workspace.ts`, `remote/images.ts`). */
const LIMIT = { text: '512 KB', picture: '10 MB', audio: '8 MB', video: '8 MB' } as const

/** One file of a project: a picture and media are shown, text can be changed and is saved only over the version that was read. */
export function FileEditor({ path, file }: { path: string; file: string }) {
  return kindOf(file) === 'text' ? <TextFile path={path} file={file} /> : <ShownFile path={path} file={file} />
}

/** Where the file is, quietly, with a word about it at the end. */
function Where({ path, file, word }: { path: string; file: string; word?: string }) {
  const s = useStyles()
  return (
    <View style={s.where}>
      <Text variant="mono" tone="subtle" numberOfLines={2} ellipsizeMode="head" selectable style={s.path}>{joinPath(projectName(path), file)}</Text>
      {word ? <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">{word}</Text> : null}
    </View>
  )
}

/** Why a file is not shown: what cannot be opened here is said once, what may work the next time can be tried again. */
function NotOpened({ file, error, busy, onRetry }: { file: string; error: string; busy: boolean; onRetry: () => void }) {
  const tr = useT()
  const name = lastPart(file)
  const kind = kindOf(file)
  const { kind: problem, reason } = problemOf(error)
  if (problem === 'tooLarge') return <EmptyState title={tr('files.editor.tooLarge', { name })} body={tr('m.tools.sizeLimit', { size: LIMIT[kind] })} />
  if (problem === 'notText') return <EmptyState title={tr('files.editor.binary', { name })} body={tr('m.tools.notTextHint')} />
  if (problem === 'notMedia') {
    return <EmptyState title={tr(kind === 'picture' ? 'files.image.badImage' : kind === 'audio' ? 'files.media.badAudio' : 'files.media.badVideo', { name })} body={tr('m.tools.wrongKind')} />
  }
  return (
    <Banner
      tone="error"
      title={tr('files.editor.couldNotOpen', { name })}
      message={problem === 'gone' ? tr('m.tools.gone') : problem === 'denied' ? tr('m.tools.denied') : reason}
      action={<Button label={tr('common.actions.retry')} size="sm" loading={busy} onPress={onRetry} />}
    />
  )
}

/** A picture or a recording. */
function ShownFile({ path, file }: { path: string; file: string }) {
  const tr = useT()
  const s = useStyles()
  const [data, setData] = useState('')
  const [ratio, setRatio] = useState(0)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(true)
  const [open, setOpen] = useState(false)
  const latest = useRef(createLatest()).current
  const picture = kindOf(file) === 'picture'
  const name = lastPart(file)

  const read = useCallback(async () => {
    const mine = latest.next()
    setBusy(true)
    try {
      const got = picture
        ? await backend.chatImage(path, file).then(p => `data:${p.mime};base64,${p.data}`)
        : (await backend.projectFile(path, { kind: 'media', file })).media ?? ''
      if (mine()) { setData(got); setError('') }
    } catch (e) {
      if (mine()) setError(messageOf(e))
    } finally {
      if (mine()) setBusy(false)
    }
  }, [path, file, picture, latest])
  useEffect(() => { void read(); return latest.drop }, [read, latest])
  useEffect(() => {
    if (!picture || !data) return
    let live = true
    Image.getSize(data, (w, h) => { if (live && w && h) setRatio(w / h) }, () => {})
    return () => { live = false }
  }, [picture, data])

  let body: ReactNode
  if (error) body = <NotOpened file={file} error={error} busy={busy} onRetry={() => { void read() }} />
  else if (!data) body = <Status label={tr('files.editor.opening')} tone="busy" />
  else if (!picture) body = <MediaPreview data={data} extension={extensionOf(file)} name={name} />
  else {
    body = (
      <>
        <Pressable onPress={() => setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel={tr('chat.markdown.openPicture', { name })} style={({ pressed }) => [s.frame, pressed && s.pressed]}>
          <Image source={{ uri: data }} accessibilityIgnoresInvertColors resizeMode="contain" style={[s.picture, { aspectRatio: ratio || 1 }]} />
        </Pressable>
        {open ? <PictureViewer uri={data} name={name} onClose={() => setOpen(false)} /> : null}
      </>
    )
  }
  return <ScreenScroll><Where path={path} file={file} />{body}</ScreenScroll>
}

/** The answer to "leave with unsaved changes?": how the blocked step goes on. */
type Leaving = { go: () => void } | null

function TextFile({ path, file }: { path: string; file: string }) {
  const tr = useT()
  const s = useStyles()
  const header = useHeaderHeight()
  const [edit, setEdit] = useState<Edit | null>(null)
  const [preview, setPreview] = useState(false)
  /** The last read or save that failed. */
  const [failed, setFailed] = useState<{ what: 'read' | 'save'; error: string } | null>(null)
  const [busy, setBusy] = useState<'read' | 'save' | null>('read')
  const [leaving, setLeaving] = useState<Leaving>(null)
  const latest = useRef(createLatest()).current
  const name = lastPart(file)
  const dirty = isDirty(edit)
  const problem = failed ? problemOf(failed.error) : null

  const read = useCallback(async () => {
    const mine = latest.next()
    setBusy('read')
    try {
      const got = await backend.projectFile(path, { kind: 'read', file })
      if (mine()) { setEdit(opened(got.content ?? '', got.version ?? '')); setFailed(null) }
    } catch (e) {
      if (mine()) setFailed({ what: 'read', error: messageOf(e) })
    } finally {
      if (mine()) setBusy(null)
    }
  }, [path, file, latest])
  useEffect(() => { void read(); return latest.drop }, [read, latest])

  /** Whether it was saved. `over`: the person chose to write over what the file holds now, whatever that is. */
  const save = async (over = false): Promise<boolean> => {
    if (!edit) return false
    const mine = latest.next()
    const content = edit.draft
    setBusy('save')
    try {
      const version = over ? (await backend.projectFile(path, { kind: 'read', file })).version! : edit.version
      const got = await backend.projectFile(path, { kind: 'save', file, version, content })
      if (!mine()) return false
      setEdit(e => e && savedAs(e, content, got.version!))
      setFailed(null)
      haptic('success')
      return true
    } catch (e) {
      if (mine()) setFailed({ what: 'save', error: messageOf(e) })
      return false
    } finally {
      if (mine()) setBusy(null)
    }
  }

  usePreventRemove(dirty, ({ repeat }) => { haptic('warning'); setLeaving({ go: repeat }) })
  /** The draft goes first, so that nothing holds the screen any more when it leaves. */
  const [gone, setGone] = useState<Leaving>(null)
  useEffect(() => { if (gone && !dirty) gone.go() }, [gone, dirty])
  const leave = (go: Leaving) => {
    setLeaving(null)
    setGone(go)
  }
  const drop = () => setEdit(e => e && { ...e, draft: e.saved })

  const canSave = dirty && !busy
  const saveFailed = failed?.what === 'save' && problem
  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={header}>
      <Stack.Screen
        options={{
          headerRight: edit
            ? () => <HeaderButton strong label={tr(busy === 'save' ? 'files.editor.saving' : 'common.actions.save')} disabled={!canSave} onPress={() => { void save() }} />
            : undefined,
        }}
      />
      <ScreenScroll>
        <Where path={path} file={file} word={dirty ? tr('files.editor.modified') : undefined} />
        {isSecret(file) ? <Banner message={tr('m.tools.sensitive')} /> : null}

        {failed?.what === 'read' ? <NotOpened file={file} error={failed.error} busy={busy === 'read'} onRetry={() => { void read() }} /> : null}
        {saveFailed && problem.kind === 'changed'
          ? (
              <Banner
                tone="waiting"
                title={tr('files.editor.changedOnDisk', { name })}
                message={tr('m.tools.draftKept')}
                action={(
                  <ButtonRow>
                    <Button label={tr('files.editor.discardEdits')} variant="danger" size="sm" disabled={!!busy} onPress={() => { void read() }} />
                    <Button label={tr('files.editor.overwrite')} size="sm" loading={busy === 'save'} disabled={!!busy} onPress={() => { void save(true) }} />
                  </ButtonRow>
                )}
              />
            )
          : saveFailed
            ? (
                <Banner
                  tone="error"
                  title={tr('files.editor.notSaved', {
                    name,
                    error: problem.kind === 'readOnly'
                      ? tr('m.tools.readOnly')
                      : problem.kind === 'gone' ? tr('m.tools.gone') : problem.kind === 'tooLarge' ? tr('m.tools.sizeLimit', { size: LIMIT.text }) : problem.reason,
                  })}
                  message={tr('m.tools.draftKept')}
                  onDismiss={() => setFailed(null)}
                />
              )
            : null}

        {!edit
          ? failed ? null : <Status label={tr('files.editor.opening')} tone="busy" />
          : (
              <>
                {isMarkdown(file)
                  ? (
                      <Segmented
                        label={tr('files.markdown.label', { name })}
                        value={preview ? 'preview' : 'edit'}
                        options={[{ value: 'edit', label: tr('common.actions.edit') }, { value: 'preview', label: tr('m.tools.preview') }]}
                        onChange={v => setPreview(v === 'preview')}
                      />
                    )
                  : null}
                {preview
                  ? <ChatMarkdown text={edit.draft} base={joinPath(path, folderOf(file)).replace(/\/$/, '')} />
                  : (
                      <TextField
                        accessibilityLabel={tr('files.editor.editing', { file: name })}
                        multiline
                        mono
                        // The screen scrolls, not the field; a browser's does not grow by itself.
                        scrollEnabled={false}
                        numberOfLines={Platform.OS === 'web' ? edit.draft.split('\n').length + 1 : undefined}
                        autoCorrect={false}
                        autoCapitalize="none"
                        spellCheck={false}
                        value={edit.draft}
                        editable={busy !== 'read'}
                        onChangeText={draft => setEdit(e => e && { ...e, draft })}
                      />
                    )}
              </>
            )}
      </ScreenScroll>

      <Sheet visible={!!leaving} title={tr('m.tools.unsavedTitle')} closeLabel={tr('m.tools.keepEditing')} onClose={() => setLeaving(null)}>
        <View style={s.ask}>
          <Text variant="bodySm" tone="muted">{tr('m.tools.leaveUnsaved', { name })}</Text>
          <View style={s.answers}>
            <Button
              label={tr('common.actions.save')}
              variant="primary"
              block
              loading={busy === 'save'}
              onPress={() => {
                const go = leaving
                void save().then((ok) => { if (ok) leave(go); else setLeaving(null) })
              }}
            />
            <Button label={tr('m.tools.discard')} variant="danger" block disabled={!!busy} onPress={() => { drop(); leave(leaving) }} />
            <Button label={tr('m.tools.keepEditing')} variant="ghost" block onPress={() => setLeaving(null)} />
          </View>
        </View>
      </Sheet>
    </KeyboardAvoidingView>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1 },
  where: { flexDirection: 'row', alignItems: 'baseline', gap: space[3] },
  path: { flex: 1, minWidth: 0 },
  frame: { alignSelf: 'stretch', overflow: 'hidden', borderWidth: line.box, borderColor: t.colors.line, borderRadius: t.radius.sm, borderCurve: 'continuous' },
  pressed: { borderColor: t.colors.lineStrong, opacity: 0.9 },
  picture: { width: '100%', maxHeight: 520 },
  ask: { gap: space[4] },
  answers: { gap: space[2] },
}))

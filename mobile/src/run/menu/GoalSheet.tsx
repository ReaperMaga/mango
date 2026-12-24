import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { Attachment } from '~/types/chat'
import { canMessage, leadOf } from '~/utils/orchestration'
import { longGoal } from '~/utils/runNotes'
import { redactCredentials } from '~/utils/runRedaction'
import { MAX_ATTACHMENTS } from '@/attachments'
import { ChatComposer } from '@/chat/ChatComposer'
import type { Key } from '@/i18n'
import { useAttachments, type AttachSource } from '@/screens/useAttachments'
import { space } from '@/theme'
import { Banner, Button, ButtonRow, haptic, ListRow, ListSection, Sheet, Text } from '@/ui'
import type { RunPartProps } from '../nav'
import { problemText } from '../problem'
import { RunFiles } from '../steps/RunFiles'
import { setRunView, useRunView } from '../view'
import { useRunWords, type PhoneRunWords } from '../words'
import { goalAction, goalDraft, goalMark, goalProblem, lookedAt, pristine, type GoalDraft, type GoalProblem } from './goal'

const PROBLEMS: Record<GoalProblem, Key> = {
  empty: 'm.runMenu.goalEmpty', long: 'm.runDock.goalLong', same: 'orchestrator.messages.sameGoal', stale: 'm.runMenu.goalChanged',
}
/** How long a goal sent to the coordinator is waited for before the sheet may be used again. */
const WAIT_MS = 60_000

/** The run's goal (the desktop's `OrchestratorGoal.vue`): read it, or change it while the team works. A changed one is seen beside the current one before it is saved. */
export function GoalSheet({ data, team: state }: RunPartProps) {
  const { run, team, path, mine } = data
  const words = useRunWords(data)
  const { t } = words
  const visible = useRunView(run.id).sheet === 'goal'
  const editable = mine && canMessage(run)
  // Closing the sheet keeps what was written; Cancel and a save end it.
  const [draft, setDraft] = useState<GoalDraft | null>(null)
  const [preview, setPreview] = useState(false)
  const [picking, setPicking] = useState(false)
  const [recording, setRecording] = useState(false)
  const [problem, setProblem] = useState<GoalProblem | 'failed' | null>(null)
  /** The goal that was current when another was sent to the coordinator, which takes it when it next looks. */
  const [sent, setSent] = useState<string | null>(null)
  const files = useAttachments(path)
  const [full, setFull] = useState(false)
  const now = goalMark(run)

  useEffect(() => {
    if (!visible || !editable) return
    setPicking(false)
    // One nobody wrote in follows the run.
    setDraft((d) => {
      if (d && !pristine(d)) return d
      setPreview(false)
      setProblem(null)
      return goalDraft(run)
    })
  }, [visible, editable, now]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (sent === null) return
    if (sent !== now) {
      setSent(null)
      setRunView(run.id, { sheet: '' })
      return
    }
    const timer = setTimeout(() => setSent(null), WAIT_MS)
    return () => clearTimeout(timer)
  }, [sent, now, run.id])

  const { files: picked, remove } = files
  useEffect(() => {
    const ready = picked.flatMap(f => (f.state === 'ready' && f.attachment ? [{ key: f.key, file: f.attachment }] : []))
    if (!ready.length) return
    for (const { key } of ready) remove(key)
    const kept = draft?.files ?? []
    if (kept.length + ready.length > MAX_ATTACHMENTS) setFull(true)
    setDraft(d => d && { ...d, files: [...kept, ...ready.map(r => r.file)].slice(0, MAX_ATTACHMENTS) })
  }, [picked, remove, draft?.files])

  const close = () => { if (!state.busy) setRunView(run.id, { sheet: '' }) }
  const cancel = () => {
    for (const f of picked) remove(f.key)
    setDraft(null)
    setPreview(false)
    setProblem(null)
    close()
  }
  const change = (patch: Partial<GoalDraft>) => {
    setProblem(null)
    setDraft(d => d && { ...d, ...patch })
  }
  const pick = (source: AttachSource) => {
    setPicking(false)
    setFull(false)
    // The sheet stays and only shows something else, so there is nothing to wait for (`SHEET_GONE`): iOS shows the picker over it,
    // as Expo presents it from the topmost controller that is not on its way out (`currentViewController`).
    void files.add(source)
  }
  /** A goal changed meanwhile is said once and shown: the next press replaces that one. */
  const look = () => {
    if (!draft) return
    const found = goalProblem(run, draft)
    setProblem(found)
    if (found === 'stale') setDraft(lookedAt(run, draft))
    if (found) haptic('warning')
    if (!found || found === 'stale') setPreview(true)
  }
  const save = async () => {
    if (!draft) return
    if (goalProblem(run, draft)) { look(); return }
    setProblem(null)
    const driven = run.status === 'running'
    if (!await state.act(goalAction(team, draft))) {
      setProblem('failed')
      // It may have been refused because the run moved on: the next try is about the run as it is then.
      void state.reload()
      haptic('warning')
      return
    }
    haptic('success')
    setDraft(null)
    setPreview(false)
    if (driven) setSent(now)
    else setRunView(run.id, { sheet: '' })
  }

  const waiting = sent !== null
  const busy = recording || picked.some(f => f.state === 'uploading')
  const lead = words.personaName(leadOf(run))
  const failed = problem === 'failed'
  const why = failed ? state.error && problemText(state.error, t) : problem && t(PROBLEMS[problem])
  const writing = editable && !waiting && !!draft
  // Beside a new goal stands the one it was compared with, also while the save brings the new one.
  const current = writing ? draft.from : run
  return (
    <Sheet visible={visible} onClose={close} title={t(picking ? 'm.composer.attachFiles' : 'orchestrator.overview.goal')} size={editable ? 'large' : 'auto'}>
      {picking
        ? (
            <>
              <ListSection>
                <ListRow title={t('m.composer.photoLibrary')} accessory="none" onPress={() => pick('photos')} />
                <ListRow title={t('m.composer.takePhoto')} accessory="none" onPress={() => pick('camera')} />
                <ListRow title={t('m.composer.chooseFile')} accessory="none" onPress={() => pick('files')} />
              </ListSection>
              <ButtonRow style={{ justifyContent: 'flex-end' }}><Button variant="ghost" label={t('common.actions.back')} onPress={() => setPicking(false)} /></ButtonRow>
            </>
          )
        : (
            <View style={{ gap: space[4] }}>
              {problem ? <Banner tone={problem === 'stale' ? 'waiting' : 'error'} title={failed && why ? t('m.runMenu.goalFailed') : undefined} message={why || t('m.runMenu.goalFailed')} /> : null}
              {files.error || full
                ? <Banner tone="error" message={files.error ?? t('chat.composer.tooMany', { n: MAX_ATTACHMENTS })} onDismiss={() => { files.clearError(); setFull(false) }} />
                : null}
              {waiting ? <Text variant="bodySm" tone="muted" accessibilityLiveRegion="polite">{t('runUI.awaitSync')}</Text> : null}
              {writing && !preview
                ? (
                    <ChatComposer
                      draftOnly
                      value={draft.text}
                      onChangeText={text => change({ text })}
                      onRecording={setRecording}
                      onSend={() => {}}
                      disabled={state.busy}
                      agent="codex"
                      model="default"
                      mode="auto"
                      placeholder={t('orchestrator.overview.goal')}
                      attachments={[...draft.files.map(f => ({ key: f.id, name: f.name, state: 'ready' as const })), ...picked]}
                      onRemoveAttachment={key => (draft.files.some(f => f.id === key) ? change({ files: draft.files.filter(f => f.id !== key) }) : remove(key))}
                      onAttach={() => setPicking(true)}
                    />
                  )
                : <Goal t={t} path={path} title={writing ? t('runUI.current') : undefined} text={current.goal} files={current.goalAttachments} fold={writing} />}
              {writing && preview ? <Goal t={t} path={path} title={t('runUI.proposed')} text={draft.text.trim()} files={draft.files} /> : null}
              {writing
                ? (
                    <>
                      <Text variant="caption" tone="subtle">{t(run.status === 'running' ? 'orchestrator.messages.goalHint' : 'm.runMenu.goalRests', { lead })}</Text>
                      <ButtonRow style={{ justifyContent: 'flex-end' }}>
                        <Button variant="ghost" label={t(preview ? 'runUI.edit' : 'common.actions.cancel')} disabled={state.busy} onPress={preview ? () => { setPreview(false); setProblem(null) } : cancel} />
                        <Button variant="primary" label={t(preview ? 'orchestrator.messages.saveGoal' : 'runUI.preview')} loading={state.busy} disabled={busy} onPress={() => { if (preview) void save(); else look() }} />
                      </ButtonRow>
                    </>
                  )
                : null}
            </View>
          )}
    </Sheet>
  )
}

/** A goal to read, with its files. `fold`: a long one shows its beginning, so that the other one is in sight. */
function Goal({ t, path, title, text, files, fold }: {
  t: PhoneRunWords['t']
  path: string
  title?: string
  text: string
  files: readonly Attachment[] | undefined
  fold?: boolean
}) {
  const [whole, setWhole] = useState(false)
  const long = !!fold && longGoal(text)
  return (
    <View style={{ gap: space[1] }}>
      {title ? <Text variant="label" accessibilityRole="header">{title}</Text> : null}
      <Text variant="chat" selectable numberOfLines={long && !whole ? 8 : undefined}>{redactCredentials(text)}</Text>
      {long
        ? <Button size="sm" variant="ghost" edge="start" label={t(whole ? 'orchestrator.messages.showLess' : 'orchestrator.messages.showAll')} onPress={() => setWhole(!whole)} />
        : null}
      <RunFiles path={path} files={files} />
    </View>
  )
}

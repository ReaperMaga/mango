import { useEffect, useState } from 'react'
import { ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { X } from 'lucide-react-native'
import { LIMITS } from '~/slices/contract'
import { talkOf, type Button as Answer } from '~/slices/view'
import { ChatComposer } from '@/chat/ChatComposer'
import { COMPOSER_PAD, ComposerNotice } from '@/chat/ComposerRow'
import { questionText } from '@/run/problem'
import { useKeyboard } from '@/run/RunDock'
import type { AttachSource } from '@/screens/useAttachments'
import { makeStyles, space } from '@/theme'
import { Button, edge, IconButton, ListRow, ListSection, Sheet, SHEET_GONE, Text } from '@/ui'
import { onlyWords } from './box'
import { Folded } from './parts'
import { useSettled } from './settle'
import { SliceQuestion } from './SliceQuestion'
import type { SliceView } from './useSliceView'

/** What makes a run go on that rests: without the key of its provider only a computer can do it. */
const starts = ({ does }: Answer) => does.do === 'resume' || does.do === 'mend'

/**
 * The one box at the foot of a run's page and of a slice's: a question with what can be pressed for it, and the field. What
 * is asked, and whom typed words are for, is worked out in `~/slices/questions`.
 */
export function SliceDock({ v }: { v: SliceView }) {
  const { run, page, words, question, typed, files } = v
  const { t } = words
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const keyboard = useKeyboard()
  const [picking, setPicking] = useState(false)
  const [asked] = useState(() => v.focused.current !== page.focus)
  useEffect(() => { v.focused.current = page.focus }, [v.focused, page.focus])
  const locked = v.sending || !!v.busy

  const all = question?.answers ?? []
  const answers = v.elsewhere ? all.filter(b => !starts(b)) : all
  // Another plan under the same question is another question.
  const shown = [question?.key, run.plan?.at, v.busy].join(' ')
  const meant = useSettled(shown)
  // The answers also come back to where Send was, once the words are gone.
  const pressed = useSettled(`${shown} ${!page.text}`)
  // Whom they are for has only just changed by itself: nobody has seen that yet.
  const told = useSettled(JSON.stringify(typed))

  const long = page.text.trim().length > LIMITS.words
  const takesFiles = !onlyWords(typed)
  const attach = (source: AttachSource) => {
    setPicking(false)
    setTimeout(() => { void files.add(source) }, SHEET_GONE)
  }
  // Nothing is asked, and nothing can be said.
  if (v.mute && !question) return null
  return (
    <View style={[s.dock, !keyboard && s.part, { paddingBottom: keyboard ? space[2] : Math.max(insets.bottom, space[2]) }]}>
      {v.questions.length || keyboard ? null : <Talk v={v} />}
      <ChatComposer
        value={page.text}
        onChangeText={v.write}
        onSend={text => told(() => { void v.send(text) })()}
        // The agent's own controls are not shown: each part of a run has its model.
        agent="claude"
        model="default"
        mode="auto"
        placeholder={words.placeholder(run, typed, question)}
        blocked={locked || long || (takesFiles && files.files.some(f => f.state !== 'ready'))}
        focus={page.focus}
        autoFocus={asked}
        onFocused={v.setTyping}
        onRecording={v.setSpeaking}
        attachments={takesFiles ? files.files : []}
        onAttach={takesFiles ? () => setPicking(true) : undefined}
        onRemoveAttachment={files.remove}
        status={(
          <>
            {question ? <SliceQuestion v={v} question={question} elsewhere={answers.length < all.length || v.mute} meant={meant} /> : null}
            {v.error ? <ComposerNotice error text={questionText(v.error, t)} onDismiss={v.dismiss} /> : null}
            {files.error ? <ComposerNotice error text={files.error} onDismiss={files.clearError} /> : null}
            {v.begun && v.sayWhom ? <Text variant="caption" tone="waiting" accessibilityLiveRegion="polite" style={s.whom}>{words.whom(run, typed)}</Text> : null}
          </>
        )}
        compact={{
          meant,
          mute: v.mute,
          answers: answers.length
            // The filled one last, where the thumb is. They stand in this order for a screen reader too.
            ? answers.map((b, i) => <Button key={b.label} size="sm" variant={i || b.plain ? 'secondary' : 'primary'} label={words.button(b)} disabled={locked} onPress={pressed(() => v.go(b.does))} />).reverse()
            : undefined,
        }}
      />
      {long ? <Text variant="caption" tone="error" accessibilityLiveRegion="polite" style={s.long}>{t('m.runDock.messageLong')}</Text> : null}
      <Sheet visible={picking} title={t('m.composer.attachFiles')} onClose={() => setPicking(false)}>
        <ListSection>
          <ListRow title={t('m.composer.photoLibrary')} onPress={() => attach('photos')} />
          <ListRow title={t('m.composer.takePhoto')} onPress={() => attach('camera')} />
          <ListRow title={t('m.composer.chooseFile')} onPress={() => attach('files')} />
        </ListSection>
      </Sheet>
    </View>
  )
}

/** The person's last words and the planner's answer to them, for a while. On a slice's page only what was said to it. */
function Talk({ v }: { v: SliceView }) {
  const { run, page, step, words, now } = v
  const { t, ago } = words
  const s = useStyles()
  const { height } = useWindowDimensions()
  const talk = talkOf(run, now)
  if (!talk || page.closed === (talk.answer ?? talk.said).id) return null
  const { said, answer } = talk
  const slice = said.slice && run.slices.find(x => x.id === said.slice)?.title
  if (step !== null && said.slice !== step) return null
  const when = [slice && step === null ? t('slices.toSlice', { title: slice }) : '', said.taken ? ago(said.at, now) : t('slices.waitsToRead')].filter(Boolean).join(' · ')
  return (
    <View style={s.talk} accessibilityLiveRegion="polite">
      <View style={s.words}>
        <Text variant="caption" tone="muted" numberOfLines={2}><Text variant="captionStrong">{t('slices.you')}</Text>{` ${said.text || (said.attachments ?? []).map(a => a.name).join(', ')}`}</Text>
        <Text variant="caption" tone="subtle" numberOfLines={1}>{when}</Text>
        {answer
          ? (
              <View style={s.answer}>
                <Text variant="captionStrong">{t('slices.planner')}</Text>
                <ScrollView style={{ maxHeight: height / 4 }}><Folded path={v.path} text={answer.text} markdown /></ScrollView>
              </View>
            )
          : null}
      </View>
      <IconButton icon={X} size="sm" edge="end" label={t('slices.dismiss')} onPress={() => v.setPage({ closed: (answer ?? said).id })} />
    </View>
  )
}

const useStyles = makeStyles(t => ({
  dock: { flexShrink: 1, gap: space[1], paddingHorizontal: edge.fill, paddingTop: space[1] },
  /** Over the keyboard the question may have all there is; otherwise the list stays in sight. */
  part: { maxHeight: '70%' },
  whom: { paddingHorizontal: COMPOSER_PAD, paddingTop: space[2] },
  long: { paddingHorizontal: COMPOSER_PAD },
  talk: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingHorizontal: COMPOSER_PAD, paddingVertical: space[1], borderTopWidth: 1, borderTopColor: t.colors.lineSoft },
  words: { flex: 1, minWidth: 0, gap: space[1] },
  answer: { gap: space[1], paddingTop: space[1] },
}))

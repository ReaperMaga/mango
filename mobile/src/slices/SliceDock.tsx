import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Platform, ScrollView, useWindowDimensions, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Ellipsis, X } from 'lucide-react-native'
import { canLook } from '~/slices/apply'
import { LIMITS } from '~/slices/contract'
import { mendable } from '~/slices/record'
import { headlineOf, stageOf, talkOf, writable, type NextStep } from '~/slices/view'
import { plain } from '~/slices/words'
import { ChatComposer, TextButton } from '@/chat/ChatComposer'
import { COMPOSER_PAD, ComposerBox, ComposerNotice, ComposerRow } from '@/chat/ComposerRow'
import type { Key } from '@/i18n'
import { questionText } from '@/run/problem'
import { useKeyboard } from '@/run/RunDock'
import { OptionSheet } from '@/screens/OptionSheet'
import { useAttachments, type AttachSource } from '@/screens/useAttachments'
import { makeStyles, space } from '@/theme'
import { Button, edge, IconButton, ListRow, ListSection, RipenessDot, Sheet, SHEET_GONE, Text } from '@/ui'
import { setSlicePage, slicePage } from './page'
import { useSettled } from './settle'
import { Folded, SaidText } from './parts'
import { answersOf, type SliceView } from './useSliceView'

const LABEL: Partial<Record<NonNullable<NextStep>, Key>> = {
  approve: 'slices.build', answers: 'slices.replan', resume: 'slices.resume', pull: 'slices.pull', new: 'slices.newGoal',
}
const PLACEHOLDER = { setup: 'goal', planning: 'planning', plan: 'plan', build: 'run', done: 'done' } as const

/**
 * The foot of a run's page: what was said last, then the one box. Its strip says where the run is and has the next step;
 * what is written goes to the whole run, to one slice, or says what is wrong with something the person looked at.
 */
export function SliceDock({ v }: { v: SliceView }) {
  const { run, page, words, next } = v
  const { t } = words
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const typing = useKeyboard()
  const files = useAttachments(v.path)
  const [picking, setPicking] = useState<'to' | 'files' | null>(null)
  const stage = stageOf(run)
  const locked = v.sending || !!v.busy

  /* ---------- the strip ---------- */
  const { dot, says } = headlineOf(run, v.needs, v.busy, page.picked)
  const said = words.headline(says)
  const said1 = plain(said)
  const announced = useRef(said1)
  useEffect(() => {
    if (announced.current === said1) return
    announced.current = said1
    // Android reads the live region by itself. A command that is being tried is no news.
    if (Platform.OS === 'ios' && says.code !== 'trying') AccessibilityInfo.announceForAccessibility(said1)
  }, [said1, says.code])
  // An earlier run rests: what there is to do with it is in its menu.
  const label = v.busy || run.archived || (v.elsewhere && (next === 'resume' || next === 'approve')) ? undefined : next && LABEL[next]
  // Another goal is not the thing to do while something of this one can still be put right.
  const quiet = !!page.text.trim() || (next === 'new' && mendable(run).length > 0)
  const meant = useSettled(`${label} ${v.busy}`)
  const step = async () => {
    switch (next) {
      case 'approve': await v.act({ kind: 'approve' }); break
      case 'answers': if (await v.act({ kind: 'answer', answers: answersOf(run) })) setSlicePage(run.id, { picked: {} }); break
      case 'resume': await v.tell({ kind: 'resume', team: v.team }); break
      case 'new': v.newGoal(); break
      case 'pull': await v.pull()
    }
  }

  /* ---------- the field ---------- */
  const open = stage === 'build' ? writable(run) : []
  const at = page.to
  const slice = at && 'slice' in at ? open.find(x => x.id === at.slice) : undefined
  const wrong = at && 'wrong' in at ? run.checks.find(c => c.id === at.wrong && canLook(run, c)) : undefined
  // Whom it was for has landed or is gone: back to the whole run, but never with words meant for somebody else unseen.
  const lost = !!at && !slice && !wrong
  useEffect(() => { if (lost) setSlicePage(run.id, { to: null }) }, [lost, run.id])
  const placeholder = t(wrong ? 'slices.say.wrong' : slice ? (slice.aside?.reason === 'question' ? 'slices.say.answer' : 'slices.say.slice') : `slices.say.${PLACEHOLDER[stage]}`)
  const long = page.text.trim().length > LIMITS.words
  const send = async (value: string) => {
    const text = value.trim()
    const ready = files.files.filter(f => f.state === 'ready' && f.attachment)
    const attachments = ready.length ? { attachments: ready.map(f => f.attachment!) } : {}
    const went = await v.act(wrong
      ? { kind: 'look', check: wrong.id, ok: false, text, ...attachments }
      : { kind: 'say', id: `note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, text, ...(slice ? { slice: slice.id } : {}), ...attachments })
    if (!went) return
    for (const f of ready) files.remove(f.key)
    // What was written meanwhile is the next message.
    if (slicePage(run.id).text.trim() === text) setSlicePage(run.id, { text: '', to: null })
  }
  const pick = (source: AttachSource) => {
    setPicking(null)
    setTimeout(() => { void files.add(source) }, SHEET_GONE)
  }

  const strip = (
    <>
      <ComposerRow
        leading={<RipenessDot status={dot} />}
        last={!!run.archived}
        brief={said1.length < 12}
        end={(
          <>
            {label ? <Button size="sm" variant={quiet ? 'secondary' : 'primary'} label={t(label)} disabled={locked} onPress={meant(() => { void step() })} /> : null}
            <IconButton icon={Ellipsis} size="sm" edge="end" label={t('slices.more')} onPress={meant(() => v.setSheet({ kind: 'menu' }))} />
          </>
        )}
      >
        <View accessibilityLiveRegion="polite"><SaidText said={run.archived ? [t('slices.shell.runOver')] : said} tone={dot === 'waiting' ? 'waiting' : 'fg'} lines={3} /></View>
      </ComposerRow>
      {v.elsewhere ? <ComposerRow><Text variant="caption" tone="muted">{t('m.slices.provider', { agent: words.agent(v.elsewhere) })}</Text></ComposerRow> : null}
      {v.error ? <ComposerNotice error text={questionText(v.error, t)} onDismiss={v.dismiss} /> : null}
      {files.error ? <ComposerNotice error text={files.error} onDismiss={files.clearError} /> : null}
      {wrong
        ? (
            <ComposerRow end={<IconButton icon={X} size="sm" edge="end" label={t('common.actions.cancel')} onPress={() => setSlicePage(run.id, { to: null })} />}>
              <Text variant="caption" tone="muted" numberOfLines={2}>{wrong.text}</Text>
            </ComposerRow>
          )
        : null}
    </>
  )
  const toLabel = slice ? t('slices.toSlice', { title: slice.title }) : t('slices.toWhole')
  return (
    <View style={[s.dock, { paddingBottom: typing ? space[2] : Math.max(insets.bottom, space[2]) }]}>
      {run.archived || typing ? null : <Talk v={v} />}
      {run.archived
        ? <ComposerBox>{strip}</ComposerBox>
        : (
            <ChatComposer
              value={page.text}
              onChangeText={text => setSlicePage(run.id, { text })}
              onSend={(text) => { void send(text) }}
              // The agent's own controls are not shown: each part of a run has its model.
              agent="claude"
              model="default"
              mode="auto"
              placeholder={placeholder}
              blocked={locked || long || files.files.some(f => f.state !== 'ready')}
              focus={page.focus}
              attachments={files.files}
              onAttach={() => setPicking('files')}
              onRemoveAttachment={files.remove}
              status={strip}
              controls={open.length && !wrong ? <TextButton label={toLabel} a11y={`${t('slices.to')}: ${toLabel}`} onPress={() => setPicking('to')} /> : null}
            />
          )}
      {long ? <Text variant="caption" tone="error" accessibilityLiveRegion="polite">{t('m.runDock.messageLong')}</Text> : null}
      <OptionSheet
        title={t('slices.to')}
        visible={picking === 'to'}
        value={slice?.id ?? ''}
        options={[{ value: '', label: t('slices.toWhole') }, ...open.map(x => ({ value: x.id, label: x.title }))]}
        onChange={id => setSlicePage(run.id, { to: id ? { slice: id } : null })}
        onClose={() => setPicking(null)}
      />
      <Sheet visible={picking === 'files'} title={t('m.composer.attachFiles')} onClose={() => setPicking(null)}>
        <ListSection>
          <ListRow title={t('m.composer.photoLibrary')} onPress={() => pick('photos')} />
          <ListRow title={t('m.composer.takePhoto')} onPress={() => pick('camera')} />
          <ListRow title={t('m.composer.chooseFile')} onPress={() => pick('files')} />
        </ListSection>
      </Sheet>
    </View>
  )
}

/** The person's last words and the planner's answer to them, for a while. */
function Talk({ v }: { v: SliceView }) {
  const { run, page, words, now } = v
  const { t, ago } = words
  const s = useStyles()
  const { height } = useWindowDimensions()
  const talk = talkOf(run, now)
  if (!talk || page.closed === (talk.answer ?? talk.said).id) return null
  const { said, answer } = talk
  const slice = said.slice && run.slices.find(x => x.id === said.slice)?.title
  const when = [slice ? t('slices.toSlice', { title: slice }) : '', said.taken ? ago(said.at, now) : t('slices.waitsToRead')].filter(Boolean).join(' · ')
  return (
    <View style={s.talk} accessibilityLiveRegion="polite">
      <View style={s.words}>
        <Text variant="caption" tone="muted" numberOfLines={2}><Text variant="captionStrong">{t('slices.you')}</Text>{` ${said.text}`}</Text>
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
      <IconButton icon={X} size="sm" edge="end" label={t('slices.dismiss')} onPress={() => setSlicePage(run.id, { closed: (answer ?? said).id })} />
    </View>
  )
}

const useStyles = makeStyles(t => ({
  dock: { gap: space[1], paddingHorizontal: edge.fill, paddingTop: space[1] },
  talk: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2], paddingHorizontal: COMPOSER_PAD, paddingVertical: space[1], borderTopWidth: 1, borderTopColor: t.colors.lineSoft },
  words: { flex: 1, minWidth: 0, gap: space[1] },
  answer: { gap: space[1], paddingTop: space[1] },
}))

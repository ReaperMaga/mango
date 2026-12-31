import { useEffect, useRef, type ReactNode } from 'react'
import { KeyboardAvoidingView, Platform, useWindowDimensions, View } from 'react-native'
import { Stack } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { Ellipsis, Pause } from 'lucide-react-native'
import { factsOf, stageOf } from '~/slices/view'
import type { SliceTeam } from '@/remote/slices'
import { questionText } from '@/run/problem'
import { RunBody } from '@/run/RunBody'
import { Attached } from '@/run/step/parts'
import type { TeamState } from '@/run/useTeam'
import { projectName } from '@/screens/names'
import { makeStyles, space } from '@/theme'
import { Banner, Button, IconButton, Text } from '@/ui'
import { Folded } from './parts'
import { SliceDock } from './SliceDock'
import { SliceList } from './SliceList'
import { SliceSheets } from './SliceSheets'
import { useSliceView, type SliceView } from './useSliceView'

/** A run of slices: its list, and one box at the foot that asks one thing at a time. Everything else is a tap away. */
export function SlicePage({ state, team }: { state: TeamState; team: SliceTeam }) {
  const v = useSliceView(state, team)
  const s = useStyles()
  // On the narrowest phones the word would touch the title.
  const narrow = useWindowDimensions().width < 360
  const { run } = v
  const { t } = v.words
  const pause = () => { void v.tell({ kind: 'pause', team }) }
  const goes = team.held && run.status === 'running' && !v.busy
  return (
    <SliceScreen dock={run.archived ? null : <SliceDock v={v} />}>
      <Stack.Screen
        options={{
          title: run.title || t('slices.untitled'),
          headerTitle: () => (
            <View style={s.title}>
              <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2}>{t('orchestrator.name')}</Text>
              <Text variant="caption" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.2}>{projectName(v.path)}</Text>
            </View>
          ),
          headerRight: () => (
            <View style={s.buttons}>
              {!goes ? null : narrow
                ? <IconButton icon={Pause} label={t('slices.pause')} disabled={v.sending} onPress={pause} />
                : <Button size="sm" variant="ghost" label={t('slices.pause')} accessibilityHint={t('slices.pauseHint')} disabled={v.sending} onPress={pause} style={s.pause} />}
              <IconButton icon={Ellipsis} label={t('slices.more')} onPress={() => v.setSheet({ kind: 'menu' })} />
            </View>
          ),
        }}
      />
      <Column v={v} />
      <SliceSheets v={v} />
    </SliceScreen>
  )
}

/** A page of a run over its box, which stays above the keyboard. */
export function SliceScreen({ dock, children }: { dock: ReactNode; children: ReactNode }) {
  const s = useStyles()
  const headerHeight = useHeaderHeight()
  return (
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={headerHeight}>
      {children}
      {dock}
    </KeyboardAvoidingView>
  )
}

function Column({ v }: { v: SliceView }) {
  const { run, words, now, state } = v
  const { t, facts } = words
  const s = useStyles()
  const stage = stageOf(run)
  const at = useRef(stage)
  const scroll = useRef<{ scrollTo: (to: { y: number; animated: boolean }) => void }>(null)
  // Another stage is another page.
  useEffect(() => {
    if (at.current !== stage) scroll.current?.scrollTo({ y: 0, animated: false })
    at.current = stage
  }, [stage])
  const planned = stage !== 'planning' && stage !== 'setup'
  const under = [facts(factsOf(run, now)), v.busy ? t(`slices.head.${v.busy}`) : ''].filter(Boolean).join(' · ')
  return (
    <RunBody ref={scroll as never} foot={!!run.archived} onRefresh={state.reload}>
      {state.offline
        ? <Banner title={t('m.errors.offline')} message={t('m.errors.offlineHint')} />
        : state.failing && state.error
          ? <Banner tone="error" message={questionText(state.error, t)} action={<Button size="sm" label={t('common.actions.retry')} onPress={() => { void state.reload() }} />} />
          : null}
      {planned || under || run.archived
        ? (
            <View style={s.head}>
              {planned ? <Text variant="headline" accessibilityRole="header" selectable>{run.title || t('slices.untitled')}</Text> : null}
              {under ? <Text variant="caption" tone="muted" tabular accessibilityLiveRegion={v.busy ? 'polite' : undefined}>{under}</Text> : null}
              {run.archived ? <Text variant="caption" tone="subtle">{t('slices.shell.runOver')}</Text> : null}
              {v.error && run.archived ? <Banner tone="error" message={questionText(v.error, t)} onDismiss={v.dismiss} /> : null}
            </View>
          )
        : null}
      {/* While it is planned there is only the goal, and who is at it. */}
      {planned ? null : <View style={s.goal}><Folded path={v.path} text={run.goal} /><Attached files={run.attachments} path={v.path} /></View>}
      <SliceList v={v} />
    </RunBody>
  )
}

const useStyles = makeStyles(t => ({
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  title: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  buttons: { flexDirection: 'row', alignItems: 'center' },
  pause: { alignSelf: 'center' },
  head: { gap: space[1] },
  goal: { gap: space[2] },
}))

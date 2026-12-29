import { useEffect, useRef } from 'react'
import { KeyboardAvoidingView, Platform, View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { findingsLeft, mendable, plannerOf } from '~/slices/record'
import { factsOf, landedOn, stageOf, wholeOf } from '~/slices/view'
import { plain } from '~/slices/words'
import { baseName } from '~/utils/paths'
import type { SliceTeam } from '@/remote/slices'
import { RunBody } from '@/run/RunBody'
import type { TeamState } from '@/run/useTeam'
import { questionText } from '@/run/problem'
import { Attached } from '@/run/step/parts'
import { projectName } from '@/screens/names'
import { makeStyles, space } from '@/theme'
import { Banner, Button, ListRow, ListSection, RipenessDot, Text } from '@/ui'
import { Folded, QuietLine } from './parts'
import { SliceDock } from './SliceDock'
import { SliceNeeds } from './SliceNeeds'
import { SlicePlan } from './SlicePlan'
import { SliceChecks, SliceEvents, SliceList } from './SliceProgress'
import { SliceSheets } from './SliceSheets'
import { useSliceView, type SliceView } from './useSliceView'

/**
 * A run of slices: one column, and one box at its foot. The column is about one thing at a time: the goal while it is
 * planned, the plan until it is approved, the slices while they are built, and what came of it once it is done. Then what is
 * still open stands before what went well.
 */
export function SlicePage({ state, team }: { state: TeamState; team: SliceTeam }) {
  const v = useSliceView(state, team)
  const s = useStyles()
  const headerHeight = useHeaderHeight()
  const { t } = v.words
  return (
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={headerHeight}>
      <Stack.Screen
        options={{
          title: v.run.title || t('slices.untitled'),
          headerTitle: () => (
            <View style={s.title}>
              <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2}>{t('orchestrator.name')}</Text>
              <Text variant="caption" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.2}>{projectName(v.path)}</Text>
            </View>
          ),
        }}
      />
      <Column v={v} />
      <SliceDock v={v} />
      <SliceSheets v={v} />
    </KeyboardAvoidingView>
  )
}

function Column({ v }: { v: SliceView }) {
  const { run, words, now, state } = v
  const { t, facts, terms } = words
  const router = useRouter()
  const s = useStyles()
  const stage = stageOf(run)
  const at = useRef(stage)
  const scroll = useRef<{ scrollTo: (to: { y: number; animated: boolean }) => void }>(null)
  // Another stage is another page.
  useEffect(() => {
    if (at.current !== stage) scroll.current?.scrollTo({ y: 0, animated: false })
    at.current = stage
  }, [stage])
  const summary = stage === 'done' ? wholeOf(run) : ''
  const landed = stage === 'done' ? landedOn(run) : null
  const left = stage === 'done' ? findingsLeft(run) : []
  const toMend = left.length && !run.archived ? mendable(run) : []
  return (
    <RunBody ref={scroll as never} onRefresh={state.reload}>
      {state.offline
        ? <Banner title={t('m.errors.offline')} message={t('m.errors.offlineHint')} />
        : state.failing && state.error
          ? <Banner tone="error" message={questionText(state.error, t)} action={<Button size="sm" label={t('common.actions.retry')} onPress={() => { void state.reload() }} />} />
          : null}

      {stage === 'planning' || stage === 'setup'
        ? <Goal v={v} />
        : (
            <View style={s.head}>
              <Text variant="headline" accessibilityRole="header" selectable>{run.title || t('slices.untitled')}</Text>
              {stage === 'plan'
                ? <QuietLine text={terms(run)} hint={t('m.slices.opens')} onPress={() => v.open('run')} />
                : <Text variant="caption" tone="subtle" tabular>{facts(factsOf(run, now))}</Text>}
              {landed
                ? (
                    <QuietLine
                      text={t('slices.fact.on', { n: landed.commits, branch: landed.branch }, landed.commits)}
                      hint={t('slices.fact.showOn')}
                      onPress={() => router.push({ pathname: '/history', params: { path: v.path } })}
                    />
                  )
                : null}
            </View>
          )}

      <SliceNeeds v={v} needs={v.needs} />

      {stage === 'plan' ? <SlicePlan v={v} /> : null}
      {stage === 'build' ? <><SliceList v={v} /><SliceChecks v={v} /></> : null}
      {stage === 'done'
        ? (
            <>
              {summary ? <Folded path={v.path} text={summary} markdown /> : null}
              {left.length
                ? (
                    <ListSection
                      title={t('slices.leftOver')}
                      aside={toMend.length ? <Button size="sm" variant="ghost" edge="end" label={t('slices.mend', {}, toMend.length)} disabled={v.sending || !!v.busy} onPress={() => { void v.act({ kind: 'mend', title: words.mendTitle(toMend) }) }} /> : null}
                    >
                      {left.map(({ slice, finding }) => (
                        <ListRow
                          key={slice + finding.id}
                          title={finding.title}
                          titleLines={2}
                          subtitle={[t(`slices.side.${finding.severity}`), finding.file ? baseName(finding.file) : ''].filter(Boolean).join(' · ')}
                          accessory="none"
                          onPress={() => v.open(slice)}
                        />
                      ))}
                    </ListSection>
                  )
                : null}
              <SliceChecks v={v} long />
              <SliceList v={v} />
            </>
          )
        : null}
      {stage === 'build' || stage === 'done' ? <SliceEvents v={v} /> : null}
    </RunBody>
  )
}

/** While it is planned there is only the goal, and who is at it. */
function Goal({ v }: { v: SliceView }) {
  const { run, words, now } = v
  const { t, model, span } = words
  const chat = v.chat('plan')
  return (
    <>
      <Folded path={v.path} text={run.goal} />
      <Attached files={run.attachments} path={v.path} />
      {run.status === 'running'
        ? (
            <ListSection>
              <ListRow
                title={plain([t('slices.planning.who', { model: model(plannerOf(run)) })])}
                titleLines={2}
                subtitle={`${t('slices.planning.reads')} · ${span(now - (run.now?.at ?? run.startedAt ?? now))}`}
                leading={<RipenessDot status="running" />}
                accessibilityHint={chat ? t('slices.planning.open') : undefined}
                onPress={chat}
              />
            </ListSection>
          )
        : null}
    </>
  )
}

const useStyles = makeStyles(t => ({
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  title: { alignItems: 'center', justifyContent: 'center', minHeight: 44 },
  head: { gap: space[1] },
}))

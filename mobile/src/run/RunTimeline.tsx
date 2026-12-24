import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { formatCost } from '~/utils/orchestratorView'
import { phaseStepId } from '~/utils/runSteps'
import { runTimeline } from '~/utils/runTimeline'
import { formatDuration } from '@/chat/time'
import { makeStyles, space } from '@/theme'
import { ListRow, ListSection, RipenessDot, SHEET_GONE, Text } from '@/ui'
import { RunBody } from './RunBody'
import { useRunNav, type RunPartProps } from './nav'
import { PersonSteps } from './views/PersonSteps'
import { momentOf } from './views/time'
import { TimelineChart, type MarkedPhase } from './views/TimelineChart'
import { stepDot, useRunWords } from './words'

/**
 * Where a run's time went (the desktop's `OrchestratorTimeline.vue`): a line for each member, the steps that decided how
 * long it took brighter, then the longest of those, the waits and the kinds of work. Only what was measured is drawn.
 */
export function RunTimeline({ data, team }: RunPartProps) {
  const { run, steps, stats, projection } = data
  const words = useRunWords(data)
  const { t } = words
  const s = useStyles()
  const nav = useRunNav(data.path, run.id)
  const [person, setPerson] = useState<string | null>(null)
  const [unfit, setUnfit] = useState(false)
  // `doer` reads only the run and its steps.
  const line = useMemo(() => runTimeline({ run, projection, steps }, words.doer), [run, projection, steps]) // eslint-disable-line react-hooks/exhaustive-deps
  const phases: MarkedPhase[] = line.phases.map((p) => {
    const n = run.phases.findIndex(x => x.id === p.id)
    return { ...p, n: n + 1, title: words.phaseName(run.phases[n]) }
  })
  const phaseOf = (id: string | null) => words.phaseName(steps.phases.find(p => p.id === id))
  const notes = [
    line.bars.length && line.basis === 'dependencies' ? t('m.runViews.estimated') : '',
    !line.stale ? '' : line.stale.at ? t('graphUI.times.stale', { at: momentOf(line.stale.at) }) : t('graphUI.times.staleUnknown'),
    line.partial ? t('graphUI.times.partial') : '',
  ].filter(Boolean)
  const cost = formatCost(stats.costUsd)
  /** Once the sheet is gone: iOS shows nothing else while it goes. */
  const open = (id: string) => { setPerson(null); setTimeout(() => nav.step(id), SHEET_GONE) }
  return (
    <RunBody onRefresh={team.reload}>
      <View style={s.head}>
        <Text variant="headline" accessibilityRole="header">{t('teamUI.time.title')}</Text>
        <Text variant="bodySm" tone="muted">{t(line.bars.length ? 'teamUI.time.lead' : 'graphUI.noHistory')}</Text>
        {notes.map(n => <Text key={n} variant="caption" tone="muted">{n}</Text>)}
      </View>
      {line.bars.length
        ? <TimelineChart line={line} phases={phases} words={words} onPerson={setPerson} onUnfit={setUnfit} />
        : null}
      {line.bars.length && unfit
        ? (
            <ListSection title={t('m.runViews.phases')}>
              {phases.map((p) => {
                const at = steps.phases.find(x => x.id === p.id)
                return (
                  <ListRow
                    key={p.id}
                    title={p.title || t('runUI.phase')}
                    titleLines={2}
                    leading={<Text variant="caption" tone="subtle" tabular>{p.n}</Text>}
                    detail={at?.ms ? formatDuration(at.ms) : undefined}
                    accessory="none"
                    onPress={() => nav.step(phaseStepId(p.id))}
                  />
                )
              })}
            </ListSection>
          )
        : null}
      {line.longest.length
        ? (
            <ListSection title={t('teamUI.time.longest')} footer={line.basis ? t(line.basis === 'durations' ? 'graphUI.times.basisDurations' : 'graphUI.times.basisDependencies') : undefined}>
              {line.longest.map(({ step, ms }) => (
                <ListRow
                  key={step.id}
                  title={words.fullTitle(step)}
                  titleLines={2}
                  subtitle={[phaseOf(step.phase), words.who(words.doer(step))].filter(Boolean).join(' · ') || undefined}
                  leading={<RipenessDot status={stepDot(step.state)} />}
                  detail={formatDuration(ms)}
                  accessory="none"
                  onPress={() => nav.step(step.id)}
                />
              ))}
            </ListSection>
          )
        : null}
      {line.waits.length
        ? <ListSection title={t('teamUI.time.waits')}>{line.waits.map(w => <ListRow key={w.key} title={t(`graphUI.wait.${w.key}`)} titleLines={2} detail={formatDuration(w.ms)} />)}</ListSection>
        : null}
      {line.kinds.length
        ? <ListSection title={t('teamUI.time.kinds')} footer={t('graphUI.overlap')}>{line.kinds.map(k => <ListRow key={k.key} title={t(`graphUI.stage.${k.key}`)} titleLines={2} detail={formatDuration(k.ms)} />)}</ListSection>
        : null}
      {line.facts.length || stats.turns || cost
        ? (
            <ListSection title={t('orchestrator.overview.numbers')}>
              {line.facts.map(f => (
                <ListRow
                  key={f.key}
                  title={t(`graphUI.metric.${f.key}`)}
                  titleLines={2}
                  detail={f.time ? formatDuration(f.value) : String(f.value)}
                  onPress={f.step ? () => nav.step(f.step!) : undefined}
                />
              ))}
              {stats.turns ? <ListRow title={t('orchestrator.overview.turnsLabel')} detail={String(stats.turns)} /> : null}
              {cost ? <ListRow title={t('orchestrator.overview.cost')} detail={cost} /> : null}
            </ListSection>
          )
        : null}
      <PersonSteps who={person} line={line} data={data} words={words} onClose={() => setPerson(null)} onStep={open} />
    </RunBody>
  )
}

const useStyles = makeStyles(() => ({
  head: { gap: space[1] },
}))

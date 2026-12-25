import { Fragment } from 'react'
import { View } from 'react-native'
import { canMessage } from '~/utils/orchestration'
import { graphTitle } from '~/utils/runGraph'
import { messageNotes, phaseOpen, planNote, planWaits } from '~/utils/runNotes'
import { redactCredentials } from '~/utils/runRedaction'
import type { Step } from '~/utils/runSteps'
import { makeStyles } from '@/theme'
import { edge, ListRow, RipenessDot } from '@/ui'
import { RunBody } from './RunBody'
import { useRunNav, type RunPartProps } from './nav'
import { lookupOf } from './steps/lookup'
import { NoteRow } from './steps/NoteRow'
import { RunAnswer } from './steps/RunAnswer'
import { RunGoal } from './steps/RunGoal'
import { RunPhase } from './steps/RunPhase'
import { RunProgress } from './steps/RunProgress'
import { stateWord } from './steps/stateWord'
import { StepItem } from './steps/StepItem'
import { useReveal } from './steps/useReveal'
import { setRunView, useRunView } from './view'
import { stepDot, useRunWords } from './words'

/** A run from its goal over the steps by phase to its result (the desktop's `OrchestratorRunGraph.vue`): what comes later is below. */
export function RunSteps({ data, team }: RunPartProps) {
  const { run, steps, path } = data
  const s = useStyles()
  const words = useRunWords(data)
  const { t } = words
  const nav = useRunNav(path, run.id)
  const { folds } = useRunView(run.id)
  const planning = planWaits(run)
  const { marked, spot, scroller, list, onBodyLayout, onListLayout } = useReveal(run.id, steps, planning)

  const noteWords = { t: lookupOf(t), personaName: words.personaName }
  const plan = planNote(run, steps, noteWords)
  const said = messageNotes(run, team.sending, noteWords)
  const editable = data.mine && canMessage(run)
  const notes = (phase: string | null) => said.get(phase)?.map(n => (
    <NoteRow
      key={n.id}
      note={n}
      path={path}
      more={n.kind === 'review' ? redactCredentials(run.messages?.find(m => m.id === n.id)?.text ?? '') : ''}
      onPress={n.kind === 'goal' && editable ? () => setRunView(run.id, { sheet: 'goal' }) : undefined}
    />
  ))
  const own = (x: Step) => spot(x.id, <StepItem step={x} data={data} words={words} selected={marked === x.id} onPress={() => nav.step(x.id)} />)
  const { end } = steps
  const why = graphTitle(words.endSays())

  return (
    <RunBody ref={scroller} onRefresh={team.reload} onLayout={onBodyLayout}>
      <RunGoal data={data} />
      <RunProgress data={data} words={words} />
      <View ref={list} style={s.list} onLayout={onListLayout} accessibilityLabel={t('teamUI.graph')}>
        {plan ? spot(plan.step ?? plan.id, <NoteRow note={plan} path={path} selected={!!plan.step && marked === plan.step} onPress={plan.step ? () => nav.step(plan.step!) : undefined} />) : null}
        {steps.before.filter(x => x.kind !== 'plan' || !plan && !planning).map(own)}
        {notes(null)}
        {steps.phases.map((p) => {
          const open = phaseOpen(p, folds, planning)
          return (
            <Fragment key={p.id}>
              <RunPhase
                phase={p}
                data={data}
                words={words}
                open={open}
                onFold={() => setRunView(run.id, { folds: { ...folds, [p.id]: !open } })}
                marked={marked}
                spot={spot}
              />
              {steps.after.get(p.id)?.map(own)}
              {notes(p.id)}
            </Fragment>
          )
        })}
        {end && run.phases.length
          ? spot(end.id, (
              <ListRow
                title={words.title(end)}
                strong
                subtitle={why || undefined}
                subtitleLines={0}
                leading={<RipenessDot status={stepDot(end.state)} />}
                accessory="none"
                selected={marked === end.id}
                accessibilityLabel={[words.title(end), stateWord(end.state, t), why].filter(Boolean).join(', ')}
                onPress={() => nav.step(end.id)}
              />
            ))
          : null}
      </View>
      <RunAnswer data={data} words={words} />
    </RunBody>
  )
}

const useStyles = makeStyles(() => ({
  list: { marginHorizontal: -edge.start },
}))

import { Pressable, View } from 'react-native'
import type { Step } from '~/utils/runSteps'
import { makeStyles, space } from '@/theme'
import { edge, height, icon, ListRow, RipenessDot, Text } from '@/ui'
import type { RunData } from '../data'
import { RunPicture } from '../RunPicture'
import { SAID, stepDot, type PhoneRunWords } from '../words'
import { stateWord } from './stateWord'

/** A step on the page (the desktop's `OrchestratorStep.vue`): its name and what it says about itself, the findings a fix answers, its pictures. */
export function StepItem({ step, data, words, onPress, selected, level = 0, beside }: {
  step: Step
  data: RunData
  words: PhoneRunWords
  onPress: () => void
  selected: boolean
  /** 1 for a step of a phase that stands alone. */
  level?: 0 | 1
  /** Which of those that go on at the same time it is. */
  beside?: { n: number; total: number }
}) {
  const s = useStyles()
  const { t } = words
  const said = words.says(step)
  const tone = said.find(x => x.tone)?.tone
  const title = words.title(step)
  // A review that found something says that: it did not fail.
  const state = ['review', 'again'].includes(step.kind) && step.open && step.state === 'fail' ? '' : stateWord(step.state, t)
  const shots = (data.taken.get(step.id) ?? []).filter(x => x.file).slice(-4)
  const under = { paddingLeft: edge.text + level * edge.level }
  const answers = step.findings.map(f => ({ ...f, about: [words.who(f.persona), t(`orchestrator.overview.findingState.${f.status}`)].filter(Boolean).join(' · ') }))
  return (
    <View>
      <ListRow
        title={title}
        titleTone={['plan', 'hold', 'skip'].includes(step.state) ? 'muted' : 'fg'}
        titleLines={3}
        subtitle={said.map(x => x.text).filter(Boolean).join(' · ') || undefined}
        subtitleTone={tone ? SAID[tone] : 'subtle'}
        subtitleLines={3}
        leading={<RipenessDot status={stepDot(step.state)} />}
        accessory="none"
        selected={selected}
        level={level}
        accessibilityLabel={[...new Set([words.fullTitle(step), state, ...said.map(x => x.text), beside ? t('m.run.sideBySide', beside) : ''])].filter(Boolean).join(', ')}
        onPress={onPress}
      />
      {answers.length
        ? (
            <Pressable
              onPress={onPress}
              accessibilityRole="button"
              accessibilityLabel={[t('orchestrator.overview.findings'), ...answers.map(f => `${f.title}, ${f.about}`)].join('. ')}
              style={({ pressed }) => [s.findings, under, pressed && s.dim]}
            >
              {answers.map(f => (
                <View key={f.id} style={s.finding}>
                  <RipenessDot status={stepDot(f.state)} />
                  <Text variant="caption" tone="muted" style={s.text}>{f.title}<Text variant="caption" tone="subtle">{` · ${f.about}`}</Text></Text>
                </View>
              ))}
            </Pressable>
          )
        : null}
      {shots.length ? <View style={[s.shots, under]}>{shots.map(x => <RunPicture key={x.id} path={data.path} shot={x} small />)}</View> : null}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  findings: { justifyContent: 'center', gap: space[1], minHeight: height.row, paddingRight: edge.start, paddingBottom: space[2] },
  finding: { flexDirection: 'row', alignItems: 'flex-start', gap: edge.text - edge.start - icon.size },
  text: { flex: 1, minWidth: 0 },
  dim: { opacity: 0.7 },
  // Each picture's target reaches 8 further than the picture.
  shots: { flexDirection: 'row', flexWrap: 'wrap', gap: space[4], paddingTop: space[1], paddingRight: edge.start, paddingBottom: space[3] },
}))

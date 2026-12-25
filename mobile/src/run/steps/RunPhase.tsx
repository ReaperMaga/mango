import type { ReactNode } from 'react'
import { View } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { redactCredentials } from '~/utils/runRedaction'
import { phaseStepId, type PhaseSteps } from '~/utils/runSteps'
import { formatDuration } from '@/chat/time'
import { makeStyles, space, useTheme } from '@/theme'
import { DRAWN, edge, icon, line, ListRow, RipenessDot, Text } from '@/ui'
import type { RunData } from '../data'
import { useRunNav } from '../nav'
import { RunPicture } from '../RunPicture'
import { SAID, stepDot, type PhoneRunWords } from '../words'
import { stateWord } from './stateWord'
import { StepItem } from './StepItem'

/** A phase: a row that folds, and open, what it is for and its steps from first to last. Those that go on at the same time share one box. */
export function RunPhase({ phase: p, data, words, open, onFold, marked, spot }: {
  phase: PhaseSteps
  data: RunData
  words: PhoneRunWords
  open: boolean
  onFold: () => void
  /** The step brought into view last. */
  marked: string
  spot: (id: string, row: ReactNode) => ReactNode
}) {
  const s = useStyles()
  const theme = useTheme()
  const { run, path, taken } = data
  const { t } = words
  const nav = useRunNav(path, run.id)
  const id = phaseStepId(p.id)
  const page = () => nav.step(id)
  const name = words.phaseName(p) || t('runUI.phase')
  const now = words.phaseSays(p)
  // Between two steps its line says it better.
  const state = ['hold', 'rest'].includes(p.state) ? '' : stateWord(p.state, t)
  const took = p.ms !== null && p.state !== 'plan' ? formatDuration(p.ms) : ''
  const newest = open ? undefined : p.layers.flat().flatMap(x => taken.get(x.id) ?? []).findLast(x => x.file && !x.stale)
  const goal = run.phases.find(x => x.id === p.id)?.goal
  const Fold = open ? ChevronDown : ChevronRight
  return (
    <View>
      {spot(id, (
        <ListRow
          title={name}
          titleTone={['plan', 'skip'].includes(p.state) ? 'muted' : 'fg'}
          strong
          titleLines={3}
          subtitle={now.text || undefined}
          subtitleTone={now.tone ? SAID[now.tone] : 'subtle'}
          subtitleLines={2}
          leading={<RipenessDot status={stepDot(p.state)} />}
          trailing={(
            <>
              {newest ? <RunPicture path={path} shot={newest} small /> : null}
              <View {...DRAWN} style={s.end}>
                {took ? <Text variant="caption" tone="subtle" tabular>{took}</Text> : null}
                <Fold size={icon.small} strokeWidth={icon.stroke} color={theme.colors.fgSubtle} />
              </View>
            </>
          )}
          accessory="none"
          expanded={p.layers.length ? open : undefined}
          opens={false}
          selected={marked === id}
          accessibilityLabel={[t('orchestrator.overview.position', { n: p.index + 1, total: run.phases.length }), name, state === now.text ? '' : state, now.text, took].filter(Boolean).join(', ')}
          onPress={p.layers.length ? onFold : page}
          onLongPress={page}
          a11yActions={[{ id: 'open', label: t('common.actions.open') }]}
          onA11yAction={page}
        />
      ))}
      {open
        ? (
            <View style={s.steps}>
              {goal
                ? (
                    <ListRow
                      title={redactCredentials(goal)}
                      titleTone="muted"
                      titleLines={2}
                      level={1}
                      accessibilityLabel={`${t('orchestrator.overview.goal')}: ${redactCredentials(goal)}`}
                      onPress={page}
                    />
                  )
                : null}
              {p.layers.map((layer) => {
                const beside = layer.length > 1
                const rows = layer.map((x, i) => spot(x.id, (
                  <StepItem
                    step={x}
                    data={data}
                    words={words}
                    level={beside ? 0 : 1}
                    beside={beside ? { n: i + 1, total: layer.length } : undefined}
                    selected={marked === x.id}
                    onPress={() => nav.step(x.id)}
                  />
                )))
                return beside ? <View key={layer[0]!.id} style={s.together}>{rows}</View> : rows
              })}
            </View>
          )
        : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  end: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  steps: { paddingBottom: space[3] },
  // Its rows' icons stand where those of a step alone do.
  together: {
    marginLeft: edge.level - line.box,
    marginRight: edge.start - line.box,
    marginVertical: space[1],
    borderWidth: line.box,
    borderColor: t.colors.line,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
  },
}))

import { View } from 'react-native'
import type { UsageWindow } from '~/agents/types'
import { useNow } from '@/chat/time'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space } from '@/theme'
import { backend } from '@/remote'
import { Badge, Banner, Button, edge, height, Level, ListSection, Status, Text } from '@/ui'
import { LEVEL_LOOK } from './UsageGauge'
import type { PlanUsageState } from './usePlanUsage'
import { limitLabel, percentText, resetText, usageLevel } from './usageText'

/**
 * An agent's plan limits (its 5-hour and weekly windows) for the chat's own agent, under its context: a line each over
 * a bar of what is used, as in the desktop's usage list. Nothing when the chat has none to read.
 */
export function PlanLimits({ state, agentName }: { state: PlanUsageState; agentName: string }) {
  const tr = useT()
  const s = useStyles()
  const now = useNow(15_000)
  if (state.unavailable) return null
  const { usage } = state
  const about = backend.real ? usage?.plan && tr('shell.usage.plan', { plan: usage.plan }) : tr('shell.usage.simulated')
  return (
    <ListSection title={tr('shell.usage.title')} aside={about ? <Badge label={about} style={s.about} /> : undefined} footer={usage?.windows.length && usage.note ? sayText(usage.note, tr) : undefined}>
      {state.error
        ? (
            <Banner
              tone="error"
              title={tr('m.usage.limitsFailed')}
              message={sayText(state.error, tr)}
              action={<Button label={tr('common.actions.retry')} size="sm" onPress={state.reload} />}
            />
          )
        : usage
          ? usage.windows.length
            ? usage.windows.map(w => <Limit key={w.id} agentName={agentName} window={w} now={now} />)
            : <Text variant="bodySm" tone="muted" style={s.line}>{usage.note ? sayText(usage.note, tr) : tr('agents.usage.none')}</Text>
          : <Status label={tr('shell.usage.readingNow')} tone="busy" style={s.line} />}
    </ListSection>
  )
}

function Limit({ agentName, window: w, now }: { agentName: string; window: UsageWindow; now: number }) {
  const tr = useT()
  const s = useStyles()
  const name = limitLabel(w)
  const reset = resetText(w.resetsAt, now)
  const look = LEVEL_LOOK[usageLevel(w.percent)]
  const percent = percentText(w.percent)
  return (
    <View style={s.limit} accessible accessibilityLabel={[tr('shell.usage.meter', { agent: agentName, window: name }), percent, reset].filter(Boolean).join(', ')}>
      <View style={s.words}>
        <View style={s.what}>
          <Text variant="bodySm" style={s.name}>{name}</Text>
          {reset ? <Text variant="caption" tone="subtle" tabular style={s.reset}>{reset}</Text> : null}
        </View>
        <Text variant="bodySm" tone={look.ink} tabular style={s.percent}>{percent}</Text>
      </View>
      <Level label={name} percent={w.percent} tone={look.bar} />
    </View>
  )
}

const useStyles = makeStyles(() => ({
  about: { flexShrink: 1 },
  line: { paddingHorizontal: edge.start, paddingVertical: space[2] },
  limit: { minHeight: height.row, justifyContent: 'center', gap: space[1], paddingHorizontal: edge.start, paddingVertical: space[1] },
  // The reset goes under the name when large text leaves no room beside it.
  words: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  what: { flex: 1, minWidth: 0, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space[2] },
  name: { flexGrow: 1 },
  reset: { flexShrink: 1 },
  percent: { minWidth: 40, textAlign: 'right' },
}))

import { View } from 'react-native'
import { makeStyles, space } from '@/theme'
import { backend } from '@/remote'
import { Badge, Button, Spinner, Text } from '@/ui'
import { UsageGauge } from './UsageGauge'
import type { PlanUsageState } from './usePlanUsage'
import { resetText } from './usageText'

/**
 * An agent's plan limits (its 5-hour and weekly windows) as rows with a gauge each: what Settings >
 * Agents shows, for the chat's own agent, inside the chat's usage sheet. Nothing when the chat has none to read.
 */
export function PlanLimits({ state, agentName }: { state: PlanUsageState; agentName: string }) {
  const s = useStyles()
  if (state.unavailable) return null
  const { usage } = state
  return (
    <View style={s.wrap}>
      <View style={s.head}>
        <Text variant="captionStrong" tone="subtle" accessibilityRole="header">Plan limits</Text>
        {backend.real
          ? (usage?.plan ? <Text variant="caption" tone="faint">{`${agentName} · ${usage.plan}`}</Text> : null)
          : <Badge label="Simulated" dashed />}
      </View>
      {state.loading && !usage
        ? <View style={s.status}><Spinner size={16} label="Reading plan limits" /><Text variant="bodySm" tone="muted">Reading plan limits…</Text></View>
        : state.error
          ? (
              <View style={s.status}>
                <Text variant="bodySm" tone="error" style={s.grow}>{`Could not read plan limits: ${state.error}`}</Text>
                <Button label="Try again" size="sm" variant="ghost" onPress={state.reload} />
              </View>
            )
          : usage && usage.windows.length
            ? (
                <View style={s.group}>
                  {usage.windows.map((w, i) => (
                    <View key={w.id} style={[s.row, i > 0 && s.rowLine]} accessible accessibilityLabel={`${w.label}: ${Math.round(w.percent)}% used. ${resetText(w.resetsAt)}`}>
                      <View style={s.grow}>
                        <Text variant="bodySm" numberOfLines={1}>{w.label}</Text>
                        {resetText(w.resetsAt) ? <Text variant="caption" tone="subtle" numberOfLines={1}>{resetText(w.resetsAt)}</Text> : null}
                      </View>
                      <UsageGauge percent={w.percent} />
                    </View>
                  ))}
                </View>
              )
            : usage
              ? <Text variant="bodySm" tone="muted">{usage.note ?? 'This account has no plan limits.'}</Text>
              : null}
      {usage?.windows.length && usage.note ? <Text variant="caption" tone="faint">{usage.note}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  wrap: { gap: space[2] },
  head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: space[1] },
  group: { backgroundColor: t.colors.bgPanel, borderRadius: t.radius.md, borderCurve: 'continuous', paddingHorizontal: space[4] },
  row: { flexDirection: 'row', alignItems: 'center', gap: space[3], minHeight: 52, paddingVertical: space[2] },
  rowLine: { borderTopWidth: 1, borderTopColor: t.colors.lineSoft },
  grow: { flex: 1, minWidth: 0 },
  status: { flexDirection: 'row', alignItems: 'center', gap: space[3], paddingHorizontal: space[1] },
}))

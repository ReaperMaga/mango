import { useEffect, useRef, type ComponentRef } from 'react'
import { AccessibilityInfo, KeyboardAvoidingView, Platform, useWindowDimensions, View } from 'react-native'
import { Stack } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { Ellipsis, Search } from 'lucide-react-native'
import { firstQuestion } from '~/utils/runSteps'
import { useT } from '@/i18n'
import { projectName } from '@/screens/names'
import { runTitle } from '@/screens/ProjectTree'
import { makeStyles, space } from '@/theme'
import { edge, height, IconButton, Segmented, Text } from '@/ui'
import { useRunData } from './data'
import type { RunPartProps } from './nav'
import { RunDock } from './RunDock'
import { RunFind } from './RunFind'
import { RunMenu } from './RunMenu'
import { RunMissing } from './RunMissing'
import { RunResults } from './RunResults'
import { RunSteps } from './RunSteps'
import { RunTimeline } from './RunTimeline'
import type { TeamState } from './useTeam'
import { setRunView, useRunView, type RunLook } from './view'

const LOOKS = { graph: RunSteps, time: RunTimeline, made: RunResults } satisfies Record<RunLook, unknown>

/** A run, like the desktop's tab: its steps, timeline or results, and under them the one box for everything the person says to it. */
export function RunPage({ team }: { team: TeamState }) {
  const t = useT()
  const data = useRunData(team)
  if (data) return <Page key={data.run.id} data={data} team={team} />
  return (
    <>
      <Stack.Screen options={{ title: t('orchestrator.name') }} />
      <RunMissing state={team} />
    </>
  )
}

function Page({ data, team }: RunPartProps) {
  const { run, path } = data
  const t = useT()
  const s = useStyles()
  const headerHeight = useHeaderHeight()
  const { width } = useWindowDimensions()
  const view = useRunView(run.id)
  // A first plan to approve: there is nothing to look at but the plan.
  const unstarted = firstQuestion(run)?.kind === 'plan' && run.phases.every(p => p.status === 'pending')
  const Look = LOOKS[unstarted ? 'graph' : view.look]
  const looks = (['graph', 'time', 'made'] as const).map(value => ({ value, label: t(`teamUI.look.${value}`) }))
  const finding = view.find !== null
  // A screen reader goes back to what opened the find bar; a browser does by itself (`views/focusBack.ts`).
  const search = useRef<ComponentRef<typeof View>>(null)
  const found = useRef(finding)
  useEffect(() => {
    if (found.current && !finding && Platform.OS !== 'web' && search.current) AccessibilityInfo.sendAccessibilityEvent(search.current, 'focus')
    found.current = finding
  }, [finding])
  return (
    <KeyboardAvoidingView
      style={s.page}
      behavior={Platform.OS === 'web' ? undefined : 'padding'}
      keyboardVerticalOffset={headerHeight}
    >
      <Stack.Screen
        options={{
          title: runTitle(run, t),
          headerTitle: () => (
            // Between the back button and the two at the end.
            <View accessibilityRole="header" style={[s.title, { maxWidth: width - 4 * height.row - space[6] }]}>
              <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2}>{runTitle(run, t)}</Text>
              <Text variant="caption" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.2}>{projectName(path)}</Text>
            </View>
          ),
          headerRight: () => (
            <View style={s.buttons}>
              {run.phases.length
                ? <IconButton ref={search} icon={Search} label={t('teamUI.find')} active={finding} onPress={() => setRunView(run.id, { find: finding ? null : '' })} />
                : null}
              <IconButton icon={Ellipsis} label={t('teamUI.more')} onPress={() => setRunView(run.id, { sheet: 'menu' })} />
            </View>
          ),
        }}
      />
      {finding ? <RunFind data={data} team={team} /> : null}
      {unstarted || !run.phases.length
        ? null
        : <View style={s.looks}><Segmented label={t('teamUI.look.label')} options={looks} value={view.look} onChange={look => setRunView(run.id, { look })} /></View>}
      <View style={s.look}><Look data={data} team={team} /></View>
      <RunDock data={data} team={team} />
      <RunMenu data={data} team={team} />
    </KeyboardAvoidingView>
  )
}

const useStyles = makeStyles(t => ({
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  title: { alignItems: 'center', justifyContent: 'center', minHeight: height.row },
  buttons: { flexDirection: 'row', alignItems: 'center' },
  looks: { paddingHorizontal: edge.start, paddingVertical: space[2] },
  look: { flex: 1 },
}))

import { useState } from 'react'
import { View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { Network, Plus } from 'lucide-react-native'
import type { Orchestration } from '~/types/orchestration'
import type { SliceRun } from '~/types/slices'
import { runRipeness, runState } from '~/utils/orchestratorView'
import { statsOf } from '~/utils/orchestration'
import { shortAgo, useNow } from '@/chat/time'
import { useT } from '@/i18n'
import { useSliceRuns } from '@/state/sliceRuns'
import { projectName } from '@/screens/names'
import { isSlices, runText, type AnyRun } from '@/screens/projectRows'
import { runTitle } from '@/screens/ProjectTree'
import { Banner, Button, EmptyState, ListRow, ListSection, RipenessDot, Status, Text } from '@/ui'
import { sliceLine } from '@/slices/line'
import { busyOf, useAsked } from '@/slices/sync'
import { makeStyles, space } from '@/theme'
import { useRunChats } from './data'
import { useRunNav } from './nav'
import { problemText } from './problem'
import { RunBody } from './RunBody'
import type { TeamState } from './useTeam'

/** A project's runs of both kinds, the newest first; the ones put away are folded under them. */
export function RunList({ team: state }: { team: TeamState }) {
  const t = useT()
  const s = useStyles()
  const nav = useRunNav(state.path, '')
  // "Earlier runs" in a run's menu comes here for them.
  const asked = useLocalSearchParams<{ earlier?: string }>().earlier === '1'
  const [earlier, setEarlier] = useState(asked)
  const slices = Object.values(useSliceRuns(s => s.runs)).map(x => x.run).filter(r => r.projectPath === state.path)
  const all: AnyRun[] = [...state.teams.map(x => x.run), ...slices].sort((a, b) => b.createdAt - a.createdAt)
  const live = all.filter(r => !r.archived)
  const archived = all.filter(r => r.archived)
  // One run at a time: an unfinished one goes on instead.
  const unfinished = live.some(r => r.status !== 'done')
  const add = <Button label={t('orchestrator.overview.newRun')} icon={Plus} disabled={unfinished} onPress={nav.setup} style={s.add} />
  return (
    <>
      <Stack.Screen options={{ title: t('orchestrator.name') }} />
      <RunBody foot onRefresh={state.reload}>
        <Text variant="caption" tone="subtle">{projectName(state.path)}</Text>
        {state.offline
          ? <Banner title={t('m.errors.offline')} message={t('m.errors.offlineHint')} />
          : state.error ? <Banner tone="error" message={problemText(state.error, t)} action={<Button size="sm" label={t('common.actions.retry')} onPress={() => { void state.reload() }} />} /> : null}
        {live.length ? <ListSection>{live.map(r => <Row key={r.id} run={r} onPress={() => nav.run(r.id)} />)}</ListSection> : null}
        {all.length
          ? null
          : state.loaded
            ? <EmptyState icon={Network} title={t('m.runViews.none')} action={add} />
            : state.offline || state.failing ? null : <Status label={t('common.actions.loading')} tone="busy" />}
        {all.length
          ? <View style={s.new}>{add}{unfinished ? <Text variant="caption" tone="muted">{t('m.setup.openExisting')}</Text> : null}</View>
          : null}
        {archived.length
          ? (
              <ListSection title={t('teamUI.menu.earlier')} folded={!earlier} onToggleFold={() => setEarlier(!earlier)}>
                {earlier ? archived.map(r => <Row key={r.id} run={r} onPress={() => nav.run(r.id)} />) : null}
              </ListSection>
            )
          : null}
      </RunBody>
    </>
  )
}

const Row = ({ run, onPress }: { run: AnyRun; onPress: () => void }) =>
  (isSlices(run) ? <SliceRow run={run} onPress={onPress} /> : <TeamRow run={run} onPress={onPress} />)

function SliceRow({ run, onPress }: { run: SliceRun; onPress: () => void }) {
  const t = useT()
  const { text, tone, dot } = sliceLine(run, useNow(), t, busyOf(run, useAsked(s => s[run.id])))
  return (
    <ListRow
      title={runTitle(run, t)}
      leading={<RipenessDot status={dot} />}
      subtitle={text}
      subtitleTone={tone}
      accessory="none"
      onPress={onPress}
    />
  )
}

function TeamRow({ run, onPress }: { run: Orchestration; onPress: () => void }) {
  const t = useT()
  const { chats } = useRunChats(run)
  const list = Object.values(chats)
  // The words Home has for it; the chats come as shown already.
  const { text, tone, needsYou } = runText(run, list, {}, t)
  return (
    <ListRow
      title={runTitle(run, t)}
      leading={<RipenessDot status={needsYou ? 'waiting' : runRipeness(runState(run, statsOf(run, list)))} />}
      detail={run.archived ? shortAgo(run.updatedAt, Date.now()) : text}
      detailTone={run.archived ? 'subtle' : tone}
      accessory="none"
      onPress={onPress}
    />
  )
}

const useStyles = makeStyles(() => ({
  add: { alignSelf: 'flex-start' },
  new: { gap: space[2] },
}))

import { useState } from 'react'
import { View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { Network, Plus } from 'lucide-react-native'
import { runRipeness, runState } from '~/utils/orchestratorView'
import { statsOf } from '~/utils/orchestration'
import { shortAgo } from '@/chat/time'
import { useT } from '@/i18n'
import type { TeamRun } from '@/remote/teams'
import { projectName } from '@/screens/names'
import { runText } from '@/screens/projectRows'
import { runTitle } from '@/screens/ProjectTree'
import { Banner, Button, edge, EmptyState, ListRow, ListSection, RipenessDot, Spinner, Text } from '@/ui'
import { makeStyles, space } from '@/theme'
import { useRunChats } from './data'
import { useRunNav } from './nav'
import { problemText } from './problem'
import { RunBody } from './RunBody'
import type { TeamState } from './useTeam'

/** A project's runs, the newest first; the ones put away are folded under them. */
export function RunList({ team: state }: { team: TeamState }) {
  const t = useT()
  const s = useStyles()
  const nav = useRunNav(state.path, '')
  // "Earlier runs" in a run's menu comes here for them.
  const asked = useLocalSearchParams<{ earlier?: string }>().earlier === '1'
  const [earlier, setEarlier] = useState(asked)
  const all = [...state.teams].sort((a, b) => b.run.createdAt - a.run.createdAt)
  const live = all.filter(x => !x.run.archived)
  const archived = all.filter(x => x.run.archived)
  // One run at a time: an unfinished one goes on instead.
  const unfinished = live.some(x => x.run.status !== 'done')
  const add = <Button label={t('orchestrator.overview.newRun')} icon={Plus} disabled={unfinished} onPress={nav.setup} style={s.add} />
  return (
    <>
      <Stack.Screen options={{ title: t('orchestrator.name') }} />
      <RunBody foot onRefresh={state.reload}>
        <Text variant="caption" tone="subtle">{projectName(state.path)}</Text>
        {state.offline
          ? <Banner title={t('m.errors.offline')} message={t('m.errors.offlineHint')} />
          : state.error ? <Banner tone="error" message={problemText(state.error, t)} action={<Button size="sm" label={t('common.actions.retry')} onPress={() => { void state.reload() }} />} /> : null}
        {live.length ? <ListSection>{live.map(x => <Row key={x.run.id} team={x} onPress={() => nav.run(x.run.id)} />)}</ListSection> : null}
        {all.length
          ? null
          : state.loaded
            ? <EmptyState icon={Network} title={t('m.runViews.none')} />
            : state.offline || state.failing ? null : <View style={s.wait}><Spinner label={t('common.actions.loading')} /></View>}
        {state.loaded || all.length
          ? <View style={s.new}>{add}{unfinished ? <Text variant="caption" tone="muted">{t('m.setup.openExisting')}</Text> : null}</View>
          : null}
        {archived.length
          ? (
              <ListSection title={t('teamUI.menu.earlier')} folded={!earlier} onToggleFold={() => setEarlier(!earlier)}>
                {earlier ? archived.map(x => <Row key={x.run.id} team={x} onPress={() => nav.run(x.run.id)} />) : null}
              </ListSection>
            )
          : null}
      </RunBody>
    </>
  )
}

function Row({ team: { run }, onPress }: { team: TeamRun; onPress: () => void }) {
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
  wait: { alignItems: 'center', paddingVertical: edge.text },
}))

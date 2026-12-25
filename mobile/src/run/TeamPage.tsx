import { Linking, Pressable, View } from 'react-native'
import { Pencil } from 'lucide-react-native'
import { graphTitle } from '~/utils/runGraph'
import { formatDuration } from '@/chat/time'
import { teamLink } from '@/remote/teamWorkflow'
import { useModelNames } from '@/runSetup/useTeamWords'
import { longAgo } from '@/screens/history/words'
import { makeStyles, space } from '@/theme'
import { AgentIcon, DRAWN, edge, icon, IconButton, ListRow, ListSection, RipenessDot, Text } from '@/ui'
import { mayEdit } from './menu/entries'
import { made, members, numbers, openFindings, workerLoad, type Member } from './menu/people'
import { useMenuNav } from './menu/useMenuNav'
import { useRunNav, type RunPartProps } from './nav'
import { RunBody } from './RunBody'
import { Count, Note, Numbers } from './step/parts'
import { setRunView } from './view'
import { useRunWords } from './words'

/** The team and what each does now, what is still open, what was made and what it cost (the desktop's `OrchestratorTeamPanel.vue`). */
export function TeamPage({ data, team }: RunPartProps) {
  const { run, path } = data
  const words = useRunWords(data)
  const { t } = words
  const nav = useRunNav(path, run.id)
  const go = useMenuNav(path, run.id)
  useModelNames(run.personas, path)
  const people = members(data, words)
  const load = workerLoad(data, people, t)
  const findings = openFindings(data)
  const things = made(data)
  const editable = mayEdit(data)
  const results = () => {
    setRunView(run.id, { look: 'made', only: '' })
    go.run()
  }
  return (
    <RunBody foot onRefresh={team.reload}>
      <ListSection footer={load || undefined}>
        {people.map(m => (
          <Person
            key={m.id}
            member={m}
            chatWord={t(m.chat ? 'runUI.chat' : 'orchestrator.overview.noChat')}
            onPress={m.chat ? () => nav.chat(m.chat!) : undefined}
            edit={editable && !(run.format && m.persona?.role === 'worker')
              ? { label: t('orchestrator.setup.edit', { name: m.name }), onPress: () => go.member(m.id) }
              : undefined}
          />
        ))}
      </ListSection>
      {findings.length
        ? (
            <ListSection title={t('teamUI.side.open_')} aside={<Count>{findings.length}</Count>}>
              {findings.map(({ group: g, step }, i) => (
                <ListRow
                  key={g.id + i}
                  title={graphTitle(g.title)}
                  titleLines={3}
                  subtitle={[
                    t(`orchestrator.overview.severity.${g.severity}`),
                    g.status === 'deferred' ? t('orchestrator.overview.findingState.deferred') : '',
                    words.who(g.reports[0]?.persona ?? null),
                  ].filter(Boolean).join(' · ')}
                  subtitleLines={2}
                  leading={<RipenessDot status={g.status === 'deferred' ? 'waiting' : 'error'} />}
                  onPress={step ? () => nav.step(step) : undefined}
                />
              ))}
            </ListSection>
          )
        : null}
      <ListSection title={t('teamUI.side.made')}>
        {things.files || things.commits || things.pictures || things.pulls.length
          ? (
              <>
                {things.files ? <ListRow title={t('teamUI.made.changed')} detail={String(things.files)} onPress={results} /> : null}
                {things.commits ? <ListRow title={t('teamUI.made.commits')} detail={String(things.commits)} onPress={results} /> : null}
                {things.pictures ? <ListRow title={t('teamUI.made.pictures')} detail={String(things.pictures)} onPress={results} /> : null}
                {things.pulls.map((n) => {
                  const url = teamLink(run, 'pull', n)
                  return url ? <ListRow key={n} title={t('teamUI.openPull', { n })} titleLines={2} accessory="none" onPress={() => { Linking.openURL(url).catch(() => {}) }} /> : null
                })}
              </>
            )
          : <Note tone="subtle">{t(run.phases.some(p => p.status !== 'pending') ? 'teamUI.side.none' : 'teamUI.side.nothing')}</Note>}
      </ListSection>
      <Numbers title={t('teamUI.side.numbers')} numbers={numbers(data, t, formatDuration)} note={t('runUI.updated', { time: longAgo(run.updatedAt, Date.now()) })} />
    </RunBody>
  )
}

/** A member: who it is and what it runs on, and under that what it does, asks or waits for. */
function Person({ member: m, chatWord, onPress, edit }: {
  member: Member
  /** What a press does, or that there is no chat to open. */
  chatWord: string
  onPress?: () => void
  edit?: { label: string; onPress: () => void }
}) {
  const s = useStyles()
  const about = onPress ? m.about : [m.about, chatWord].filter(Boolean).join(' · ')
  return (
    <View>
      <ListRow
        title={m.name}
        titleLines={2}
        subtitle={about}
        subtitleLines={3}
        leading={<RipenessDot status={m.dot} />}
        trailing={edit
          ? <IconButton icon={Pencil} label={edit.label} edge="end" onPress={edit.onPress} />
          : <AgentIcon agent={m.persona?.agent ?? 'claude'} size={icon.small} />}
        accessory="none"
        accessibilityLabel={[m.name, m.live?.text, about].filter(Boolean).join(', ')}
        accessibilityHint={onPress ? chatWord : undefined}
        onPress={onPress}
      />
      {m.live
        ? (
            <Pressable onPress={onPress} disabled={!onPress} {...DRAWN} style={({ pressed }) => [s.live, pressed && s.dim]}>
              <Text variant="caption" tone={m.live.tone}>{m.live.text}</Text>
            </Pressable>
          )
        : null}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  // Right under the row's second line, as its third.
  live: { marginTop: -space[2], paddingLeft: edge.text, paddingRight: edge.start, paddingBottom: space[2] },
  dim: { opacity: 0.7 },
}))

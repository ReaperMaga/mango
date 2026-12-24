import { useState } from 'react'
import { Linking, Pressable, View } from 'react-native'
import { Link2, Pencil } from 'lucide-react-native'
import type { Orchestration } from '~/types/orchestration'
import { runRepository } from '~/utils/executionPolicy'
import { canMessage } from '~/utils/orchestration'
import { longGoal } from '~/utils/runNotes'
import { redactCredentials } from '~/utils/runRedaction'
import { useT } from '@/i18n'
import { teamLink } from '@/remote/teamWorkflow'
import { useThreads } from '@/state/threads'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, edge, height, icon, IconButton, Text } from '@/ui'
import type { RunData } from '../data'
import { useRunNav } from '../nav'
import { setRunView } from '../view'
import { RunFiles } from './RunFiles'

/** The goal as the person's message: whole or its beginning, its files, where it came from, and the way to change it. */
export function RunGoal({ data: { run, path, mine } }: { data: RunData }) {
  const t = useT()
  const s = useStyles()
  const [whole, setWhole] = useState(false)
  const long = longGoal(run.goal)
  return (
    <View style={s.goal}>
      <View style={s.words}>
        <Text variant="chat" selectable numberOfLines={long && !whole ? 8 : undefined} style={s.text}>{redactCredentials(run.goal)}</Text>
        {mine && canMessage(run)
          ? <IconButton icon={Pencil} label={t('teamUI.menu.goal')} edge="end" style={s.edit} onPress={() => setRunView(run.id, { sheet: 'goal' })} />
          : null}
      </View>
      {long
        ? <Button size="sm" variant="ghost" edge="start" label={t(whole ? 'orchestrator.messages.showLess' : 'orchestrator.messages.showAll')} onPress={() => setWhole(!whole)} />
        : null}
      {run.goalAttachments?.length ? <View style={s.files}><RunFiles path={path} files={run.goalAttachments} /></View> : null}
      {run.source ? <Source run={run} source={run.source} path={path} /> : null}
    </View>
  )
}

/** Where the goal came from. Only a chat this phone has and an issue of the run's own repository open. */
function Source({ run, source, path }: { run: Orchestration; source: NonNullable<Orchestration['source']>; path: string }) {
  const t = useTheme()
  const s = useStyles()
  const nav = useRunNav(path, run.id)
  const chat = useThreads(st => source.kind === 'chat' && !!st.threads[source.id])
  const own = source.kind === 'issue' && !!source.repo && source.repo.toLowerCase() === runRepository(run)?.toLowerCase()
  const issue = own ? teamLink(run, 'issues', Number(source.id)) : null
  const open = chat ? () => nav.chat(source.id) : issue ? () => { Linking.openURL(issue).catch(() => {}) } : undefined
  const name = redactCredentials(`${source.kind === 'issue' && source.repo ? `${source.repo}#${source.id} · ` : ''}${source.title || source.id}`)
  return (
    <Pressable
      onPress={open}
      disabled={!open}
      accessible
      accessibilityRole={open ? 'link' : 'text'}
      accessibilityLabel={name}
      style={({ pressed }) => [s.source, pressed && s.dim]}
    >
      <Link2 size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
      <Text variant="bodySm" tone="muted" numberOfLines={2} style={s.text}>{name}</Text>
    </Pressable>
  )
}

const useStyles = makeStyles((t) => {
  // One line and its button are 44 high, as in a message of the chat.
  const pad = Math.max(space[1], (height.row - t.type.chat.lineHeight) / 2)
  return {
    goal: {
      marginHorizontal: edge.fill - edge.start,
      paddingVertical: pad,
      paddingHorizontal: edge.start - edge.fill,
      gap: space[1],
      borderRadius: t.radius.lg,
      borderCurve: 'continuous',
      backgroundColor: t.colors.bgQuote,
    },
    words: { flexDirection: 'row', alignItems: 'flex-start', gap: space[2] },
    text: { flex: 1, minWidth: 0 },
    edit: { marginVertical: -pad },
    files: { paddingVertical: space[1] },
    source: { flexDirection: 'row', alignItems: 'center', gap: space[2], minHeight: height.row },
    dim: { opacity: 0.7 },
  }
})

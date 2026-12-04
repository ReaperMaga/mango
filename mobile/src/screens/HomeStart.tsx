import { Pressable, ScrollView, View } from 'react-native'
import { Server, SquarePen } from 'lucide-react-native'
import type { Env } from '@/remote/types'
import type { EnvStatus } from '@/state/envs'
import { makeStyles, space, touch, useTheme } from '@/theme'
import { ListRow, ListSection, Text, haptic } from '@/ui'
import type { ProjectGroup } from './homeGroups'
import { connectionText } from './names'

/** How many projects Home offers to start a chat in. */
export const START_CHIPS = 6

/**
 * "Start a chat in…": the projects with the latest activity as chips, one tap from a new chat in
 * each (the agent is all that is left to pick). Nothing without projects: there is nothing to offer.
 */
export function StartChats({ projects, onStart }: { projects: readonly ProjectGroup[]; onStart: (path: string) => void }) {
  const t = useTheme()
  const s = useStyles()
  if (!projects.length) return null
  return (
    <View style={s.wrap}>
      <Text variant="captionStrong" tone="subtle" style={s.head} accessibilityRole="header">Start a chat in</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.scroll} contentContainerStyle={s.chips} keyboardShouldPersistTaps="handled">
        {projects.slice(0, START_CHIPS).map(p => (
          <Pressable
            key={p.path}
            onPress={() => { haptic('select'); onStart(p.path) }}
            accessibilityRole="button"
            accessibilityLabel={`New chat in ${p.name}`}
            style={({ pressed }) => [s.chip, pressed && s.pressed]}
          >
            <SquarePen size={16} strokeWidth={1.85} color={t.colors.accentInk} />
            <Text variant="bodySm" numberOfLines={1} style={s.chipText} maxFontSizeMultiplier={1.3}>{p.name}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  )
}

/**
 * Where the chats live: one row per environment with whether the phone reaches it, so a Home with
 * few chats still says something is connected. A row opens Settings > Environments.
 */
export function EnvironmentsGlance({ envs, status, onOpen }: { envs: readonly Env[]; status: Record<string, EnvStatus | undefined>; onOpen: () => void }) {
  const t = useTheme()
  if (!envs.length) return null
  return (
    <ListSection title="Environments">
      {envs.map((e) => {
        const c = connectionText(status[e.id])
        return (
          <ListRow
            key={e.id}
            title={e.name}
            subtitle={c.text}
            subtitleTone={c.tone}
            leading={<Server size={20} strokeWidth={1.75} color={t.colors.fgSubtle} />}
            onPress={onOpen}
          />
        )
      })}
    </ListSection>
  )
}

const useStyles = makeStyles(t => ({
  wrap: { gap: space[2] },
  head: { paddingHorizontal: space[4], minHeight: 24 },
  scroll: { marginHorizontal: -space[4] },
  chips: { paddingHorizontal: space[4], gap: space[2] },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[2],
    minHeight: touch.min,
    maxWidth: 220,
    paddingHorizontal: space[3],
    borderRadius: t.radius.pill,
    backgroundColor: t.colors.bgPanel,
    borderWidth: 1,
    borderColor: t.colors.lineSoft,
  },
  pressed: { backgroundColor: t.colors.bgActive },
  chipText: { flexShrink: 1 },
}))

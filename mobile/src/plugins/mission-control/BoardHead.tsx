import { useState } from 'react'
import { View } from 'react-native'
import { Search, SlidersHorizontal, X } from 'lucide-react-native'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Badge, Button, IconButton, SearchField, Select, Tabs, Text, edge, height } from '@/ui'
import { primary, sectionKeys } from './board'

export type Filter = typeof primary[number]

export interface BoardProject {
  path: string
  label: string
  place: string
  /** Its chats and runs on the board. */
  count: number
}

/** What the board shows: a project, words to find, and which state. How it is laid out is behind the one button. */
export function BoardHead({ projects, project, onProject, query, onQuery, filter, counts, onFilter, narrowed, onWiden, simulated, onSettings }: {
  projects: readonly BoardProject[]
  project: string | null
  onProject: (path: string | null) => void
  query: string
  onQuery: (query: string) => void
  filter: Filter | null
  counts: Record<Filter, number>
  onFilter: (filter: Filter | null) => void
  /** What the board settings leave out besides: "Focus", a tag. */
  narrowed: readonly string[]
  onWiden: () => void
  simulated: boolean
  onSettings: () => void
}) {
  const tr = useT()
  const s = useStyles()
  const [searchOpen, setSearchOpen] = useState(false)
  const searching = searchOpen || !!query
  return (
    <View style={s.head}>
      <View style={s.line}>
        <Select
          label={tr('run.project')}
          labelHidden
          style={s.project}
          value={project ?? ''}
          onChange={path => onProject(path || null)}
          search={projects.length > 8 ? tr('shell.titlebar.findProject') : undefined}
          options={[
            { value: '', label: tr('shell.sidebar.allProjects') },
            ...projects.map(p => ({ value: p.path, label: p.label, hint: p.place, aside: String(p.count) })),
          ]}
        />
        {simulated ? <Badge label={tr('shell.usage.simulated')} dashed /> : null}
        <IconButton
          icon={searching ? X : Search}
          label={tr(searching ? 'm.mission.closeSearch' : 'm.mission.search')}
          onPress={() => { if (searching) onQuery(''); setSearchOpen(!searching) }}
        />
        <IconButton icon={SlidersHorizontal} label={tr('m.mission.board')} edge="end" onPress={onSettings} />
      </View>
      {searching ? <SearchField autoFocus={searchOpen} value={query} onChangeText={onQuery} label={tr('m.mission.search')} /> : null}
      <Tabs
        wrap
        label={tr('shell.chat.statusGroup')}
        style={s.tabs}
        value={filter ?? 'all'}
        onChange={value => onFilter(value === 'all' ? null : value)}
        tabs={[
          { value: 'all', label: tr('runUI.all') },
          ...primary.map(key => ({ value: key, label: tr(key === 'error' ? 'm.mission.errors' : sectionKeys[key]), count: counts[key] || undefined })),
        ]}
      />
      {narrowed.length
        ? (
            <View style={s.line}>
              <Text variant="caption" tone="muted" numberOfLines={2} style={s.narrowed}>{narrowed.join(' · ')}</Text>
              <Button label={tr('git.log.clear')} size="sm" variant="ghost" edge="end" style={s.clear} onPress={onWiden} />
            </View>
          )
        : null}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  head: { gap: space[2] },
  line: { flexDirection: 'row', alignItems: 'center', gap: space[1], minHeight: height.row },
  project: { flex: 1, minWidth: 0 },
  // The first tab's word starts where the fields do.
  tabs: { marginHorizontal: -edge.start },
  narrowed: { flex: 1, minWidth: 0 },
  clear: { alignSelf: 'center' },
}))

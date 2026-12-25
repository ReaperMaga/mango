import { useState } from 'react'
import { View } from 'react-native'
import { ListChecks, MessageSquare, MessageSquareText, Target } from 'lucide-react-native'
import type { RunNote } from '~/utils/runNotes'
import { makeStyles, space, useTheme } from '@/theme'
import { edge, icon, ListRow, Text } from '@/ui'
import { RunFiles } from './RunFiles'

const ICONS = { plan: ListChecks, goal: Target, review: MessageSquareText, message: MessageSquare } satisfies Record<RunNote['kind'], unknown>
/** More than its folded lines may hold, in large text too. */
const LONG = 80

/** Something said between the phases of a run: the person's words, and under them what came of it (the desktop's `OrchestratorNote.vue`). Long ones open on a press. */
export function NoteRow({ note, path, more = '', selected = false, onPress }: {
  note: RunNote
  path: string
  /** What it stands for, shown once it is open: the words of a review. */
  more?: string
  selected?: boolean
  /** Where it leads, instead of opening. */
  onPress?: () => void
}) {
  const t = useTheme()
  const s = useStyles()
  const [open, setOpen] = useState(false)
  const Icon = ICONS[note.kind]
  const long = !!more || [note.text, note.under].some(x => x.length > LONG || x.includes('\n'))
  const whole = open || !!note.files.length
  const press = onPress ?? (long && !note.files.length || more ? () => setOpen(!open) : undefined)
  const label = [note.text, note.under].filter(Boolean).join(', ')
  return (
    <View>
      <View accessible={!press} accessibilityLabel={press ? undefined : label}>
        <ListRow
          title={note.text}
          titleLines={whole ? 0 : 3}
          subtitle={note.under || undefined}
          subtitleLines={whole ? 0 : 3}
          leading={<Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
          accessory="none"
          expanded={press && !onPress ? open : undefined}
          opens={false}
          selected={selected}
          accessibilityLabel={label}
          onPress={press}
        />
      </View>
      {more && open ? <Text variant="bodySm" tone="muted" selectable style={s.under}>{more}</Text> : null}
      {note.files.length ? <View style={s.under}><RunFiles path={path} files={note.files} /></View> : null}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  under: { paddingLeft: edge.text, paddingRight: edge.start, paddingBottom: space[3] },
}))

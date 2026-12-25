import type { ReactNode } from 'react'
import { View } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { makeStyles, space, useTheme } from '@/theme'
import { DRAWN, edge, icon, ListRow, RipenessDot, Text, type DotStatus, type ListRowProps } from '@/ui'

/**
 * A row that shows more under itself, the way the desktop's do: the mark at its end points down while it is open.
 * `rows`: what is behind it are rows, with edges of their own; anything else stands under the row's text.
 */
export function UnfoldRow({ open, onToggle, value, status, rows, children, ...row }: Pick<ListRowProps, 'title' | 'mono' | 'titleLines' | 'subtitle' | 'subtitleTone' | 'subtitleLines' | 'disabled'> & {
  open: boolean
  onToggle: () => void
  /** A count beside the mark. */
  value?: string
  status?: DotStatus
  rows?: boolean
  children: ReactNode
}) {
  const t = useTheme()
  const s = useStyles()
  const Mark = open ? ChevronDown : ChevronRight
  return (
    <View>
      <ListRow
        {...row}
        leading={status ? <RipenessDot status={status} /> : undefined}
        expanded={open}
        opens={false}
        accessory="none"
        accessibilityLabel={[row.title, row.subtitle, value].filter(Boolean).join(', ')}
        onPress={onToggle}
        trailing={(
          <View style={s.end} {...DRAWN}>
            {value ? <Text variant="caption" tone="subtle" tabular>{value}</Text> : null}
            <Mark size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
          </View>
        )}
      />
      {!open ? null : rows ? children : <View style={[s.behind, status && s.beside]}>{children}</View>}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  end: { flexDirection: 'row', alignItems: 'center', gap: space[1] },
  behind: { gap: space[3], paddingHorizontal: edge.start, paddingBottom: space[3] },
  // After the dot, where the row's text starts.
  beside: { paddingLeft: edge.text },
}))

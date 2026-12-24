import type { ComponentType, ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import type { LucideProps } from 'lucide-react-native'
import { makeStyles, space, useTheme } from '@/theme'
import { Text } from './Text'
import { icon } from './metrics'

export interface EmptyStateProps {
  /** A gray line icon, or any small mark (the MangoMark, a ripeness dot). Most need neither. */
  icon?: ComponentType<LucideProps>
  mark?: ReactNode
  title: string
  /** What to do next, in a sentence. */
  body?: string
  /** The one way forward: usually a Button. */
  action?: ReactNode
  style?: StyleProp<ViewStyle>
}

/** Nothing here yet: one sentence and, if it helps, one button, in the middle of the space the content would take. */
export function EmptyState({ icon: Icon, mark, title, body, action, style }: EmptyStateProps) {
  const t = useTheme()
  const s = useStyles()
  return (
    <View style={[s.wrap, style]}>
      {mark ?? (Icon ? <Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} /> : null)}
      <Text variant="label" style={s.center} accessibilityRole="header">{title}</Text>
      {body ? <Text variant="bodySm" tone="muted" style={s.body}>{body}</Text> : null}
      {action ? <View style={s.action}>{action}</View> : null}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  wrap: { alignItems: 'center', paddingHorizontal: space[6], paddingVertical: space[10], gap: space[1] },
  center: { textAlign: 'center' },
  body: { textAlign: 'center', maxWidth: 320 },
  action: { marginTop: space[3] },
}))

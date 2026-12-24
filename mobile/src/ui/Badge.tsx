import type { StyleProp, TextStyle } from 'react-native'
import { Text, type TextTone } from './Text'
import { MAX_CONTROL_TEXT } from './metrics'

export type BadgeTone = 'neutral' | 'accent' | 'queued' | 'running' | 'waiting' | 'done' | 'error'

export interface BadgeProps {
  label: string
  /** A status writes its word in the status ink. `accent` is a count that matters: a stronger gray. */
  tone?: BadgeTone
  /** A qualifier such as "Simulated": the quiet ink, whatever the tone. */
  dashed?: boolean
  style?: StyleProp<TextStyle>
}

const inks: Record<BadgeTone, TextTone> = {
  neutral: 'subtle',
  accent: 'muted',
  queued: 'subtle',
  running: 'running',
  waiting: 'waiting',
  done: 'done',
  error: 'error',
}

/** A count or a word at the end of a line: plain text, never a filled shape (The Words Rule). */
export function Badge({ label, tone = 'neutral', dashed, style }: BadgeProps) {
  return (
    <Text variant="caption" tone={dashed ? 'subtle' : inks[tone]} tabular maxFontSizeMultiplier={MAX_CONTROL_TEXT} numberOfLines={1} style={style}>
      {label}
    </Text>
  )
}

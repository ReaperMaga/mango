import type { ReactNode } from 'react'
import { ListRow } from './List'
import { SwitchMark } from './Switch'
import { haptic } from './haptics'

/** A list row that is on or off: the switch at its end, the whole row to press. */
export function ToggleRow({ title, subtitle, leading, value, onChange, disabled }: {
  title: string
  subtitle?: string
  leading?: ReactNode
  value: boolean
  onChange: (on: boolean) => void
  disabled?: boolean
}) {
  return (
    <ListRow
      title={title}
      titleLines={2}
      subtitle={subtitle}
      subtitleLines={4}
      leading={leading}
      disabled={disabled}
      role="switch"
      checked={value}
      accessory="none"
      onPress={() => { haptic('select'); onChange(!value) }}
      trailing={<SwitchMark value={value} />}
    />
  )
}

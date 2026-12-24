import { useMemo, useState, type ReactNode } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronDown } from 'lucide-react-native'
import { useT } from '@/i18n'
import { makeStyles, useTheme } from '@/theme'
import { Field, type FieldProps } from './Field'
import { ListRow, ListSection } from './List'
import { SearchField } from './SearchField'
import { Sheet } from './Sheet'
import { Text } from './Text'
import { useBox } from './box'
import { haptic } from './haptics'
import { height, icon, line } from './metrics'

export interface SelectOption<V extends string> {
  value: V
  label: string
  /** What choosing it means, in a sentence. */
  hint?: string
  /** At the row's end, quiet: a date, a price. */
  aside?: string
  leading?: ReactNode
  disabled?: boolean
  /** Options of one group follow each other, under its name. */
  group?: string
}

/** The options as rows: a check at the end of the chosen one. For a sheet that is about more than one choice. */
export function OptionRows<V extends string>({ options, value, onChange, mono, footer }: {
  options: ReadonlyArray<SelectOption<V>>
  value: V | null | undefined
  onChange: (value: V) => void
  mono?: boolean
  footer?: string
}) {
  const groups = useMemo(() => {
    const out: { name?: string; options: SelectOption<V>[] }[] = []
    for (const o of options) {
      const last = out[out.length - 1]
      if (last && last.name === o.group) last.options.push(o)
      else out.push({ name: o.group, options: [o] })
    }
    return out
  }, [options])
  return groups.map((g, i) => (
    <ListSection key={`${i}:${g.name ?? ''}`} title={g.name} footer={i === groups.length - 1 ? footer : undefined}>
      {g.options.map(o => (
        <ListRow
          key={o.value}
          title={o.label}
          mono={mono}
          subtitle={o.hint}
          subtitleLines={3}
          leading={o.leading}
          detail={o.aside}
          disabled={o.disabled}
          role="radio"
          checked={o.value === value}
          accessory={o.value === value ? 'check' : 'none'}
          onPress={() => { haptic('select'); onChange(o.value) }}
        />
      ))}
    </ListSection>
  ))
}

export interface SelectProps<V extends string> extends Omit<FieldProps, 'children' | 'label'> {
  /** What is chosen: above the field, the sheet's title and the field's name. */
  label: string
  /** The label is already on screen: it only names the field and the sheet. */
  labelHidden?: boolean
  options: ReadonlyArray<SelectOption<V>>
  value: V | null | undefined
  onChange: (value: V) => void
  /** What the field shows while nothing is chosen. */
  placeholder?: string
  /** The choices are code: branches, paths. */
  mono?: boolean
  /** A search over a long list, and its name. */
  search?: string
  /** A quiet line under the options. */
  footer?: string
  disabled?: boolean
}

/** The one choice from a list (the desktop's `UiSelect`): a field that opens its options in a sheet. */
export function Select<V extends string>({ label, labelHidden, options, value, onChange, placeholder, mono, search, footer, disabled, ...field }: SelectProps<V>) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const box = useBox({ focused: open, invalid: !!field.error, disabled })
  const current = options.find(o => o.value === value)
  const q = search ? query.trim().toLowerCase() : ''
  const shown = q ? options.filter(o => o.label.toLowerCase().includes(q) || o.hint?.toLowerCase().includes(q)) : options
  const close = () => { setOpen(false); setQuery('') }
  return (
    <Field {...field} label={labelHidden ? undefined : label}>
      <Pressable
        onPress={() => { haptic('select'); setOpen(true) }}
        disabled={disabled}
        accessibilityRole="combobox"
        accessibilityLabel={label}
        accessibilityValue={{ text: current?.label ?? placeholder ?? '' }}
        accessibilityState={{ disabled: !!disabled, expanded: open }}
      >
        <View style={box}>
          {current?.leading}
          <Text variant={mono ? 'code' : 'bodySm'} tone={current ? 'fg' : 'subtle'} numberOfLines={1} style={s.value}>{current?.label ?? placeholder ?? ''}</Text>
          <ChevronDown size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
        </View>
      </Pressable>
      <Sheet visible={open} onClose={close} title={label}>
        {search ? <SearchField value={query} onChangeText={setQuery} label={search} mono={mono} style={s.search} /> : null}
        {shown.length
          ? (
              <View accessibilityRole="radiogroup" accessibilityLabel={label}>
                <OptionRows options={shown} value={value} mono={mono} footer={footer} onChange={(v) => { onChange(v); close() }} />
              </View>
            )
          : <Text variant="bodySm" tone="subtle" style={s.none} accessibilityLiveRegion="polite">{tr('shell.menu.noMatches')}</Text>}
      </Sheet>
    </Field>
  )
}

const useStyles = makeStyles(() => ({
  value: { flex: 1, minWidth: 0, paddingVertical: 11 - line.box },
  search: { marginBottom: 8 },
  none: { minHeight: height.row, paddingVertical: 11 },
}))

import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { Check } from 'lucide-react-native'
import { makeStyles, paletteFor, SCHEMES, space, useTheme, type ColorScheme } from '@/theme'
import { Segmented, Text, haptic } from '@/ui'

/**
 * The colour scheme as small previews of the workspace (the desktop's swatches): each tile is painted
 * in its own scheme, in the theme you are using, so you see what you would get before you pick it.
 * Browsing a group leaves the selected scheme alone until a swatch is tapped.
 */
export function SchemePicker({ value, onChange }: { value: ColorScheme; onChange: (scheme: ColorScheme) => void }) {
  const s = useStyles()
  const t = useTheme()
  const [group, setGroup] = useState<'solid' | 'gradient'>(() =>
    SCHEMES.find(o => o.value === value)?.gradient ? 'gradient' : 'solid')
  const options = SCHEMES.filter(o => o.gradient === (group === 'gradient'))
  return (
    <View style={s.picker}>
      <Segmented<'solid' | 'gradient'> label="Scheme style" value={group} onChange={setGroup}
        options={[{ value: 'solid', label: 'Solid' }, { value: 'gradient', label: 'Gradient' }]} />
      <View style={s.grid} accessibilityRole="radiogroup" accessibilityLabel="Color scheme">
        {options.map((o) => {
          const { colors: c, paint } = paletteFor(o.value, t.scheme)
          const on = o.value === value
          return (
            <Pressable
              key={o.value}
              onPress={() => { if (!on) { haptic('select'); onChange(o.value) } }}
              accessibilityRole="radio"
              accessibilityLabel={o.label}
              aria-checked={on}
              style={[s.cell, o.gradient && s.wide]}
            >
              <View style={[s.preview, { backgroundColor: c.bgCanvas, backgroundImage: paint.island, borderColor: on ? t.colors.accentInk : t.colors.line }, on && s.previewOn]}>
                <View style={[s.rail, { backgroundColor: c.bgApp, backgroundImage: paint.ground, borderRightColor: c.lineSoft }]} />
                <View style={s.lines}>
                  <View style={[s.line, { backgroundColor: c.fgFaint, width: '78%' }]} />
                  <View style={[s.line, { backgroundColor: c.fgFaint, width: '50%' }]} />
                </View>
                <View style={[s.accent, o.gradient && s.fill, { backgroundColor: c.accent, backgroundImage: paint.accent }]}>
                  {on ? <Check size={11} strokeWidth={3} color={c.accentFg} /> : null}
                </View>
              </View>
              <Text variant="micro" tone={on ? 'fg' : 'subtle'} numberOfLines={1} maxFontSizeMultiplier={1.2}>{o.label}</Text>
            </Pressable>
          )
        })}
      </View>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  picker: { gap: space[3] },
  wide: { width: '31.5%' },
  fill: { width: '34%', borderRadius: t.radius.xs },
  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: space[3] },
  cell: { width: '18.4%', alignItems: 'center', gap: 6 },
  preview: {
    width: '100%',
    height: 48,
    flexDirection: 'row',
    overflow: 'hidden',
    borderWidth: 1,
    borderRadius: t.radius.md,
    borderCurve: 'continuous',
  },
  previewOn: { borderWidth: 2 },
  rail: { width: '26%', height: '100%', borderRightWidth: 1 },
  lines: { flex: 1, paddingTop: 8, paddingLeft: 6, gap: 4 },
  line: { height: 3, borderRadius: 2, opacity: 0.7 },
  accent: { position: 'absolute', right: 5, bottom: 5, width: 14, height: 14, borderRadius: 7, alignItems: 'center', justifyContent: 'center' },
}))

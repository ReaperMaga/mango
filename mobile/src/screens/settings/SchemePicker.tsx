import { Pressable, View } from 'react-native'
import { makeStyles, paletteFor, SCHEMES, space, useTheme, type ColorScheme } from '@/theme'
import { Text, haptic } from '@/ui'

const GROUPS = [
  { id: 'solid', label: 'Solid', options: SCHEMES.filter(o => !o.gradient) },
  { id: 'gradient', label: 'Gradient', options: SCHEMES.filter(o => o.gradient) },
]

/**
 * The colour schemes as small windows with their names, solid ones and gradients under their own heading (the
 * desktop's `SettingsSchemePicker`). Each is painted in its own scheme, in the theme you are using: the window,
 * the sheet on it, a line of text and an accent button. A gradient's wash is drawn stronger than the app has it,
 * so that it shows at this size.
 */
export function SchemePicker({ value, onChange }: { value: ColorScheme; onChange: (scheme: ColorScheme) => void }) {
  const s = useStyles()
  const t = useTheme()
  return (
    <View style={s.picker} accessibilityRole="radiogroup" accessibilityLabel="Color scheme">
      {GROUPS.map(g => (
        <View key={g.id} style={s.group}>
          <Text variant="bodySm" tone="muted" accessibilityRole="header">{g.label}</Text>
          <View style={s.grid}>
            {g.options.map((o) => {
              const { colors: c, paint } = paletteFor(o.value, t.scheme)
              const on = o.value === value
              return (
                <Pressable
                  key={o.value}
                  onPress={() => { if (!on) { haptic('select'); onChange(o.value) } }}
                  accessibilityRole="radio"
                  accessibilityLabel={o.label}
                  aria-checked={on}
                  style={s.cell}
                >
                  <View style={[s.frame, on && s.frameOn]}>
                    <View style={[s.window, { backgroundColor: c.bgApp, backgroundImage: paint.swatchApp }]}>
                      <View style={[s.sheet, { backgroundColor: c.bgCanvas, backgroundImage: paint.swatchSheet, borderColor: c.line }]}>
                        <View style={[s.line, { backgroundColor: c.fgMuted }]} />
                        <View style={[s.accent, { backgroundColor: c.accent, backgroundImage: paint.accent }]} />
                      </View>
                    </View>
                  </View>
                  <Text variant={on ? 'captionStrong' : 'caption'} tone={on ? 'fg' : 'muted'} numberOfLines={1} maxFontSizeMultiplier={1.2} style={s.name}>{o.label}</Text>
                </Pressable>
              )
            })}
          </View>
        </View>
      ))}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  picker: { gap: space[4] },
  group: { gap: space[2] },
  // Five to a line; the cells' own padding is the gap, so a short last line keeps its columns.
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -space[1], rowGap: space[3] },
  cell: { width: '20%', paddingHorizontal: space[1], gap: 6 },
  // The frame and the ring are in the page's colours; only the window inside is painted in the swatch's scheme.
  frame: { borderWidth: 1, borderColor: t.colors.line, borderRadius: t.radius.sm },
  frameOn: { outlineWidth: 2, outlineOffset: 2, outlineStyle: 'solid', outlineColor: t.colors.accent },
  window: { height: 48, overflow: 'hidden', borderRadius: Math.max(0, t.radius.sm - 1) },
  sheet: { position: 'absolute', top: 6, right: 0, bottom: 0, left: '25%', borderTopWidth: 1, borderLeftWidth: 1, borderTopLeftRadius: t.radius.sm },
  line: { position: 'absolute', top: 8, left: 8, width: '45%', height: 3, borderRadius: t.radius.xs },
  accent: { position: 'absolute', right: 6, bottom: 6, width: 20, height: 10, borderRadius: t.radius.xs },
  name: { textAlign: 'center' },
}))

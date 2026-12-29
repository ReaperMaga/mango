import { View } from 'react-native'
import { Ellipsis } from 'lucide-react-native'
import type { Need } from '~/slices/view'
import { Attached } from '@/run/step/parts'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, edge, icon, IconButton, ListRow, ListSection, RipenessDot, Text } from '@/ui'
import { SaidText } from './parts'
import type { SliceView } from './useSliceView'

/** What needs the person, one after the other: what happened, in a sentence, its next step, and the rest in a sheet. */
export function SliceNeeds({ v, needs, titled = true }: { v: SliceView; needs: readonly Need[]; /** False on the slice's own page. */ titled?: boolean }) {
  const { t } = v.words
  if (!needs.length) return null
  // The one filled button of the page, unless something is written: sending that is the next step then.
  const lead = v.next === 'need' && !v.page.text.trim() ? needs.find(n => !n.quiet)?.key : undefined
  const quiet = needs.every(n => n.quiet)
  return (
    <ListSection title={titled ? t(quiet ? 'slices.goesOn' : 'slices.needsYou') : undefined} tint={!quiet}>
      {needs.map(n => <Row key={n.key} v={v} need={n} titled={titled} lead={n.key === lead} />)}
    </ListSection>
  )
}

function Row({ v, need: n, titled, lead }: { v: SliceView; need: Need; titled: boolean; lead: boolean }) {
  const s = useStyles()
  const theme = useTheme()
  const { t, need, button } = v.words
  const { said, detail } = need(n, v.now)
  const [first, ...others] = n.buttons
  const rest = [...others, ...n.more].filter(b => b.does.do !== 'chat' || v.chat(b.does.who))
  const { slice } = n
  const title = titled ? n.title : undefined
  const dot = <RipenessDot status={n.quiet ? 'idle' : 'waiting'} />
  return (
    <View>
      {title
        ? <ListRow title={title} titleLines={3} strong leading={dot} accessibilityHint={slice ? t('m.slices.opens') : undefined} onPress={slice ? () => v.open(slice) : undefined} />
        : null}
      <View style={[s.body, title ? s.under : s.alone]}>
        {title ? null : <View style={[s.dot, { height: theme.type.bodySm.lineHeight }]}>{dot}</View>}
        <View style={s.text}>
          <SaidText said={said} tone={title ? 'muted' : 'fg'} />
          {detail ? <Text variant="caption" tone="subtle" selectable>{detail}</Text> : null}
          {n.pictures.length ? <Attached files={n.pictures} path={v.path} /> : null}
          {first || rest.length
            ? (
                <View style={s.buttons}>
                  {first
                    ? <Button size="sm" variant={lead ? 'primary' : 'secondary'} label={button(first)} accessibilityLabel={title ? `${button(first)}: ${title}` : undefined} disabled={v.sending} onPress={() => v.go(first.does)} />
                    : null}
                  {rest.length
                    ? <IconButton icon={Ellipsis} label={t('slices.moreFor', { title: n.title ?? v.run.title })} onPress={() => v.setSheet({ kind: 'more', title: n.title ?? t('slices.more'), buttons: rest })} />
                    : null}
                </View>
              )
            : null}
        </View>
      </View>
    </View>
  )
}

const useStyles = makeStyles(() => ({
  body: { flexDirection: 'row', gap: edge.text - edge.start - icon.size, paddingRight: edge.start, paddingBottom: space[2] },
  under: { paddingLeft: edge.text },
  alone: { paddingLeft: edge.start, paddingTop: space[2] },
  dot: { width: icon.size, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0, gap: space[1] },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[1], paddingTop: space[1] },
}))

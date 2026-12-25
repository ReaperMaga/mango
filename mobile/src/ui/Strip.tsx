import type { ReactNode } from 'react'
import { View, type StyleProp, type ViewStyle } from 'react-native'
import { makeStyles, space } from '@/theme'
import { Text } from './Text'
import { edge, height, line, useListInset } from './metrics'

export interface StripProps {
  /** What it waits for, in a few words: "Allow this command?". */
  title: string
  /** One quiet line about it: the command, the reason. */
  detail?: string
  /** The detail is a command or a path. */
  detailMono?: boolean
  /** A ripeness dot or an icon before the title. */
  leading?: ReactNode
  /** Its buttons, the next one last. They stand at the end, and under the text when there is no room. */
  children?: ReactNode
  style?: StyleProp<ViewStyle>
}

/** What a chat waits for, as one line with its buttons (the desktop's `m-strip`): an approval, a question, a plan, a pause. */
export function Strip({ title, detail, detailMono, leading, children, style }: StripProps) {
  const s = useStyles()
  const listInset = useListInset()
  return (
    <View style={[s.strip, listInset, style]} accessibilityLiveRegion="polite">
      <View style={s.what}>
        {leading ? <View style={s.leading}>{leading}</View> : null}
        <View style={s.text}>
          <Text variant="bodySm">{title}</Text>
          {detail ? <Text variant={detailMono ? 'mono' : 'caption'} tone="subtle" numberOfLines={3}>{detail}</Text> : null}
        </View>
      </View>
      {children ? <View style={s.buttons}>{children}</View> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  strip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: space[3],
    rowGap: space[2],
    minHeight: height.row2,
    paddingLeft: edge.start - line.box,
    paddingRight: 11,
    paddingVertical: 11,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
  what: { flexGrow: 1, flexShrink: 1, flexBasis: 200, flexDirection: 'row', gap: 10 },
  leading: { paddingTop: 2 },
  text: { flex: 1, minWidth: 0 },
  buttons: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', gap: space[2], marginLeft: 'auto' },
}))

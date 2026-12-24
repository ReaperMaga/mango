import type { ViewStyle } from 'react-native'
import { makeStyles } from '@/theme'
import { edge, height, line } from './metrics'

/**
 * The one field's box (the desktop's `m-box`): inset, a line, 6pt corners, 44pt high. Text fields, search and select
 * draw it. Focus and an error change the line's colour and nothing else.
 */
const useStyles = makeStyles(t => ({
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: height.row,
    paddingHorizontal: edge.start - 5,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
  focused: { borderColor: t.colors.focusRing },
  invalid: { borderColor: t.colors.ripeError },
  off: { opacity: 0.5 },
}))

export function useBox({ focused, invalid, disabled }: { focused?: boolean; invalid?: boolean; disabled?: boolean }): Array<ViewStyle | false> {
  const s = useStyles()
  return [s.box as ViewStyle, !!focused && (s.focused as ViewStyle), !!invalid && (s.invalid as ViewStyle), !!disabled && (s.off as ViewStyle)]
}

import { useEffect, useState } from 'react'
import { Dimensions, Keyboard, LayoutAnimation, Platform, type KeyboardEvent } from 'react-native'

/**
 * How much of the screen the keyboard covers, for a bottom sheet that must stay above it, on both
 * platforms. A Modal on iOS does not move for the keyboard, so the sheet rises itself, on the
 * keyboard's own curve; Android reports the keyboard once it is up (see `useAndroidKeyboard`).
 */
export function useSheetKeyboard(): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
    if (Platform.OS === 'ios') {
      const follow = (e: KeyboardEvent) => {
        // The keyboard's top, measured from the screen's bottom: 0 when it leaves or floats away.
        const next = Math.max(0, Dimensions.get('screen').height - e.endCoordinates.screenY)
        if (e.duration) {
          LayoutAnimation.configureNext({
            duration: e.duration,
            update: { duration: e.duration, type: LayoutAnimation.Types[e.easing] ?? LayoutAnimation.Types.keyboard },
          })
        }
        setHeight(next)
      }
      const subs = [
        Keyboard.addListener('keyboardWillChangeFrame', follow),
        Keyboard.addListener('keyboardWillHide', e => follow({ ...e, endCoordinates: { ...e.endCoordinates, screenY: Dimensions.get('screen').height } })),
      ]
      return () => subs.forEach(s => s.remove())
    }
    if (Platform.OS !== 'android') return
    const show = Keyboard.addListener('keyboardDidShow', e => setHeight(e.endCoordinates.height))
    const hide = Keyboard.addListener('keyboardDidHide', () => setHeight(0))
    return () => {
      show.remove()
      hide.remove()
    }
  }, [])
  return height
}

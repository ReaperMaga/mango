import { useEffect, useState } from 'react'
import { Keyboard, Platform } from 'react-native'

/**
 * How much of the screen the keyboard covers, on Android only (0 elsewhere). Android draws edge
 * to edge, so its window no longer shrinks for the keyboard: a screen or sheet that should stay
 * above it makes room itself. iOS keeps its own behaviour, untouched.
 */
export function useAndroidKeyboard(): number {
  const [height, setHeight] = useState(0)
  useEffect(() => {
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

import { useEffect, useState } from 'react'
import { Platform, TextInput } from 'react-native'

/** What had the focus: in a browser whatever it was (the button that opened this), on a phone a field being typed in. */
const holder = (): { focus: () => void } | null =>
  (Platform.OS === 'web'
    ? (globalThis as { document?: { activeElement?: { focus?: () => void } | null } }).document?.activeElement as { focus: () => void } | null ?? null
    : TextInput.State.currentlyFocusedInput() ?? null)

/** Gives the focus back to what had it before this was shown, once it is gone. */
export function useFocusBack() {
  // Read while it first renders: its own field takes the focus right after.
  const [before] = useState(holder)
  useEffect(() => () => { setTimeout(() => before?.focus?.(), 0) }, [before])
}

import { useLayoutEffect, useRef } from 'react'

/** Another button may just have come under the finger: a double tap on "Start building" must do nothing else. */
export const SETTLE_MS = 700

/** Whether a press at `now` was meant for what is there. `changed`: when that came; undefined: it has been there from the start. */
export const isSettled = (changed: number | undefined, now: number): boolean => changed === undefined || now - changed > SETTLE_MS

/** Lets a press through only when `shown` has been on the screen for a moment. */
export function useSettled(shown: string): (press: () => void) => () => void {
  const before = useRef(shown)
  const changed = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    if (before.current === shown) return
    before.current = shown
    changed.current = performance.now()
  }, [shown])
  return press => () => { if (isSettled(changed.current, performance.now())) press() }
}

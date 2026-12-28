/** The one AudioContext, for loops without a gap. Browsers allow few of them, so it is closed when nobody uses it. */

let context: AudioContext | null = null
let users = 0
let closing: ReturnType<typeof setTimeout> | undefined

export interface SharedAudio { context: AudioContext; release(): void }

export function useSharedAudio(): SharedAudio | null {
  clearTimeout(closing)
  try {
    context ??= new AudioContext()
  } catch {
    return null
  }
  const mine = context
  users++
  let released = false
  return {
    context: mine,
    release() {
      if (released) return
      released = true
      // The next sound of a list often comes right after.
      if (--users === 0) closing = setTimeout(() => {
        context = null
        void mine.close()
      }, 2000)
    },
  }
}

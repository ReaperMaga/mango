import { computed, ref } from 'vue'
import type { MangoPluginApi } from '../host.ts'
import { strings } from './strings.ts'

/** One capture at a time. Stop drains outstanding text, including the final partial segment. */
export function recording(voice: MangoPluginApi['voice'], receive: (s: string, dictating: boolean) => void, fail: (e: unknown) => void) {
  const active = ref(false)
  const pending = ref(false)
  const paused = ref(false)
  const seconds = ref(0)
  const dictating = ref(false)
  const microphone = ref(true)
  const desktop = ref(false)
  const elapsed = computed(() => Math.floor(seconds.value / 60) + ':' + String(seconds.value % 60).padStart(2, '0'))
  let session: Awaited<ReturnType<typeof voice.start>> | undefined
  let tick: ReturnType<typeof setInterval> | undefined
  let generation = 0

  function clear() {
    generation++
    clearInterval(tick)
    active.value = pending.value = paused.value = false
    session = undefined
  }

  async function start(short: boolean) {
    if (pending.value || active.value) return
    const id = ++generation
    pending.value = true
    seconds.value = 0
    dictating.value = short
    try {
      const recording = await voice.start({
        microphone: short || microphone.value,
        desktop: !short && desktop.value,
        onText(text,source) {
          if (id !== generation || !text.trim()) return
          const label = source === 'mic' ? strings.audio.from.mic : strings.audio.from.desktop
          receive(short ? text : '[' + elapsed.value + ' · ' + label + '] ' + text, short)
        },
        onError(message) {
          if (id !== generation) return
          clear()
          fail(message)
        },
      })
      if (id !== generation) return await recording.stop()
      session = recording
      active.value = true
      pending.value = false
      tick = setInterval(() => { if (!paused.value) seconds.value++ }, 1000)
    } catch (e) {
      if (id !== generation) return
      clear()
      fail(e)
    }
  }

  async function control(stop: boolean) {
    if (!session || pending.value) return
    const id = generation
    pending.value = true
    try {
      if (stop) await session.stop()
      else if (paused.value) await session.resume()
      else await session.pause()
      if (id === generation && !stop) paused.value = !paused.value
    } catch (e) {
      if (id === generation) fail(e)
    } finally {
      if (id === generation) {
        pending.value = false
        if (stop) clear()
      }
    }
  }

  function dispose() {
    const current = session
    clear()
    void current?.stop().catch(() => {})
  }
  return { active, pending, paused, dictating, microphone, desktop, elapsed, start, control, dispose }
}

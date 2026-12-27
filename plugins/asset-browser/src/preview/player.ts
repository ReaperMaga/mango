import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { useHost } from '../ui/host.ts'
import { keep } from '../ui/keep.ts'
import type { PreviewFile } from './file.ts'
import { useSharedAudio, type SharedAudio } from './sound.ts'

/** Decoded, a sound takes about 20 MB a minute: longer ones loop in the element, with its small gap. */
const GAPLESS_SECONDS = 180

export interface Player {
  readonly playing: Ref<boolean>
  readonly time: Ref<number>
  readonly duration: Ref<number>
  readonly loop: Ref<boolean>
  readonly volume: Ref<number>
  readonly muted: Ref<boolean>
  /** Start when a file is selected. */
  readonly auto: Ref<boolean>
  toggle(): void
  play(): void
  pause(): void
  seek(time: number): void
  /** While the position is dragged it is silent. */
  hold(): void
  release(): void
  /** Another file is in the element now. */
  opened(file: PreviewFile, duration: number): void
}

/**
 * Plays what is in an `<audio>` or `<video>`. With `gapless`, a looped sound goes on through Web Audio once it is
 * decoded: the element leaves a gap at every turn, which is what someone checking a loop listens for.
 */
export function usePlayer(media: Ref<HTMLMediaElement | null>, opts: { gapless: boolean }): Player {
  const host = useHost()
  const playing = ref(false)
  const time = ref(0)
  const duration = ref(0)
  const muted = ref(false)
  const loop = keep(host, 'preview.loop', false)
  const auto = keep(host, 'preview.auto', false)
  const volume = keep(host, 'preview.volume', 1, v => typeof v === 'number' && v >= 0 && v <= 1)

  let file: PreviewFile | null = null
  let shared: SharedAudio | null = null
  let buffer: AudioBuffer | null = null
  let decoding = false
  let node: { source: AudioBufferSourceNode; gain: GainNode; from: number; at: number } | null = null
  let frame = 0
  let held = false

  const loudness = () => (muted.value ? 0 : volume.value)

  function position(): number {
    if (!node || !shared) return media.value?.currentTime ?? 0
    const t = node.at + (shared.context.currentTime - node.from)
    return node.source.loop && buffer ? t % buffer.duration : Math.min(t, duration.value)
  }
  function tick() {
    time.value = position()
    frame = playing.value ? requestAnimationFrame(tick) : 0
  }

  function dropNode() {
    if (!node) return
    node.source.onended = null
    node.source.stop()
    node.source.disconnect()
    node.gain.disconnect()
    node = null
  }
  function startNode(at: number) {
    dropNode()
    const { context } = shared!
    void context.resume()
    const source = context.createBufferSource()
    const gain = context.createGain()
    source.buffer = buffer
    source.loop = true
    gain.gain.value = loudness()
    source.connect(gain).connect(context.destination)
    const offset = at % buffer!.duration
    source.start(0, offset)
    source.onended = () => { dropNode(); time.value = duration.value; playing.value = false }
    node = { source, gain, from: context.currentTime, at: offset }
  }

  /** Decodes for a loop without a gap, and goes over to it when it is ready. */
  async function decode() {
    const of = file
    if (!opts.gapless || !of || buffer || decoding || !loop.value || !(duration.value <= GAPLESS_SECONDS)) return
    decoding = true
    shared ??= useSharedAudio()
    try {
      const decoded = await shared?.context.decodeAudioData(await of.blob.arrayBuffer())
      if (!decoded || of !== file || of.signal.aborted) return
      buffer = decoded
      if (playing.value && loop.value && !held) {
        const at = position()
        media.value?.pause()
        startNode(at)
      }
    } catch {
      // The element plays it all the same.
    } finally {
      decoding = false
      if (of !== file) void decode()
    }
  }

  function start() {
    const el = media.value
    if (!el || !file) return
    if (loop.value && buffer) return startNode(time.value)
    el.loop = loop.value
    el.play().catch((e: unknown) => {
      // Stopped before it began, or the browser wants a click first.
      if (!node && el.paused) playing.value = false
      if (!(e instanceof DOMException)) host.log('Could not play', e)
    })
  }
  function play() {
    if (playing.value || !file || file.signal.aborted) return
    if (time.value >= duration.value) seek(0)
    playing.value = true
    start()
    cancelAnimationFrame(frame)
    tick()
  }
  function pause() {
    if (!playing.value) return
    time.value = position()
    playing.value = false
    halt()
  }
  /** Silent, wherever the sound comes from, with the element at the same place. */
  function halt() {
    if (node && media.value) media.value.currentTime = time.value
    dropNode()
    media.value?.pause()
    cancelAnimationFrame(frame)
  }
  function seek(to: number) {
    time.value = Math.min(Math.max(0, to), duration.value)
    if (media.value) media.value.currentTime = time.value
    if (node) startNode(time.value)
  }
  function hold() {
    held = true
    if (playing.value) halt()
  }
  function release() {
    if (!held) return
    held = false
    if (!playing.value) return
    if (time.value >= duration.value && !loop.value) { playing.value = false; return }
    start()
    tick()
  }

  function opened(next: PreviewFile, seconds: number) {
    pause()
    held = false
    file = next
    buffer = null
    duration.value = Number.isFinite(seconds) ? seconds : 0
    time.value = 0
    if (media.value) media.value.volume = loudness()
    next.signal.addEventListener('abort', pause, { once: true })
    void decode()
  }

  watch(loop, (on) => {
    if (media.value) media.value.loop = on
    if (node) node.source.loop = on
    if (on) void decode()
  })
  watch([volume, muted], () => {
    if (media.value) media.value.volume = loudness()
    if (node) node.gain.gain.value = loudness()
  })

  function onEnded() {
    if (node || held) return
    time.value = duration.value
    playing.value = false
  }
  watch(media, (el, old) => {
    old?.removeEventListener('ended', onEnded)
    el?.addEventListener('ended', onEnded)
  }, { immediate: true, flush: 'post' })

  onBeforeUnmount(() => {
    pause()
    dropNode()
    cancelAnimationFrame(frame)
    shared?.release()
    file = null
  })

  return { playing, time, duration, loop, volume, muted, auto, play, pause, toggle: () => (playing.value ? pause() : play()), seek, hold, release, opened }
}

/** Space on the preview plays; a control that has the focus keeps its own Space. */
export function isPlayKey(e: KeyboardEvent): boolean {
  if (e.key !== ' ' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return false
  return !(e.target as HTMLElement).closest('button, input, [role="menu"]')
}

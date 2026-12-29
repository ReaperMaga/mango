import { useVoice } from '~/stores/voice'
import { t } from '~/i18n'
import { captureMic, micMeter } from '~/utils/microphone'
import { dictationBuffer } from '~/utils/dictation'

export type DictationPhase = 'idle' | 'starting' | 'recording' | 'transcribing'

const MAX_SECONDS = 5 * 60
const TARGET_RATE = 16_000
const LIVE_EVERY_MS = 1500

export function micError(e: unknown): string {
  const name = e instanceof DOMException ? e.name : ''
  if (name === 'NotAllowedError' || name === 'SecurityError') return t('chat.dictation.notAllowed')
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return t('chat.dictation.notFound')
  if (name === 'NotReadableError') return t('chat.dictation.inUse')
  if (!navigator.mediaDevices?.getUserMedia) return t('chat.dictation.unsupported')
  return t('chat.dictation.failed', { error: e instanceof Error ? e.message : String(e) })
}

type Recording = ReturnType<typeof dictationBuffer>

/** A partial transcript is editable, but must never trigger automatic sending. */
export function useDictation(onText: (text: string, complete: boolean) => void, onLive: (text: string | null) => void) {
  const voice = useVoice()
  const phase = ref<DictationPhase>('idle')
  const level = ref(0)
  const seconds = ref(0)
  const error = ref<string | null>(null)

  let mic: ReturnType<typeof captureMic> | undefined
  let recording: Recording | undefined
  let ticker: ReturnType<typeof setInterval> | undefined
  let liveTimer: ReturnType<typeof setTimeout> | undefined

  async function start() {
    if (phase.value !== 'idle') return
    error.value = null
    seconds.value = 0
    phase.value = 'starting'
    const { model, language } = voice
    const meter = micMeter(value => { level.value = value })
    const input = captureMic(voice.micId, (data, rate) => {
      if (!recording) {
        const buffer = dictationBuffer(rate, language, async (frames, lang) => {
          const pcm = await toPcm16(frames, rate)
          if (recording !== buffer) throw new DOMException('Cancelled', 'AbortError')
          return voice.transcribe(pcm, lang, model)
        })
        recording = buffer
      }
      recording.push(data)
      meter(data, rate)
    }, () => void stop(t('chat.dictation.interrupted')))
    mic = input

    async function preview() {
      try {
        await recording?.preview(onLive)
        if (mic === input) error.value = null
      } catch (e) {
        if (mic === input) error.value = e instanceof Error ? e.message : String(e)
      }
      if (mic === input) liveTimer = setTimeout(preview, LIVE_EVERY_MS)
    }

    try {
      await input.ready
      if (mic !== input) return
      const startedAt = performance.now()
      ticker = setInterval(() => {
        seconds.value = Math.floor((performance.now() - startedAt) / 1000)
        if (seconds.value >= MAX_SECONDS) void stop()
      }, 250)
      phase.value = 'recording'
      liveTimer = setTimeout(preview, LIVE_EVERY_MS)
    } catch (e) {
      if (mic === input) {
        cancel()
        error.value = micError(e)
      }
    }
  }

  function release() {
    clearTimeout(liveTimer)
    clearInterval(ticker)
    mic?.close()
    mic = undefined
    level.value = 0
  }

  function cancel() {
    release()
    recording?.cancel()
    recording = undefined
    onLive(null)
    phase.value = 'idle'
  }

  async function stop(problem?: string) {
    if (problem) error.value = problem
    if (phase.value === 'starting') { cancel(); return }
    if (phase.value !== 'recording') return
    release()
    const buffer = recording
    if (!buffer) { cancel(); return }
    phase.value = 'transcribing'
    let text: string
    try {
      text = await buffer.finish()
    } catch (e) {
      if (recording !== buffer) return
      problem = e instanceof Error ? e.message : String(e)
      text = buffer.partial
    }
    if (recording !== buffer) return
    recording = undefined
    phase.value = 'idle'
    onLive(null)
    error.value = problem ?? null
    if (text) onText(text, problem === undefined)
  }

  function toggle() {
    if (phase.value === 'recording' || phase.value === 'starting') void stop()
    else if (phase.value === 'idle') void start()
  }

  onBeforeUnmount(cancel)

  return { phase, level, seconds, error, start, stop, cancel, toggle }
}

/** Joins the captured chunks and resamples them to 16 kHz 16-bit PCM. */
export async function toPcm16(chunks: Float32Array[], rate: number): Promise<Int16Array> {
  const length = chunks.reduce((n, c) => n + c.length, 0)
  if (!length) return new Int16Array(0)
  const joined = new Float32Array(length)
  let at = 0
  for (const c of chunks) { joined.set(c, at); at += c.length }

  let mono = joined
  if (rate !== TARGET_RATE) {
    const frames = Math.ceil(length * TARGET_RATE / rate)
    const offline = new OfflineAudioContext(1, frames, TARGET_RATE)
    const buf = offline.createBuffer(1, length, rate)
    buf.copyToChannel(joined, 0)
    const src = offline.createBufferSource()
    src.buffer = buf
    src.connect(offline.destination)
    src.start()
    mono = (await offline.startRendering()).getChannelData(0)
  }
  const out = new Int16Array(mono.length)
  for (let i = 0; i < mono.length; i++) {
    const s = Math.max(-1, Math.min(1, mono[i]!))
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff
  }
  return out
}

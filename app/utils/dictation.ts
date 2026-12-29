import { voiceChunks, type VoiceSegment } from './voiceChunks.ts'

type Transcribe = (frames: Float32Array[], language: string | null, signal: AbortSignal) => Promise<{ text: string, language: string | null }>

const join = (a: string, b: string) => [a, b].filter(Boolean).join(' ')

/** One recording. Only the unfinished phrase is revised. Stopping waits for
 * the live pass and reuses it if no more speech arrived. */
export function dictationBuffer(rate: number, language: string | null, transcribe: Transcribe) {
  const pending: VoiceSegment[] = []
  const audio = voiceChunks(rate, segment => pending.push(segment))
  let committed = ''
  let last: { segment: VoiceSegment, speechEnd: number, text: string } | undefined
  let running: Promise<void> | undefined
  let active: { segment: VoiceSegment, speechEnd: number, controller: AbortController } | undefined
  let closing = false
  let cancelled = false

  async function read(segment: VoiceSegment) {
    const { speechEnd, samples, frames } = segment
    if (last?.segment === segment && last.speechEnd === speechEnd) return last.text
    // Capture the boundary before awaiting resampling or inference. New frames
    // may arrive and even seal the segment while this snapshot is running.
    const controller = new AbortController()
    active = { segment, speechEnd, controller }
    try {
      const result = await transcribe(frames.slice(), language, controller.signal)
      // Whisper's guess from a very short clip is unreliable.
      if (!language && samples >= rate * 3) language = result.language
      const text = result.text.trim()
      last = { segment, speechEnd, text }
      return text
    } finally {
      active = undefined
    }
  }

  async function drain() {
    while (!cancelled && pending.length) {
      const text = await read(pending[0]!)
      committed = join(committed, text)
      pending.shift()
      last = undefined
    }
  }

  async function update(show: (text: string) => void) {
    await drain()
    if (cancelled || closing) return
    const current = audio.current
    const tail = current.speechEnd && current.samples >= rate * 0.8 ? await read(current) : ''
    if (!cancelled && !closing) show(join(committed, tail))
  }

  function preview(show: (text: string) => void) {
    if (closing || cancelled || running) return running
    running = update(show).finally(() => { running = undefined })
    return running
  }

  async function finish() {
    closing = true
    // Stop decoding a superseded snapshot. A pause or speech in a different
    // segment does not invalidate this one, so let that result finish.
    if (active && active.segment.speechEnd !== active.speechEnd) active.controller.abort()
    audio.flush()
    // A failed preview has already been reported and its audio is still
    // queued. Give the final pass a chance to recover it.
    await running?.catch(() => {})
    await drain()
    return committed
  }

  return {
    push: audio.push, preview, finish,
    get hasNewSpeech() {
      const current = audio.current
      return !!pending.length || (current.samples >= rate * 0.8 && current.speechEnd > 0 &&
        (last?.segment !== current || last.speechEnd !== current.speechEnd))
    },
    get paused() {
      return !!pending.length || audio.current.samples - audio.current.speechEnd >= rate * 0.3
    },
    cancel() { cancelled = true; active?.controller.abort() },
    get partial() { return join(committed, last?.text ?? '') },
  }
}

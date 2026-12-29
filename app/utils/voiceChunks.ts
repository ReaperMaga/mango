export interface VoiceSegment {
  frames: Float32Array[]
  samples: number
  speechEnd: number
}

const empty = (): VoiceSegment => ({ frames: [], samples: 0, speechEnd: 0 })

/** Cut at a pause, even if an earlier transcription is still running. Cap
 * uninterrupted speech to fit one Whisper window. */
export function voiceChunks(rate: number, submit: (segment: VoiceSegment) => void) {
  let segment = empty()

  function flush() {
    const data = segment
    segment = empty()
    if (data.speechEnd && data.samples >= rate * 0.2) submit(data)
  }

  function push(data: Float32Array) {
    segment.frames.push(data)
    segment.samples += data.length
    let energy = 0
    for (const x of data) energy += x * x
    if (energy > data.length * 0.004 ** 2) segment.speechEnd = segment.samples
    const silence = segment.samples - segment.speechEnd
    if (segment.samples >= rate * 24 || (segment.samples >= rate * 6 && silence >= rate * 0.4)) flush()
  }
  return { push, flush, get current() { return segment } }
}

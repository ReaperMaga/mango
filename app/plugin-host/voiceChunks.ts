/** Prefer cutting at a pause, cap uninterrupted speech to fit one Whisper window.
 * Never accumulate a meeting's worth of audio while waiting for the model. */
export function voiceChunks(rate: number, submit: (chunks: Float32Array[]) => void) {
  let chunks: Float32Array[] = []
  let length = 0
  let silence = 0
  let speech = false

  function flush() {
    const data = chunks
    const send = speech && length >= rate * 0.2
    chunks = []
    length = silence = 0
    speech = false
    if (send) submit(data)
  }

  function push(data: Float32Array) {
    chunks.push(data)
    length += data.length
    let energy = 0
    for (const x of data) energy += x * x
    if (energy > data.length * 0.005 ** 2) {
      speech = true
      silence = 0
    } else silence += data.length
    if (length >= rate * 24 || (length >= rate * 6 && silence >= rate * 0.4)) flush()
  }
  return { push, flush }
}

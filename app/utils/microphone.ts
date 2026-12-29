/** Capture shared by dictation, the settings meter and plugin recordings. */
const TAP = `
class MangoTap extends AudioWorkletProcessor {
  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (ch) {
      const copy = ch.slice()
      this.port.postMessage(copy, [copy.buffer])
    }
    return true
  }
}
registerProcessor('mango-tap', MangoTap)
`
let tapUrl: string | undefined

export function micConstraints(platform: string): MediaTrackConstraints {
  // On macOS WebKit's echo cancellation selects VoiceProcessingIO, which can
  // attenuate the built-in mic for other apps. https://bugs.webkit.org/show_bug.cgi?id=294623
  const processing = !/Mac/.test(platform)
  return { channelCount: 1, echoCancellation: processing, noiseSuppression: processing, autoGainControl: processing }
}

/** Close is available even while the system is asking for permission. Each
 * request owns its own resources, including a stream granted after close. */
export function captureMic(
  deviceId: string | null,
  samples: (data: Float32Array, rate: number) => void,
  disconnected: () => void,
) {
  let closed = false
  let stream: MediaStream | undefined
  let ctx: AudioContext | undefined
  let tap: AudioWorkletNode | undefined
  let watchdog: ReturnType<typeof setInterval> | undefined

  function close() {
    if (closed) return
    closed = true
    clearInterval(watchdog)
    for (const track of stream?.getTracks() ?? []) {
      track.onended = null
      track.stop()
    }
    if (tap) {
      tap.onprocessorerror = null
      tap.port.onmessage = null
      tap.port.close()
      tap.disconnect()
    }
    void ctx?.close().catch(() => {})
  }

  function lost() {
    if (closed) return
    close()
    disconnected()
  }

  async function start() {
    const base = micConstraints(navigator.platform)
    if (deviceId) {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { ...base, deviceId: { exact: deviceId } } })
      } catch (e) {
        if (closed || !(e instanceof DOMException) || !['OverconstrainedError', 'NotFoundError'].includes(e.name)) throw e
      }
    }
    stream ??= await navigator.mediaDevices.getUserMedia({ audio: base })
    if (closed) {
      stream.getTracks().forEach(track => track.stop())
      return
    }
    const input = stream.getAudioTracks()[0]
    if (!input || input.readyState === 'ended') return lost()
    input.onended = lost
    ctx = new AudioContext()
    const rate = ctx.sampleRate
    // A suspended context or a muted device can stop supplying audio without
    // ending the track. Actual silence still produces frames and is fine.
    let lastFrame = performance.now()
    watchdog = setInterval(() => {
      if (performance.now() - lastFrame > 5000) lost()
    }, 1000)
    tapUrl ??= URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }))
    await ctx.audioWorklet.addModule(tapUrl)
    if (closed) return
    tap = new AudioWorkletNode(ctx, 'mango-tap')
    tap.onprocessorerror = lost
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => {
      if (closed || input.muted) return
      lastFrame = performance.now()
      samples(e.data, rate)
    }
    ctx.createMediaStreamSource(stream).connect(tap)
    await ctx.resume()
  }

  return { close, ready: start().catch(e => { close(); throw e }) }
}

/** Measure every frame, but redraw the meter only 30 times a second. */
export function micMeter(draw: (level: number) => void) {
  let energy = 0
  let samples = 0
  let level = 0
  return (data: Float32Array, rate: number) => {
    for (const x of data) energy += x * x
    samples += data.length
    if (samples < rate / 30) return
    const target = Math.min(1, Math.sqrt(energy / samples) * 6)
    level = target > level ? target : level * 0.8 + target * 0.2
    energy = samples = 0
    draw(level)
  }
}

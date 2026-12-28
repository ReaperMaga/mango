import { call, isTauri } from '~/composables/useBackend'
import { TAP, micError, openMic, toPcm16 } from '~/composables/useDictation'
import { t } from '~/i18n'
import { useVoice } from '~/stores/voice'
import type { DisposableScope } from './scope'
import type { PluginRecording, PluginVoiceApi } from './types'
import { openDialog } from './uiState'
import { voiceChunks } from './voiceChunks'

type Source = 'mic' | 'desktop'
type Options = Parameters<PluginVoiceApi['start']>[0]
type Close = () => Promise<void>
const message = (e: unknown) => e instanceof Error ? e.message : String(e)
const cancelled = () => new DOMException('Cancelled', 'AbortError')

/** Stop releases devices immediately. Previously captured segments finish in order. */
async function capture(scope: DisposableScope, { microphone, desktop, onText, onError }: Options): Promise<PluginRecording> {
  const voice = useVoice()
  const language = voice.language
  const devices = new Set<Close>()
  let ending = false
  let failed = false
  let active = false
  let pending = 0
  let queue = Promise.resolve()
  let closing: Promise<void> | undefined
  let generation = 0

  function fail(e: unknown) {
    if (failed || scope.disposed) return
    failed = true
    void stop().catch(() => {})
    onError(message(e))
  }

  function track(source: Source, rate: number) {
    return voiceChunks(rate, data => {
      if (failed || scope.disposed) return
      if (pending >= 6) { fail(t('plugins.assistant.slow')); return }
      pending++
      queue = queue.then(async () => {
        if (failed || scope.disposed) return
        const pcm = await toPcm16(data, rate)
        const { text } = await voice.transcribe(pcm, language)
        if (!failed && !scope.disposed && text.trim()) onText(text.trim(), source)
      }).catch(fail).finally(() => { pending-- })
    })
  }

  async function startMic(mine: number) {
    const stream = await openMic(voice.micId).catch(e => { throw new Error(micError(e)) })
    const release = () => stream.getTracks().forEach(track => track.stop())
    if (mine !== generation) { release(); throw cancelled() }
    let ctx: AudioContext
    try { ctx = new AudioContext() } catch (e) { release(); throw e }
    const audio = track('mic', ctx.sampleRate)
    let tap: AudioWorkletNode | undefined
    devices.add(async () => {
      release()
      if (tap) { tap.port.close(); tap.disconnect() }
      audio.flush()
      await ctx.close()
    })
    for (const input of stream.getAudioTracks()) input.onended = () => {
      if (mine === generation) fail(t('plugins.assistant.disconnected'))
    }
    const url = URL.createObjectURL(new Blob([TAP], { type: 'text/javascript' }))
    try { await ctx.audioWorklet.addModule(url) } finally { URL.revokeObjectURL(url) }
    if (mine !== generation) throw cancelled()
    tap = new AudioWorkletNode(ctx, 'mango-tap')
    tap.onprocessorerror = () => { if (mine === generation) fail(t('plugins.assistant.disconnected')) }
    tap.port.onmessage = (e: MessageEvent<Float32Array>) => { if (mine === generation) audio.push(e.data) }
    ctx.createMediaStreamSource(stream).connect(tap)
    await ctx.resume()
  }

  async function startDesktop(mine: number) {
    const id = await call('desktop_audio_start', {})
    const audio = track('desktop', 16000)
    let timer: ReturnType<typeof setTimeout>
    let reading: Promise<void> | undefined
    function append(encoded: string) {
      const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0))
      const pcm = new Int16Array(bytes.buffer)
      for (let i = 0; i < pcm.length; i += 1600) {
        audio.push(Float32Array.from(pcm.subarray(i, i + 1600), s => s / 32768))
      }
    }
    const read = (stop: boolean) => call('desktop_audio_read', { id, stop })
    async function poll() {
      append(await read(false))
      if (mine === generation) timer = setTimeout(() => {
        reading = poll().catch(e => { if (mine === generation) fail(e) })
      }, 350)
    }
    async function release() {
      clearTimeout(timer)
      try {
        // Stop immediately, even when a poll failed or is still in flight. The stream
        // token makes one retry safe if the first stop message was lost.
        const tail = await read(true).catch(() => read(true))
        await reading?.catch(() => {})
        append(tail)
      } finally { audio.flush() }
    }
    if (mine !== generation) { await release(); throw cancelled() }
    devices.add(release)
    reading = poll()
    await reading
  }

  async function pause() {
    active = false
    generation++
    const all = [...devices]
    devices.clear()
    const result = await Promise.allSettled(all.map(close => close()))
    for (const r of result) if (r.status === 'rejected') throw r.reason
  }

  function stop() {
    if (closing) return closing
    ending = true
    closing = pause().finally(async () => { await queue; cleanup.dispose() })
    return closing
  }
  const cleanup = scope.add(() => { if (!ending) void stop().catch(() => {}) })

  async function resume() {
    if (ending || scope.disposed) throw cancelled()
    if (active) return
    active = true
    const mine = ++generation
    try {
      if (!isTauri()) {
        // Preview never opens a device or requires a real Whisper download.
        let sent = false
        const say = () => {
          if (scope.disposed) return
          sent = true
          if (microphone) onText('Simulated microphone transcript.', 'mic')
          if (desktop) onText('Simulated desktop transcript.', 'desktop')
        }
        const timer = setInterval(say, 3000)
        devices.add(async () => {
          clearInterval(timer)
          if (!sent) say()
        })
      } else {
        if (microphone) await startMic(mine)
        if (desktop && mine === generation) await startDesktop(mine)
      }
      if (mine !== generation) throw cancelled()
    } catch (e) {
      await pause().catch(() => {})
      throw e
    }
  }

  try { await resume() } catch (e) { await stop().catch(() => {}); throw e }
  return { pause, resume, stop }
}

export function pluginVoice(pluginId: string, scope: DisposableScope, name = pluginId): PluginVoiceApi {
  async function status() {
    const voice = useVoice()
    await voice.refresh()
    return { model: voice.model, language: voice.language, ready: !isTauri() || voice.ready }
  }
  return {
    status,
    async start({ microphone, desktop, onText, onError }) {
      if (!microphone && !desktop) throw new Error(t('plugins.assistant.disconnected'))
      if (!(await status()).ready) throw new Error(t('plugins.assistant.download'))
      if (scope.disposed) throw cancelled()
      const sources = microphone && desktop ? t('plugins.assistant.both') : microphone ? t('plugins.assistant.mic') : t('plugins.assistant.desktop')
      const confirmed = await openDialog({
        kind: 'confirm', pluginId,
        title: t('plugins.assistant.record', { plugin: name }),
        body: isTauri() ? t('plugins.assistant.consent', { sources }) : t('plugins.assistant.preview'),
        confirmLabel: t('plugins.assistant.start'),
      })
      if (!confirmed || scope.disposed) throw cancelled()
      return capture(scope, { microphone, desktop, onText, onError })
    },
  }
}

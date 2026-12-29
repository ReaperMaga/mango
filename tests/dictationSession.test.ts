/** Run the composable with a synthetic microphone and speech model. */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { ref } from 'vue'

let unmount: () => void
let disconnect: () => void
let push: (data: Float32Array, rate: number) => void
let transcribe: () => Promise<{ text: string, language: string | null }>
let closed = false
const voice = { model: 'base', language: 'en', prepare: async () => {}, transcribe: () => transcribe() }
Object.assign(globalThis, {
  ref,
  onBeforeUnmount(fn: () => void) { unmount = fn },
  fakeVoice: voice,
  fakeMic(_id: unknown, frames: typeof push, lost: typeof disconnect) {
    push = frames
    disconnect = lost
    closed = false
    return { close() { closed = true }, ready: Promise.resolve() }
  },
})
const stub = (code: string) => ({ shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(code) })
const hooks = registerHooks({
  resolve(name, context, next) {
    if (name === '~/stores/voice') return stub('export const useVoice = () => globalThis.fakeVoice')
    if (name === '~/i18n') return stub('export const t = key => key')
    if (name === '~/utils/microphone') return stub('export const captureMic = globalThis.fakeMic, micMeter = () => () => {}')
    if (name === '~/utils/dictation') return next(new URL('../app/utils/dictation.ts', import.meta.url).href, context)
    return next(name, context)
  },
})
const { useDictation } = await import('../app/composables/useDictation.ts')
hooks.deregister()

const speech = () => push(new Float32Array(16000).fill(0.1), 16000)
const tick = () => new Promise(resolve => setImmediate(resolve))

test('unmounting the composer during transcription discards the result and releases the mic immediately', async t => {
  const reply = Promise.withResolvers<{ text: string, language: string }>()
  transcribe = () => reply.promise
  const received: string[] = []
  const session = useDictation(text => received.push(text), () => {})
  t.after(session.cancel)
  await session.start()
  speech()
  const done = session.stop()
  assert.ok(closed)
  await tick()
  unmount()
  reply.resolve({ text: 'belongs to the old chat', language: 'en' })
  await done
  assert.deepEqual(received, [])
})

test('only a clean stop marks a transcript safe for automatic sending', async t => {
  const received: [string, boolean][] = []
  transcribe = async () => ({ text: 'hello', language: 'en' })
  const session = useDictation((text, complete) => received.push([text, complete]), () => {})
  t.after(session.cancel)
  await session.start()
  speech()
  disconnect()
  await tick()
  assert.equal(session.phase.value, 'idle')
  assert.equal(session.error.value, 'chat.dictation.interrupted')
  assert.ok(closed)

  await session.start()
  for (let i = 0; i < 6; i++) speech()
  push(new Float32Array(8000), 16000)
  speech()
  let calls = 0
  transcribe = async () => {
    if (++calls === 2) throw new Error('tail failed')
    return { text: 'earlier words', language: 'en' }
  }
  await session.stop()
  assert.equal(session.error.value, 'tail failed')

  await session.start()
  speech()
  await session.stop()
  assert.equal(session.error.value, null)
  assert.deepEqual(received, [['hello', false], ['earlier words', false], ['earlier words', true]])
})

test('Parakeet loads while recording, snapshots once ready and previews new words at a pause', async t => {
  const loaded = Promise.withResolvers<void>()
  const warm = t.mock.method(voice, 'prepare', () => loaded.promise)
  t.mock.timers.enable({ apis: ['setInterval', 'Date'] })
  t.mock.method(performance, 'now', () => Date.now())
  const calls: number[] = []
  t.mock.method(voice, 'transcribe', async (pcm: Int16Array) => {
    calls.push(pcm.length)
    return { text: 'preview', language: null }
  })
  voice.model = 'parakeet'
  t.after(() => { voice.model = 'base' })
  const session = useDictation(() => {}, () => {})
  t.after(session.cancel)
  await session.start()
  assert.equal(warm.mock.callCount(), 1)
  speech()
  t.mock.timers.tick(900)
  await tick()
  assert.deepEqual(calls, [])
  speech()
  loaded.resolve()
  await tick()
  assert.deepEqual(calls, [32000])
  speech()
  t.mock.timers.tick(600)
  await tick()
  assert.deepEqual(calls, [32000])
  push(new Float32Array(4800), 16000)
  t.mock.timers.tick(100)
  await tick()
  assert.deepEqual(calls, [32000, 52800])
  push(new Float32Array(8000), 16000)
  t.mock.timers.tick(2000)
  await session.stop()
  assert.deepEqual(calls, [32000, 52800])
})

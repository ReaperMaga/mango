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
Object.assign(globalThis, {
  ref,
  onBeforeUnmount(fn: () => void) { unmount = fn },
  fakeVoice: { model: 'base', language: 'en', transcribe: () => transcribe() },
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

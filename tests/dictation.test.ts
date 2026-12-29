import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dictationBuffer } from '../app/utils/dictation.ts'

const rate = 16000
const speech = () => new Float32Array(rate / 10).fill(0.1)
const silence = () => new Float32Array(rate / 10)
const result = (text: string) => ({ text, language: 'de' })
function feed(buffer: ReturnType<typeof dictationBuffer>, tenths: number, frame = speech) {
  for (let i = 0; i < tenths; i++) buffer.push(frame())
}

test('stop reuses the pending preview if only silence arrived, without showing a stale preview', async () => {
  const started = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<ReturnType<typeof result>>()
  const previews: string[] = []
  let calls = 0
  const buffer = dictationBuffer(rate, null, async () => {
    calls++
    started.resolve()
    return reply.promise
  })
  feed(buffer, 15)
  void buffer.preview(text => previews.push(text))
  await started.promise
  feed(buffer, 5, silence)
  const final = buffer.finish()
  reply.resolve(result('hello'))
  assert.equal(await final, 'hello')
  assert.equal(calls, 1)
  assert.deepEqual(previews, [])
})

test('new speech during inference is included once and only after the pending pass', async () => {
  const started = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<ReturnType<typeof result>>()
  const calls: number[] = []
  const buffer = dictationBuffer(rate, null, async frames => {
    calls.push(frames.length)
    started.resolve()
    return calls.length === 1 ? reply.promise : result('whole phrase')
  })
  feed(buffer, 15)
  void buffer.preview(() => {})
  await started.promise
  feed(buffer, 10)
  const final = buffer.finish()
  await Promise.resolve()
  assert.deepEqual(calls, [15])
  reply.resolve(result('whole'))
  assert.equal(await final, 'whole phrase')
  assert.deepEqual(calls, [15, 25])
})

test('silence is skipped and pauses seal segments independently of the preview timer', async () => {
  const calls: [number, string | null][] = []
  const buffer = dictationBuffer(rate, null, async (frames, lang) => {
    calls.push([frames.length, lang])
    return result(String(calls.length))
  })
  feed(buffer, 120, silence)
  feed(buffer, 56)
  feed(buffer, 4, silence)
  feed(buffer, 245)
  assert.equal(await buffer.finish(), '1 2 3')
  assert.deepEqual(calls, [[60, null], [240, 'de'], [5, 'de']])
})

test('failure leaves editable text but does not return a successful partial result', async () => {
  let calls = 0
  const buffer = dictationBuffer(rate, 'de', async () => {
    if (++calls > 1) throw new Error('tail failed')
    return result('first phrase')
  })
  feed(buffer, 56)
  feed(buffer, 4, silence)
  feed(buffer, 20)
  await assert.rejects(buffer.preview(() => {})!, /tail failed/)
  await assert.rejects(buffer.finish(), /tail failed/)
  assert.equal(buffer.partial, 'first phrase')
  assert.equal(calls, 3) // first phrase, failed preview, final retry of the tail
})

test('cancel discards a pending preview and starts no more work', async () => {
  const started = Promise.withResolvers<void>()
  const reply = Promise.withResolvers<ReturnType<typeof result>>()
  const previews: string[] = []
  let calls = 0
  const buffer = dictationBuffer(rate, null, async () => {
    calls++
    started.resolve()
    return reply.promise
  })
  feed(buffer, 480)
  const preview = buffer.preview(text => previews.push(text))
  await started.promise
  buffer.cancel()
  reply.resolve(result('old chat'))
  await preview
  assert.deepEqual(previews, [])
  assert.equal(calls, 1)
})

test('stop aborts superseded preview work and decodes the final audio without losing any speech', async () => {
  const started = Promise.withResolvers<void>()
  const lengths: number[] = []
  const buffer = dictationBuffer(rate, null, async (frames, lang, signal) => {
    lengths.push(frames.length)
    if (lengths.length > 1) return result('the whole phrase')
    started.resolve()
    return new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(new Error('interrupted')))
    })
  })
  feed(buffer, 15)
  const preview = buffer.preview(assert.fail)
  await started.promise
  feed(buffer, 10)
  const final = buffer.finish()
  await assert.rejects(preview!, /interrupted/)
  assert.equal(await final, 'the whole phrase')
  assert.deepEqual(lengths, [15, 25])
})

test('stop keeps useful work when a pause sealed the phrase before new speech', async () => {
  const started = Promise.withResolvers<AbortSignal>()
  const reply = Promise.withResolvers<ReturnType<typeof result>>()
  const buffer = dictationBuffer(rate, null, async (frames, lang, signal) => {
    if (frames.length < 50) return result('second')
    started.resolve(signal)
    return reply.promise
  })
  feed(buffer, 56)
  void buffer.preview(assert.fail)
  const signal = await started.promise
  feed(buffer, 4, silence)
  feed(buffer, 12)
  const final = buffer.finish()
  assert.equal(signal.aborted, false)
  reply.resolve(result('first'))
  assert.equal(await final, 'first second')
})

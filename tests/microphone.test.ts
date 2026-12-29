import { test } from 'node:test'
import assert from 'node:assert/strict'
import { captureMic, micConstraints } from '../app/utils/microphone.ts'

test('Mac capture opts out of WebKit voice processing without changing other platforms', () => {
  assert.deepEqual(micConstraints('MacIntel'), {
    channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false,
  })
  for (const platform of ['Win32', 'Linux x86_64']) {
    assert.deepEqual(micConstraints(platform), {
      channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true,
    })
  }
})

test('closing a test during permission stops a late stream without starting an audio context', async t => {
  const grant = Promise.withResolvers<MediaStream>()
  const calls: MediaStreamConstraints[] = []
  let stops = 0
  const getUserMedia = async (constraints: MediaStreamConstraints) => {
    calls.push(constraints)
    if (calls.length === 1) throw new DOMException('unplugged', 'NotFoundError')
    return grant.promise
  }
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  t.after(() => Reflect.deleteProperty(navigator, 'mediaDevices'))
  const mic = captureMic('chosen', assert.fail, assert.fail)
  await Promise.resolve()
  mic.close()
  grant.resolve({ getTracks: () => [{ stop: () => stops++ }] } as unknown as MediaStream)
  await mic.ready
  mic.close()
  assert.equal(stops, 1)
  const base = micConstraints(navigator.platform)
  assert.deepEqual(calls, [{ audio: { ...base, deviceId: { exact: 'chosen' } } }, { audio: base }])
})

test('a permission denial never opens a fallback microphone', async t => {
  let calls = 0
  const getUserMedia = async () => {
    calls++
    throw new DOMException('denied', 'NotAllowedError')
  }
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } })
  t.after(() => Reflect.deleteProperty(navigator, 'mediaDevices'))
  const mic = captureMic('chosen', assert.fail, assert.fail)
  await assert.rejects(mic.ready, { name: 'NotAllowedError' })
  assert.equal(calls, 1)
})

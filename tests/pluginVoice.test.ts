import { test } from 'node:test'
import assert from 'node:assert/strict'
import { voiceChunks } from '../app/utils/voiceChunks.ts'

function recorder() {
  const segments: number[] = []
  const audio = voiceChunks(16000, ({ frames }) => segments.push(frames.reduce((sum, frame) => sum + frame.length, 0)))
  function feed(tenths: number, loudness: number) {
    for (let i = 0; i < tenths; i++) audio.push(new Float32Array(1600).fill(loudness))
  }
  return { segments, feed, flush: audio.flush }
}

test('speech is committed at a pause and the last phrase is drained exactly once', () => {
  const { segments, feed, flush } = recorder()
  feed(61, 0.1)
  feed(3, 0)
  assert.deepEqual(segments, [])
  feed(1, 0)
  assert.deepEqual(segments, [65 * 1600])
  feed(10, 0.1)
  flush()
  flush()
  assert.deepEqual(segments, [65 * 1600, 16000])
})

test('silent tracks never enqueue Whisper and long speech stays bounded', () => {
  const mic = recorder()
  const desktop = recorder()
  mic.feed(900, 0.0001)
  desktop.feed(900, 0.1)
  mic.flush()
  desktop.flush()
  assert.deepEqual(mic.segments, [])
  assert.deepEqual(desktop.segments, [24, 24, 24, 18].map(s => s * 16000))
})

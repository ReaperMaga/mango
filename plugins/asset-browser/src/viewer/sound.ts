/** Sounds: how long, and how loud over time. */
import type { Info } from '../model.ts'
import { damaged, isAbort, LIMITS, throwIfAborted, tooLarge, ViewerError } from './formats.ts'
import { soundHead } from './sniff.ts'

const HEAD = 512 * 1024
/** Above this a sound is not decoded only to learn how long it is. */
const DECODE_FOR_LENGTH = 24e6

async function decode(blob: Blob, rate: number, signal?: AbortSignal): Promise<AudioBuffer> {
  const data = await blob.arrayBuffer()
  throwIfAborted(signal)
  try {
    // A context that never plays: it needs no permission and no sound card.
    return await new OfflineAudioContext(1, 1, rate).decodeAudioData(data)
  } catch (error) {
    if (isAbort(error)) throw error
    throw new ViewerError("This sound can't be played here: it is damaged, or in a format this computer does not know.")
  }
}

const infoOf = (head: ReturnType<typeof soundHead>, buffer?: AudioBuffer): Info => ({
  ...(head.duration || buffer ? { duration: buffer?.duration ?? head.duration! } : {}),
  ...(head.sampleRate ? { sampleRate: head.sampleRate } : {}),
  ...(head.channels || buffer ? { channels: head.channels ?? buffer!.numberOfChannels } : {}),
})

export async function lookAtSound(blob: Blob, signal?: AbortSignal): Promise<Info> {
  if (!blob.size) throw damaged()
  const head = soundHead(new Uint8Array(await blob.slice(0, HEAD).arrayBuffer()), blob.size)
  throwIfAborted(signal)
  if (head.duration || blob.size > DECODE_FOR_LENGTH) return infoOf(head)
  const buffer = await decode(blob, 22050, signal)
  throwIfAborted(signal)
  return infoOf(head, buffer)
}

export async function peaksOf(blob: Blob, buckets: number, signal?: AbortSignal): Promise<{ peaks: Float32Array; info: Info }> {
  throwIfAborted(signal)
  if (blob.size > LIMITS.soundBytes) throw tooLarge()
  const head = soundHead(new Uint8Array(await blob.slice(0, HEAD).arrayBuffer()), blob.size)
  // Decoded, a sound takes four bytes for each sample: long ones are read more coarsely.
  const buffer = await decode(blob, blob.size > 30e6 || (head.duration ?? 0) > 900 ? 11025 : 44100, signal)
  const count = Math.min(Math.max(1, Math.floor(buckets)), 20_000)
  const peaks = new Float32Array(count)
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i))
  let since = performance.now()
  for (let i = 0; i < count; i++) {
    const from = Math.floor((i * buffer.length) / count)
    const to = Math.max(from + 1, Math.floor(((i + 1) * buffer.length) / count))
    peaks[i] = Math.min(1, loudest(channels, from, to))
    if (performance.now() - since > 8) {
      await new Promise(resolve => setTimeout(resolve))
      throwIfAborted(signal)
      since = performance.now()
    }
  }
  return { peaks, info: infoOf(head, buffer) }
}

export function loudest(channels: Float32Array[], from: number, to: number): number {
  let most = 0
  for (const samples of channels) {
    for (let i = from; i < to; i++) {
      const v = Math.abs(samples[i] ?? 0)
      if (v > most) most = v
    }
  }
  return most
}

/** The thumbnail Blender saves at the start of a .blend: nothing else of the file is read. Same layout as src-tauri/src/blend.rs. */

export interface Pixels { width: number; height: number; data: Uint8ClampedArray<ArrayBuffer> }

const LIMIT = 8 * 1024 * 1024

/** From the start of an uncompressed file. Null when there is none, or not one this knows. */
export function blendPixels(bytes: Uint8Array): Pixels | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const head = String.fromCharCode(...bytes.subarray(0, 13))
  // Little-endian files with 32-bit and 64-bit pointers, and Blender 5's large blocks.
  const large = /^BLENDER17-01v/.test(head)
  const block = head.startsWith('BLENDER_v') ? 20 : head.startsWith('BLENDER-v') ? 24 : large ? 32 : 0
  if (!block) return null
  let at = large ? 17 : 12
  for (;;) {
    if (at + block > bytes.length) return null
    const code = String.fromCharCode(...bytes.subarray(at, at + 4))
    const length = large ? Number(view.getBigUint64(at + 16, true)) : view.getUint32(at + 4, true)
    at += block
    if (code === 'REND') { at += length; continue }
    if (code !== 'TEST' || at + 8 > bytes.length) return null
    const width = view.getUint32(at, true)
    const height = view.getUint32(at + 4, true)
    if (width < 1 || width > 1024 || height < 1 || height > 1024 || length !== 8 + width * height * 4) return null
    at += 8
    if (at + width * height * 4 > bytes.length) return null
    const data = new Uint8ClampedArray(width * height * 4)
    // The bottom row is stored first.
    for (let y = 0; y < height; y++) data.set(bytes.subarray(at + y * width * 4, at + (y + 1) * width * 4), (height - 1 - y) * width * 4)
    return { width, height, data }
  }
}

/** Reads at most `limit` bytes of a stream and lets go of the rest. */
async function start(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array> {
  const reader = stream.getReader()
  const parts: Uint8Array[] = []
  let size = 0
  try {
    while (size < limit) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      size += value.length
    }
  } catch { /* cut off: what came may hold the thumbnail */ }
  void reader.cancel().catch(() => {})
  const out = new Uint8Array(size)
  let at = 0
  for (const part of parts) { out.set(part, at); at += part.length }
  return out
}

/** Zstandard, Blender's own compression since 3.0, is not something browsers unpack: no thumbnail then. */
export async function blendThumbnail(blob: Blob): Promise<Pixels | null> {
  const head = new Uint8Array(await blob.slice(0, 4).arrayBuffer())
  const first = blob.slice(0, LIMIT)
  if (head[0] === 0x1f && head[1] === 0x8b) {
    return blendPixels(await start(first.stream().pipeThrough(new DecompressionStream('gzip')), LIMIT))
  }
  return blendPixels(new Uint8Array(await first.arrayBuffer()))
}

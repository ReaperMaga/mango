/** What the viewer opens, by a file's extension, and the limits it holds files to. Pure: the tests read it in plain Node. */

export const MODELS = ['glb', 'gltf', 'fbx', 'obj', 'stl', 'ply', 'dae', '3ds', '3mf', 'usdz', 'vox', 'prefab', 'mat'] as const
export type ModelFormat = (typeof MODELS)[number]

/** What an `<img>` shows by itself. */
const NATIVE = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'bmp', 'svg', 'ico']
/** What has to be decoded first. */
const DECODED = ['tga', 'dds', 'exr', 'hdr', 'tif', 'tiff', 'ktx2', 'psd', 'psb']
const SOUNDS = ['wav', 'mp3', 'ogg', 'oga', 'opus', 'flac', 'm4a', 'aac', 'weba']

const MIME: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif',
  bmp: 'image/bmp', svg: 'image/svg+xml', ico: 'image/x-icon',
}
export const mimeOf = (ext: string): string => MIME[ext] ?? ''

export function extOf(name: string): string {
  const file = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1)
  const dot = file.lastIndexOf('.')
  return dot < 0 ? '' : file.slice(dot + 1).toLowerCase()
}

export const isModel = (ext: string): ext is ModelFormat => (MODELS as readonly string[]).includes(ext)
export const isNative = (ext: string) => NATIVE.includes(ext)
export const isDecoded = (ext: string) => DECODED.includes(ext)
export const isPicture = (ext: string) => isNative(ext) || isDecoded(ext)
export const isSound = (ext: string) => SOUNDS.includes(ext)

export const LIMITS = {
  /** A model's file. Text formats become one string, which engines cap near 512 MB. */
  modelBytes: 2 ** 31 - 1,
  textBytes: 500e6,
  /** Unity's prefabs, and what they are made of. */
  unityBytes: 200e6,
  pictureBytes: 1e9,
  soundBytes: 400e6,
  /** Vertices in one model. */
  vertices: 60e6,
  /** Bytes a model's own compression may grow to. */
  unpacked: 2e9,
  /** Nodes a glTF may come to once shared ones are counted for each use. */
  nodes: 500_000,
  /** One side of a picture, and all of its pixels. */
  side: 32768,
  pixels: 150e6,
  /** Milliseconds until a file that is still being read is given up. */
  time: 180_000,
} as const

/** A message meant for the person, as it is. */
export class ViewerError extends Error {
  override name = 'ViewerError'
  /** Files (`unity/project.ts`) without which it cannot be shown. */
  readonly lacks: string[]
  constructor(message: string, lacks: string[] = []) {
    super(message)
    this.lacks = lacks
  }
}
/** What an error says is lacking. */
export const lacksOf = (error: unknown): string[] => (error instanceof ViewerError ? error.lacks : [])

export const tooLarge = () => new ViewerError('This file is too large to show.')
export const damaged = () => new ViewerError('This file is damaged or not what its name says.')

export function checkSize(width: number, height: number): void {
  if (!(width > 0 && height > 0)) throw damaged()
  if (width > LIMITS.side || height > LIMITS.side || width * height > LIMITS.pixels) throw new ViewerError('This picture is too large to show.')
}

/** Any error as a sentence: a loader's own words mean nothing to the person. */
export function sentence(error: unknown): string {
  if (error instanceof Error && error.name === 'ViewerError') return error.message
  const text = error instanceof Error ? error.message : String(error)
  if (/version not supported/i.test(text)) return 'This FBX file is from a version too old to read (before 7.0).'
  if (error instanceof RangeError && /memory|allocation|array length|buffer/i.test(text)) return 'This file is too large to show, or damaged.'
  return 'This file could not be read. It may be damaged.'
}

export const abortError = () => new DOMException('Aborted', 'AbortError')
export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'
export function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

/** Settles with `work`, or rejects as soon as `signal` aborts or the time is over; `work` itself goes on. */
export function bounded<T>(work: Promise<T>, signal?: AbortSignal, ms: number = LIMITS.time): Promise<T> {
  return new Promise((resolve, reject) => {
    const stop = () => done(() => reject(abortError()))
    const timer = setTimeout(() => done(() => reject(new ViewerError('This file took too long to read.'))), ms)
    function done(settle: () => void) {
      clearTimeout(timer)
      signal?.removeEventListener('abort', stop)
      settle()
    }
    if (signal?.aborted) return stop()
    signal?.addEventListener('abort', stop, { once: true })
    work.then(value => done(() => resolve(value)), error => done(() => reject(error)))
  })
}

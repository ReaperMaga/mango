/**
 * Which project files open in a media viewer instead of the text editor: pictures,
 * SVG, video and sound. SVG is text: it opens as a picture, with its source one click away.
 */

const RASTER: Record<string, string> = {
  png: 'image/png',
  apng: 'image/apng',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  jfif: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  avif: 'image/avif',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  cur: 'image/x-icon',
}

const VIDEO: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  webm: 'video/webm',
  ogv: 'video/ogg',
  mov: 'video/quicktime',
  mkv: 'video/x-matroska',
}

const AUDIO: Record<string, string> = {
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  wave: 'audio/wav',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  opus: 'audio/ogg',
  flac: 'audio/flac',
  aac: 'audio/aac',
  m4a: 'audio/mp4',
  weba: 'audio/webm',
}

const ext = (file: string) => {
  const name = file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export type ImageKind = 'raster' | 'svg'
export type MediaKind = ImageKind | 'video' | 'audio'

/** What kind of viewer a file opens in, or null when it opens as text (or anything else). */
export function mediaKind(file: string): MediaKind | null {
  const e = ext(file)
  if (e === 'svg') return 'svg'
  if (RASTER[e]) return 'raster'
  if (VIDEO[e]) return 'video'
  if (AUDIO[e]) return 'audio'
  return null
}

/** Pictures only (raster images and SVG), for callers that do not show video or sound. */
export function imageKind(file: string): ImageKind | null {
  const kind = mediaKind(file)
  return kind === 'raster' || kind === 'svg' ? kind : null
}

export const mediaMime = (file: string) => {
  const e = ext(file)
  if (e === 'svg') return 'image/svg+xml'
  return RASTER[e] ?? VIDEO[e] ?? AUDIO[e] ?? 'application/octet-stream'
}

export const imageMime = (file: string) => {
  const e = ext(file)
  if (e === 'svg') return 'image/svg+xml'
  return RASTER[e] ?? 'application/octet-stream'
}

/** Video and sound (the files loaded as bytes rather than text, beside pictures). */
export const isBinaryMedia = (file: string) => {
  const kind = mediaKind(file)
  return kind === 'raster' || kind === 'video' || kind === 'audio'
}

function base64Bytes(data: string): Uint8Array<ArrayBuffer> {
  const binary = atob(data)
  const bytes = new Uint8Array(new ArrayBuffer(binary.length))
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** A file read as raw bytes, ready for an <img>, <video> or <audio> element. */
export function mediaObjectUrl(data: string, mime: string): string {
  return URL.createObjectURL(new Blob([base64Bytes(data)], { type: mime }))
}

/** Base64 bytes as UTF-8 text (an SVG's source when read as bytes). */
export const base64Text = (data: string) => new TextDecoder().decode(base64Bytes(data))

/** Release an object URL made by [`mediaObjectUrl`] (data URLs need no release). */
export function revokeMediaUrl(url: string | null | undefined) {
  if (url?.startsWith('blob:')) URL.revokeObjectURL(url)
}

/**
 * SVG source as an image URL. Shown through `<img>`, an SVG cannot run
 * scripts or load anything from outside, so agent-written files are safe to show.
 */
export const svgUrl = (text: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`

/** The size an SVG asks for: its width and height, else its viewBox. Null when it says neither. */
export function svgSize(text: string): { width: number; height: number } | null {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml')
  const svg = doc.documentElement
  if (!svg || svg.nodeName.toLowerCase() !== 'svg') return null
  const px = (v: string | null) => {
    const m = v?.trim().match(/^(\d+(?:\.\d+)?)(px)?$/)
    return m ? Number(m[1]) : null
  }
  const box = svg.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  const vb = box && box.length === 4 && box.every(Number.isFinite) && box[2]! > 0 && box[3]! > 0 ? { width: box[2]!, height: box[3]! } : null
  const w = px(svg.getAttribute('width'))
  const h = px(svg.getAttribute('height'))
  if (w && h) return { width: w, height: h }
  if (vb && w) return { width: w, height: (w * vb.height) / vb.width }
  if (vb && h) return { width: (h * vb.width) / vb.height, height: h }
  return vb
}

/**
 * Looking at a file: what `viewer.module.ts` exports. It is a module of its own (three.js is in it), loaded the first
 * time something needs it, and knows nothing of Vue, collections or Mango.
 */

import type { Info } from '../model.ts'

/** Another file next to the one that is opened: a model's textures, `.bin` or `.mtl`. By the path the model names; null when there is none. */
export type Neighbour = (path: string) => Promise<Blob | null>

export interface ModelSource {
  /** With its extension, which says the format. */
  name: string
  blob: Blob
  neighbour: Neighbour
}

export type Shading = 'full' | 'clay' | 'wire' | 'normals'

export interface Clip { name: string; duration: number }

export interface ModelView {
  /** Opens a model in place of the one shown. Rejects with a message to show; an aborted one with `AbortError`. */
  open(source: ModelSource, opts?: { signal?: AbortSignal }): Promise<{ info: Info; clips: Clip[]; missing: string[] }>
  setShading(shading: Shading): void
  setGrid(on: boolean): void
  setSkeleton(on: boolean): void
  setTurning(on: boolean): void
  /** Colours of the surroundings, as CSS computes them: called again when the theme changes. */
  setColors(colors: { ground: string; line: string; accent: string }): void
  /** Back to where it opened. */
  frame(): void
  play(clip: number | null): void
  setPaused(paused: boolean): void
  /** Seconds in the clip. */
  seek(time: number): void
  /** Called as the clip plays, at most 10 times a second. */
  onTime: ((time: number) => void) | null
  /** Nothing is drawn while false (another tab is in front). */
  setVisible(on: boolean): void
  /** The model is taken out and its memory freed; the view can open another. */
  clear(): void
  dispose(): void
}

/** What the viewer needs from where it runs. */
export interface ViewerHost {
  /** A worker running `model.worker.ts`, or null when there can be none: models are then read here. */
  worker(): Promise<Worker | null>
  /** The address of a file under `vendor/` (the Draco and Basis decoders). */
  vendor(file: string): Promise<string>
}

/** `missing`: what a model names and nobody has. */
export interface Look { info: Info; thumb: Blob | null; missing?: string[] }

/** `sheet`: a model as one picture from four sides (the thumbnail's, the one opposite, from +z, from +x), each so many pixels wide. */
export interface LookOptions { sheet?: number }

/** A picture as something an `<img>` shows, whatever the format was. */
export interface Picture {
  /** PNG, JPEG, WebP… : the file itself when the browser can show it, or a PNG made of it. */
  blob: Blob
  width: number
  height: number
  alpha: boolean
}

export interface Viewer {
  /** Fills `el`, follows its size, turns with the pointer. */
  model(el: HTMLElement): ModelView
  /** Pictures the browser cannot show itself: TGA, DDS, PSD, EXR, HDR, TIFF, KTX2. Also measures those it can. */
  picture(name: string, blob: Blob, signal?: AbortSignal): Promise<Picture>
  /** What a tile shows of a file, and what is known of it: made off screen, one at a time. */
  look(source: ModelSource, signal?: AbortSignal, opts?: LookOptions): Promise<Look>
  /** The loudest of each of `buckets` parts of a sound, 0 to 1, and what is known of it. */
  peaks(blob: Blob, buckets: number, signal?: AbortSignal): Promise<{ peaks: Float32Array; info: Info }>
  dispose(): void
}

export type CreateViewer = (host: ViewerHost) => Viewer

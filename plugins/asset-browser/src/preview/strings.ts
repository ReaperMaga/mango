/** What the previews say. */

import { preview as de } from '../i18n/de.ts'
import { counted, spoken } from '../i18n/language.ts'
import { preview as ru } from '../i18n/ru.ts'
import { measure, shortCount } from '../ui/format.ts'

const plural = counted.en

export const en = {
  // Any file
  retry: 'Retry',
  showText: 'Show as text',
  loadPreview: 'Load preview',
  large: (size: string) => `This file is ${size}, so it is not loaded by itself.`,
  loading: 'Loading preview',
  loaded: (done: string, total: string) => `${done} of ${total}`,
  opening: 'Opening…',
  noPreview: (ext: string) => (ext ? `No preview for .${ext} files` : 'No preview for this kind of file'),
  failed: 'The preview could not be loaded.',
  viewerFailed: 'The viewer could not be loaded.',

  // Models
  modelStage: (name: string) => `${name}, 3D view`,
  triangles: (n: number) => `${shortCount(n)} ${n === 1 ? 'triangle' : 'triangles'}`,
  vertices: (n: number) => plural(n, 'vertex', 'vertices'),
  meshes: (n: number) => plural(n, 'mesh', 'meshes'),
  materials: (n: number) => plural(n, 'material', 'materials'),
  bones: (n: number) => plural(n, 'bone', 'bones'),
  exactTriangles: (n: number) => plural(n, 'triangle', 'triangles'),
  extent: (size: [number, number, number]) => size.map(measure).join(' × '),
  shading: 'Shading',
  shadings: { full: 'Textured', clay: 'Clay', wire: 'Wireframe', normals: 'Normals' },
  grid: 'Grid',
  skeleton: 'Skeleton',
  turntable: 'Turntable',
  frame: 'Frame model',
  clip: 'Animation',
  unnamedClip: (n: number) => `Animation ${n}`,
  noClip: 'Rest pose',
  missing: (n: number) => (n === 1 ? '1 texture was not found' : `${n.toLocaleString()} textures were not found`),
  /** What a prefab or a material names by its id: only that it is not here is known of it. */
  missingFiles: (n: number) => (n === 1 ? '1 file it uses is not in this collection' : `${n.toLocaleString()} files it uses are not in this collection`),
  textures: (n: number) => plural(n, 'texture', 'textures'),

  // Pictures
  imageStage: (name: string, percent: string) => `${name}, ${percent}`,
  badImage: 'This picture could not be opened.',
  zoomIn: 'Zoom in',
  zoomOut: 'Zoom out',
  fit: 'Fit',
  actualSize: 'Show at actual size',
  fitToView: 'Fit to view',
  channel: 'Channels',
  channels: {
    all: { label: 'RGBA', hint: 'As it looks' },
    rgb: { label: 'RGB', hint: 'Without transparency' },
    r: { label: 'R', hint: 'Red' },
    g: { label: 'G', hint: 'Green' },
    b: { label: 'B', hint: 'Blue' },
    a: { label: 'A', hint: 'Alpha' },
  },
  badChannel: 'That channel could not be shown.',
  tile: 'Tile',
  tiles: { 1: 'Single', 2: 'Tile 2 × 2', 3: 'Tile 3 × 3' },

  // Sounds and videos
  play: 'Play',
  pause: 'Pause',
  position: 'Position',
  positionOf: (time: string, total: string) => `${time} of ${total}`,
  loop: 'Loop',
  playWhenSelected: 'Play when selected',
  mute: 'Mute',
  unmute: 'Unmute',
  volume: 'Volume',
  channelsOf: (n: number) => (n === 1 ? 'Mono' : n === 2 ? 'Stereo' : `${n} channels`),
  rate: (hz: number) => `${(hz / 1000).toLocaleString(undefined, { maximumFractionDigits: 1 })} kHz`,
  badAudio: 'This sound could not be played.',
  badVideo: 'This video could not be played. This computer may not know its format: save it to open it in another program.',

  // Text
  lines: (n: number) => plural(n, 'line', 'lines'),
  cut: (shown: string, size: string) => `First ${shown} of ${size}`,
}

export type Strings = typeof en
export const strings = spoken<Strings>({ en, de, ru })

/** What a file is, by its name alone: nothing is opened for it. */

import type { Kind } from '../model.ts'

const BY_KIND: Record<Exclude<Kind, 'other'>, string> = {
  model: 'glb gltf fbx obj stl ply dae 3ds 3mf usdz vox blend prefab',
  material: 'mat',
  image: 'png jpg jpeg gif webp avif bmp svg tga dds exr hdr tif tiff ktx2 psd psb',
  audio: 'wav mp3 ogg oga flac m4a aac opus aif aiff',
  video: 'mp4 webm mov m4v',
  text: 'txt md json xml yaml yml csv tsv glsl hlsl shader cginc hlsli frag vert geom comp wgsl metal usf ush gdshader gdshaderinc gd tscn tres mtl '
    + 'lua cs js mjs ts py rs c h cpp hpp java kt sh bat ini cfg conf toml log atlas fnt html css meta asset unity anim controller asmdef uss uxml srt vtt',
  package: 'unitypackage',
}

const KINDS = new Map<string, Kind>()
for (const [kind, formats] of Object.entries(BY_KIND)) for (const f of formats.split(' ')) KINDS.set(f, kind as Kind)

const TYPES: Record<string, string> = {
  glb: 'model/gltf-binary', gltf: 'model/gltf+json', obj: 'model/obj', stl: 'model/stl', '3mf': 'model/3mf', usdz: 'model/vnd.usdz+zip',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml',
  tga: 'image/x-tga', dds: 'image/vnd.ms-dds', exr: 'image/x-exr', hdr: 'image/vnd.radiance', tif: 'image/tiff', tiff: 'image/tiff', ktx2: 'image/ktx2',
  psd: 'image/vnd.adobe.photoshop', psb: 'image/vnd.adobe.photoshop',
  wav: 'audio/wav', mp3: 'audio/mpeg', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', m4a: 'audio/mp4', aac: 'audio/aac', aif: 'audio/aiff', aiff: 'audio/aiff',
  mp4: 'video/mp4', m4v: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
}

/** The extension, lower case and without its dot; empty when there is none (`.gitignore`, `LICENSE`). */
export function formatOf(name: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

export const kindOf = (name: string): Kind => KINDS.get(formatOf(name)) ?? 'other'

/** For the `Blob`. Text is always plain text, so that no page in a collection is ever shown as one. */
export function mimeOf(name: string): string {
  return TYPES[formatOf(name)] ?? (kindOf(name) === 'text' || /\.(mat|prefab)$/i.test(name) ? 'text/plain' : 'application/octet-stream')
}

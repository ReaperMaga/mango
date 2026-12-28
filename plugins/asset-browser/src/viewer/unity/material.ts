/**
 * A Unity material as one of three's. What a property means is known for the shaders that come with Unity (built-in, URP and HDRP); for
 * a studio's own one it is guessed by the names nearly everybody uses. Read in the worker; `shade.ts` does the rest in the window.
 */
import {
  AdditiveBlending, BackSide, ClampToEdgeWrapping, Color, DoubleSide, FrontSide, LinearFilter, MeshBasicMaterial, MeshStandardMaterial,
  MirroredRepeatWrapping, NearestFilter, NearestMipmapLinearFilter, RepeatWrapping, SRGBColorSpace, Texture, type BufferGeometry, type Material,
} from 'three'
import { ViewerError } from '../formats.ts'
import { byGuid, type Project } from './project.ts'
import type { Channels } from './shade.ts'
import { asList, asMap, asNumber, asRef, asText, unityDocs, type Ref, type UnityDoc, type Yaml, type YamlMap } from './yaml.ts'

/** What has no colour of its own. */
export const PLAIN = 0xb8bcc2
export const MATERIAL = 21
const MAT_BYTES = 8e6

const BUILT_IN = '0000000000000000f000000000000000'
type Family = 'standard' | 'urp' | 'hdrp' | 'other'
const SHADERS: Record<string, [Family, unlit?: boolean]> = {
  '933532a4fcc9baf4fa0491de14d08ed7': ['urp'],
  '8d2bb70cbf9db8d4da26e15b26e74248': ['urp'],
  '650dd9526735d5b46b79224bc6e94025': ['urp', true],
  '6e4ae4064600d784cac1e41a9e6f2e59': ['hdrp'],
  // The built-in ones that take no light: pictures, sprites and particles.
  ...Object.fromEntries(['10750', '10751', '10752', '10753', '10755', '200', '201', '202', '203', '204', '205', '206', '207', '208', '209', '211']
    .map(id => [`${BUILT_IN}${id}`, ['standard', true]] as const)),
}
/** Built-in ones without settings for it: see through, or with holes. */
const CLEAR = /^(30|31|32|33|34|35|36|10750|10753|20\d)$/
const HOLES = /^(5[0-6]|10751)$/

interface Slot { guid: string; scale: [number, number]; offset: [number, number] }
interface Saved {
  name: string
  shader: Ref | null
  keywords: Set<string>
  queue: number
  type: string
  /** Its emission is said to be black. */
  dark: boolean
  textures: Map<string, Slot | null>
  numbers: Map<string, number>
  colors: Map<string, [number, number, number, number]>
}

/** `- _Color: {…}`, as it is now, and the `data: {first: {name: _Color}, second: {…}}` of before 5.5. */
function* properties(v: Yaml | undefined): Generator<[string, Yaml]> {
  for (const one of Array.isArray(v) ? v : [asMap(v).data ?? []].flat()) {
    const map = asMap(one)
    if ('second' in map) yield [asText(asMap(map.first).name) || asText(map.first), map.second!]
    else yield* Object.entries(map)
  }
}

function saved(data: YamlMap): Saved {
  const all = asMap(data.m_SavedProperties)
  const pair = (v: Yaml | undefined, or: number): [number, number] => [asNumber(asMap(v).x, or), asNumber(asMap(v).y, or)]
  const out: Saved = {
    name: asText(data.m_Name).slice(0, 200),
    shader: asRef(data.m_Shader),
    keywords: new Set([...asText(data.m_ShaderKeywords).split(/\s+/), ...asList(data.m_ValidKeywords).map(asText)].filter(Boolean)),
    queue: asNumber(data.m_CustomRenderQueue, -1),
    type: asText(asMap(data.stringTagMap).RenderType),
    dark: (asNumber(data.m_LightmapFlags) & 4) > 0,
    textures: new Map(), numbers: new Map(), colors: new Map(),
  }
  for (const [name, v] of properties(all.m_TexEnvs)) {
    const { guid } = asRef(asMap(v).m_Texture) ?? {}
    out.textures.set(name, guid ? { guid, scale: pair(asMap(v).m_Scale, 1), offset: pair(asMap(v).m_Offset, 0) } : null)
  }
  for (const list of [all.m_Ints, all.m_Floats]) for (const [name, v] of properties(list)) out.numbers.set(name, asNumber(v))
  for (const [name, v] of properties(all.m_Colors)) {
    const { r, g, b, a } = asMap(v)
    out.colors.set(name, [asNumber(r), asNumber(g), asNumber(b), asNumber(a, 1)])
  }
  return out
}

const NOT_BASE = /normal|bump|metal|smooth|gloss|rough|spec|mask|occl|emiss|glow|detail|height|parallax|noise|ramp|lightmap|shadow|cube|flow|foam|dissolve|matcap|_lut|^_?ao/i

export class Materials {
  private readonly project: Project
  private readonly made = new Map<string, Promise<Material>>()
  private readonly textures = new Map<string, Promise<Texture>>()

  constructor(project: Project) { this.project = project }

  /** The material that `file` has under this id. */
  of(guid: string, id: string, file: Blob): Promise<Material> {
    return this.once(`${guid}/${id}`, async () => {
      const doc = file.size <= MAT_BYTES && pick(unityDocs(await file.arrayBuffer()), id)
      return doc ? this.make(await this.whole(doc)) : plain()
    })
  }

  /** One that is written in the file that is read. */
  here(doc: UnityDoc): Promise<Material> {
    return this.once(doc.id, async () => this.make(await this.whole(doc)))
  }

  private once(key: string, make: () => Promise<Material>): Promise<Material> {
    let found = this.made.get(key)
    if (!found) this.made.set(key, found = make())
    return found
  }

  /** With what it has from the material it is a variant of. */
  private async whole(doc: UnityDoc, deep = 0): Promise<Saved> {
    const own = saved(doc.data)
    const parent = asRef(doc.data.m_Parent)
    const file = parent?.guid && deep < 8 ? await this.project.file(parent.guid) : null
    const above = file && file.size <= MAT_BYTES ? pick(unityDocs(await file.arrayBuffer()), parent!.id) : null
    if (!above) return own
    const base = await this.whole(above, deep + 1)
    return {
      ...own,
      shader: own.shader ?? base.shader,
      keywords: own.keywords.size ? own.keywords : base.keywords,
      queue: own.queue < 0 ? base.queue : own.queue,
      type: own.type || base.type,
      textures: new Map([...base.textures, ...own.textures]),
      numbers: new Map([...base.numbers, ...own.numbers]),
      colors: new Map([...base.colors, ...own.colors]),
    }
  }

  private async make(m: Saved): Promise<Material> {
    const { guid = null, id = '' } = m.shader ?? {}
    const builtIn = guid === BUILT_IN
    const [family, unlit = false] = SHADERS[builtIn ? guid + id : guid ?? ''] ?? [builtIn ? 'standard' : 'other']
    const other = family === 'other'
    const number = (names: string[], or: number) => m.numbers.get(names.find(n => m.numbers.has(n)) ?? '') ?? or
    const slot = (...names: string[]) => m.textures.get(names.find(n => m.textures.get(n)) ?? '') ?? null
    const color = (...names: string[]) => m.colors.get(names.find(n => m.colors.has(n)) ?? '') ?? null

    const baseName = family === 'standard' ? '_MainTex' : family === 'urp' ? '_BaseMap' : family === 'hdrp' ? '_BaseColorMap' : baseOf(m)
    const base = slot(baseName)
    const [r, g, b, a] = (family === 'standard' ? color('_Color', '_TintColor') : other && /main/i.test(baseName) ? color('_Color', '_BaseColor', ...TINTS) : color('_BaseColor', '_Color', ...TINTS)) ?? [1, 1, 1, 1]
    const tint = srgb(r, g, b)

    const mode = number(['_Mode'], 0)
    const clear = (builtIn && CLEAR.test(id)) || (family === 'standard' ? mode >= 2 : number(['_Surface', '_SurfaceType'], 0) === 1)
      || (other && (m.type === 'Transparent' || m.queue >= 2700))
    const holes = !clear && ((builtIn && HOLES.test(id)) || (family === 'standard' ? mode === 1 : number(['_AlphaClip', '_AlphaCutoffEnable'], 0) === 1)
      || m.keywords.has('_ALPHATEST_ON') || (other && (m.type === 'TransparentCutout' || (m.queue >= 2450 && m.queue < 2700))))
    const adding = clear && (number(['_Blend'], 0) === 2 || (builtIn && /^20[0-2]$/.test(id)) || number(['_DstBlend'], 10) === 1)
    const both = number(['_Cull', '_CullMode'], 2) === 0 || number(['_DoubleSidedEnable'], 0) === 1 || (builtIn && /^(10753|2\d\d)$/.test(id))
    const common = {
      name: m.name,
      color: tint,
      map: base && await this.texture(base, base, true),
      transparent: clear,
      opacity: clear ? Math.min(1, Math.max(0, a)) : 1,
      depthWrite: !clear,
      alphaTest: holes ? Math.min(0.99, Math.max(0.01, number(['_Cutoff', '_AlphaCutoff', '_AlphaClipThreshold', '_AlphaClip'], 0.5))) : 0,
      side: both ? DoubleSide : number(['_Cull', '_CullMode'], 2) === 1 ? BackSide : FrontSide,
      ...(adding ? { blending: AdditiveBlending } : {}),
    }
    if (unlit) return new MeshBasicMaterial(common)

    const made = new MeshStandardMaterial(common)
    const channels: Channels = {}
    // Whatever map it is: Unity moves all of them the way it moves the first.
    const place = base ?? { scale: [1, 1], offset: [0, 0] } as Pick<Slot, 'scale' | 'offset'>
    const map = async (s: Slot | null, asColor = false) => s && await this.texture(s, place, asColor)

    const bumps = slot('_BumpMap', '_NormalMap') ?? (other ? slot('_Normal', '_NormalTex', '_BumpTex', '_Normals') : null)
    if (bumps) {
      const how = await this.project.importer(bumps.guid)
      const strength = number(['_BumpScale', '_NormalScale', '_NormalStrength'], 1)
      if (asNumber(asMap(how.bumpmap).convertToNormalMap) === 1) {
        made.bumpMap = await map(bumps)
        made.bumpScale = strength * asNumber(asMap(how.bumpmap).heightScale, 0.25) * 4
      } else {
        made.normalMap = await map(bumps)
        made.normalScale.set(strength, asNumber(how.flipGreenChannel) === 1 ? -strength : strength)
      }
    }

    const specular = family === 'hdrp' ? number(['_MaterialID'], 1) === 4 : builtIn ? id === '45' || (id !== '46' && m.colors.has('_SpecColor')) : family === 'urp' && number(['_WorkflowMode'], 1) === 0
    const mask = family === 'hdrp' ? slot('_MaskMap') : null
    const metals = mask ?? slot(specular ? '_SpecGlossMap' : '_MetallicGlossMap')
    const smoothness = number(family === 'standard' ? ['_Glossiness', '_Shininess'] : ['_Smoothness', '_Glossiness'], other && !m.numbers.has('_Roughness') ? 0.3 : 0.5)
    made.metalness = specular ? 0 : Math.min(1, Math.max(0, number(['_Metallic', '_Metalness'], 0)))
    made.roughness = 1 - Math.min(1, Math.max(0, other && m.numbers.has('_Roughness') ? 1 - m.numbers.get('_Roughness')! : smoothness))
    if (builtIn && id !== '45' && id !== '46' && !m.numbers.has('_Shininess')) made.roughness = 1
    // Which way round they are, only HDRP lets the person say.
    const between = (name: string, most: number): [number, number] => [number([`${name}RemapMin`], 0), number([`${name}RemapMax`], most)]
    if (metals) {
      const texture = await map(metals)
      if (!specular) {
        made.metalnessMap = texture
        made.metalness = 1
        channels.metal = mask ? between('_Metallic', 1) : [0, 1]
      }
      made.roughnessMap = texture
      channels.smooth = mask ? between('_Smoothness', 1) : [0, family === 'standard' ? number(['_GlossMapScale'], 1) : smoothness]
    }
    if (made.map && !mask && (m.keywords.has('_SMOOTHNESS_TEXTURE_ALBEDO_CHANNEL_A') || number(['_SmoothnessTextureChannel'], 0) === 1)) {
      made.roughnessMap = made.map
      channels.smooth = [0, family === 'standard' ? number(['_GlossMapScale'], 1) : smoothness]
    }
    if (specular && !metals) {
      // Light that comes back coloured is what makes a metal one.
      const [sr, sg, sb] = color('_SpecColor') ?? [0.2, 0.2, 0.2]
      const back = srgb(sr, sg, sb)
      const metal = Math.min(1, Math.max(0, (Math.max(back.r, back.g, back.b) - 0.1) / 0.4))
      made.color.lerp(back, metal)
      made.metalness = metal
    }
    const shade = mask ?? slot('_OcclusionMap')
    if (shade) {
      made.aoMap = await map(shade)
      made.aoMapIntensity = mask ? 1 : Math.min(1, Math.max(0, number(['_OcclusionStrength'], 1)))
      channels.shade = mask ? between('_AO', 1) : [0, 1]
    }

    const glow = slot('_EmissionMap', '_EmissiveColorMap')
    const light = family === 'hdrp' ? color('_EmissiveColorLDR', '_EmissiveColor') : color('_EmissionColor')
    if (light && Math.max(light[0], light[1], light[2]) > 0 && (family === 'hdrp' || m.keywords.has('_EMISSION') || (other && glow && !m.dark))) {
      const [er, eg, eb] = light
      const most = Math.max(1, er, eg, eb)
      made.emissive = srgb(er / most, eg / most, eb / most)
      made.emissiveIntensity = Math.min(4, most)
      made.emissiveMap = await map(glow, true)
    }
    // Many low-poly packs paint their colours on the vertices, and only their own shaders show them.
    made.userData = { ...(Object.keys(channels).length ? { unity: channels } : {}), ...(other && !made.map ? { painted: true } : {}) }
    return made
  }

  /** A picture, laid out as `place` says. */
  private texture(slot: Slot, place: Pick<Slot, 'scale' | 'offset'>, asColor: boolean): Promise<Texture> {
    const key = [slot.guid, asColor, place.scale, place.offset].join(' ')
    let found = this.textures.get(key)
    if (!found) this.textures.set(key, found = this.load(slot.guid, place, asColor))
    return found
  }

  private async load(guid: string, place: Pick<Slot, 'scale' | 'offset'>, asColor: boolean): Promise<Texture> {
    const how = await this.project.importer(guid)
    const settings = asMap(how.textureSettings)
    // `load.ts` gives it its picture.
    const texture = new Texture({ ref: byGuid(guid) } as never)
    const wrap = (v: Yaml | undefined) => ([RepeatWrapping, ClampToEdgeWrapping, MirroredRepeatWrapping, MirroredRepeatWrapping] as const)[asNumber(v ?? settings.wrapMode)] ?? RepeatWrapping
    texture.wrapS = wrap(settings.wrapU)
    texture.wrapT = wrap(settings.wrapV)
    texture.repeat.set(...place.scale)
    texture.offset.set(...place.offset)
    const sharp = asNumber(settings.filterMode, 1) === 0
    if (sharp) {
      texture.magFilter = NearestFilter
      texture.minFilter = NearestMipmapLinearFilter
    }
    if (asNumber(asMap(how.mipmaps).enableMipMap, 1) === 0) {
      texture.minFilter = sharp ? NearestFilter : LinearFilter
      texture.generateMipmaps = false
    }
    if (asColor) texture.colorSpace = SRGBColorSpace
    return texture
  }
}

const TINTS = ['_MainColor', '_AlbedoColor', '_DiffuseColor', '_BaseTint', '_Tint', '_TintColor', '_ColorTint', '_MainTint']

/** The texture a shader nobody knows most likely has its colours from. */
function baseOf(m: Saved): string {
  const there = [...m.textures].filter(([, t]) => t).map(([name]) => name)
  return ['_BaseMap', '_BaseColorMap', '_MainTex', '_BaseTexture', '_BaseTex', '_Albedo', '_AlbedoMap', '_AlbedoTex', '_Diffuse', '_DiffuseMap'].find(n => there.includes(n))
    ?? there.find(n => /albedo|base|diffuse|main|colou?r/i.test(n) && !NOT_BASE.test(n))
    ?? there.find(n => !NOT_BASE.test(n)) ?? ''
}

/** A `.mat` may begin with something a render pipeline wrote down for itself. */
const pick = (docs: UnityDoc[], id: string) => docs.find(d => d.cls === MATERIAL && d.id === id) ?? docs.find(d => d.cls === MATERIAL)

function srgb(r: number, g: number, b: number): Color {
  const fine = (v: number) => Math.min(16, Math.max(0, v))
  return new Color().setRGB(fine(r), fine(g), fine(b), SRGBColorSpace)
}

export const plain = (): Material => new MeshStandardMaterial({ color: PLAIN, roughness: 0.6 })

const painted = new WeakMap<Material, Material>()
/** The same material, with the colours painted on this shape's vertices if it is one that shows them. */
export function onShape(material: Material, geometry: BufferGeometry): Material {
  if (!material.userData.painted || !geometry.hasAttribute('color')) return material
  let other = painted.get(material)
  if (!other) {
    painted.set(material, other = material.clone())
    other.vertexColors = true
  }
  return other
}

/** The first material in a file that is one. */
export function firstMaterial(bytes: ArrayBuffer): UnityDoc {
  const doc = pick(unityDocs(bytes), '')
  if (!doc) throw new ViewerError('There is no material in this file.')
  return doc
}

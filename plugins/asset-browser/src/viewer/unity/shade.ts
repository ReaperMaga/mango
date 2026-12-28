/**
 * Unity keeps other things in a texture's channels than three does: metal in red, smoothness in alpha, shade in green. A material says
 * so in `userData.unity`, and here its shader learns it. In the window, not the worker: functions do not travel.
 */
import { ShaderChunk, type Material, type MeshStandardMaterial } from 'three'

/** What the lowest and the highest value in a channel stand for. */
type Range = [number, number]
export interface Channels { metal?: Range; smooth?: Range; shade?: Range }

/** Around what a file says, which may be anything. */
const range = (v: unknown): Range | null => (Array.isArray(v) && v.length === 2 && v.every(n => typeof n === 'number' && Number.isFinite(n)) ? [v[0], v[1]] : null)

export function shadeAsUnity(material: Material): void {
  const wish = material.userData.unity as Channels | undefined
  if (!wish || !(material as MeshStandardMaterial).isMeshStandardMaterial) return
  const own = material as MeshStandardMaterial
  const metal = own.metalnessMap && range(wish.metal), smooth = own.roughnessMap && range(wish.smooth), shade = own.aoMap && range(wish.shade)
  // The picture that says where it is metal is not here: it is not metal all over.
  if (wish.metal && !metal) own.metalness = 0
  if (wish.smooth && !smooth) own.roughness = 0.6
  if (!metal && !smooth && !shade) return
  material.onBeforeCompile = shader => {
    const { uniforms } = shader
    let head = ''
    let text = shader.fragmentShader
    const swap = (part: string, name: string, value: Range | null, line: string) => {
      if (!value) return
      uniforms[name] = { value }
      head += `uniform vec2 ${name};\n`
      text = text.replace(`#include <${part}>`, line)
    }
    swap('metalnessmap_fragment', 'unityMetal', metal, `
      float metalnessFactor = metalness;
      #ifdef USE_METALNESSMAP
        metalnessFactor = mix(unityMetal.x, unityMetal.y, texture2D(metalnessMap, vMetalnessMapUv).r);
      #endif`)
    swap('roughnessmap_fragment', 'unitySmooth', smooth, `
      float roughnessFactor = roughness;
      #ifdef USE_ROUGHNESSMAP
        roughnessFactor = 1.0 - clamp(mix(unitySmooth.x, unitySmooth.y, texture2D(roughnessMap, vRoughnessMapUv).a), 0.0, 1.0);
      #endif`)
    if (shade) {
      uniforms.unityShade = { value: shade }
      head += 'uniform vec2 unityShade;\n'
      text = text.replace('#include <aomap_fragment>', ShaderChunk.aomap_fragment.replace('texture2D( aoMap, vAoMapUv ).r', 'mix(unityShade.x, unityShade.y, texture2D( aoMap, vAoMapUv ).g)'))
    }
    shader.fragmentShader = head + text
  }
  // three would take all of them for the same shader.
  material.customProgramCacheKey = () => `unity ${!!metal} ${!!smooth} ${!!shade}`
}

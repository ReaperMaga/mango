// Geometry in metres. The room is batched after construction, separately from moving parts.
import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function art(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D, width: number, height: number) => void,
) {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  const context = c.getContext('2d')
  if (!context) throw new Error('Canvas 2D context unavailable')
  draw(context, width, height)
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.anisotropy = 4
  return map
}

type Finish = T.MeshBasicMaterial | T.MeshStandardMaterial
type Paint = number | Finish

// Construction caches belong to a single studio. After batching, only the
// scene retains GPU resources, so each canvas can dispose of its own meshes.
export function createShapes() {
  const materials = new Map<number, T.MeshStandardMaterial>(),
    geometries = new Map<string, T.BufferGeometry>()
  const lights = new Map<number, T.MeshBasicMaterial>()
  const remember = <K, V>(cache: Map<K, V>, key: K, build: () => V) => {
    if (!cache.has(key)) cache.set(key, build())
    return cache.get(key)!
  }
  const solid = (color: number) =>
    remember(materials, color, () => new T.MeshStandardMaterial({ color, roughness: 0.74 }))
  const lit = (color: number) => remember(lights, color, () => new T.MeshBasicMaterial({ color }))
  function group(parent: T.Group, x = 0, y = 0, z = 0, angle = 0) {
    const g = new T.Group()
    g.position.set(x, y, z)
    g.rotation.y = angle
    parent.add(g)
    return g
  }
  function mesh(parent: T.Group, geometry: T.BufferGeometry, paint: Paint, x: number, y: number, z: number) {
    const o = new T.Mesh(geometry, typeof paint === 'number' ? solid(paint) : paint)
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = o.material instanceof T.MeshStandardMaterial
    parent.add(o)
    return o
  }
  function box(
    parent: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    paint: Paint,
    r = 0,
  ) {
    const geo = remember(geometries, [w, h, d, r].join(), () =>
      r ? new RoundedBoxGeometry(w, h, d, r > 0.08 ? 2 : 1, r) : new T.BoxGeometry(w, h, d),
    )
    return mesh(parent, geo, paint, x, y, z)
  }
  function tube(
    parent: T.Group,
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    paint: Paint,
    base = radius,
    sides = 16,
  ) {
    const geo = remember(
      geometries,
      't' + [radius, base, height, sides].join(),
      () => new T.CylinderGeometry(radius, base, height, sides),
    )
    return mesh(parent, geo, paint, x, y, z)
  }
  function ball(parent: T.Group, x: number, y: number, z: number, w: number, h: number, d: number, paint: Paint) {
    const geo = remember(geometries, 'ball', () => new T.SphereGeometry(1, 12, 8))
    const o = mesh(parent, geo, paint, x, y, z)
    o.scale.set(w, h, d)
    return o
  }
  function panel(
    parent: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    map: T.Texture,
    options: T.MeshBasicMaterialParameters = {},
  ) {
    const paint = new T.MeshBasicMaterial({ map, ...options })
    const geo = remember(geometries, 'p' + [w, h].join(), () => new T.PlaneGeometry(w, h))
    return mesh(parent, geo, paint, x, y, z)
  }
  let fade: T.CanvasTexture | undefined
  function glow(
    parent: T.Group,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    color: number,
    opacity: number,
    flat = false,
  ) {
    fade ??= art(128, 128, c => {
      const grad = c.createRadialGradient(64, 64, 0, 64, 64, 64)
      for (const [stop, alpha] of [
        [0, 1],
        [0.22, 0.78],
        [0.52, 0.32],
        [0.8, 0.07],
        [1, 0],
      ] as const)
        grad.addColorStop(stop, 'rgba(255,255,255,' + alpha + ')')
      c.fillStyle = grad
      c.fillRect(0, 0, 128, 128)
    })
    const p = panel(parent, x, y, z, w, h, fade, {
      color,
      opacity,
      transparent: true,
      depthWrite: false,
      blending: color === 0 ? T.NormalBlending : T.AdditiveBlending,
    })
    if (flat) p.rotation.x = -Math.PI / 2
    return p
  }
  function shade(parent: T.Group, x: number, y: number, z: number, w: number, h: number, opacity = 0.52) {
    return glow(parent, x, y, z, w, h, 0, opacity, true)
  }

  // Bake transforms and paint into vertex colours. Leave textured surfaces and lights alone.
  function batch(root: T.Group) {
    root.updateMatrixWorld(true)
    const bins = new Map<string, { sample: T.Mesh<T.BufferGeometry, Finish>; geos: T.BufferGeometry[] }>(),
      parts: T.Mesh[] = []
    root.traverse(o => {
      if (!(o instanceof T.Mesh)) return
      const material: unknown = o.material
      if (
        !(material instanceof T.MeshStandardMaterial || material instanceof T.MeshBasicMaterial) ||
        material.map ||
        material.transparent
      )
        return
      const key = [o.castShadow, material.type].join()
      if (!bins.has(key)) bins.set(key, { sample: o, geos: [] })
      const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
      g.applyMatrix4(o.matrixWorld)
      const rgb = new Float32Array(g.getAttribute('position').count * 3)
      for (let i = 0; i < rgb.length; i += 3) material.color.toArray(rgb, i)
      g.setAttribute('color', new T.BufferAttribute(rgb, 3))
      bins.get(key)!.geos.push(g)
      parts.push(o)
    })
    parts.forEach(o => o.removeFromParent())
    for (const { sample, geos } of bins.values()) {
      const mat = sample.material.clone()
      mat.vertexColors = true
      mat.color.set(0xffffff)
      mesh(root, mergeGeometries(geos), mat, 0, 0, 0).castShadow = sample.castShadow
    }
  }

  return { box, ball, tube, group, glow, shade, panel, mesh, batch, lit }
}

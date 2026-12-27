/** What every model is seen with: the renderer's settings, the light, and where the camera goes. */
import {
  DirectionalLight, NeutralToneMapping, PMREMGenerator, PerspectiveCamera, Scene, SRGBColorSpace, Vector3, WebGLRenderer, type WebGLRenderTarget,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { ViewerError } from './formats.ts'

export function makeRenderer(): WebGLRenderer {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default' })
  } catch {
    throw new ViewerError("Models can't be shown: this computer's graphics (WebGL) could not be started.")
  }
  renderer.outputColorSpace = SRGBColorSpace
  // Made to keep a texture's colours as they were painted.
  renderer.toneMapping = NeutralToneMapping
  // Reading a program's log back waits for the graphics driver.
  renderer.debug.checkShaderErrors = false
  return renderer
}

/** `forceContextLoss` gives the context back at once; browsers allow a page only a few. */
export function endRenderer(renderer: WebGLRenderer): void {
  renderer.dispose()
  renderer.forceContextLoss()
  renderer.domElement.remove()
}

/** A plain room as the light around the model. Its pictures live on the graphics card: made again after a lost context. */
export function surround(renderer: WebGLRenderer): WebGLRenderTarget {
  const room = new RoomEnvironment()
  const generator = new PMREMGenerator(renderer)
  const target = generator.fromScene(room, 0.04)
  generator.dispose()
  room.dispose()
  return target
}

export function lit(scene: Scene): void {
  const key = new DirectionalLight(0xffffff, 0.9)
  key.position.set(-1.5, 3, 2.5)
  scene.add(key)
  scene.environmentIntensity = 0.62
}

/** From the front, a little to the right and above. */
export const VIEW = new Vector3(0.62, 0.42, 1).normalize()

/**
 * Puts the camera, looking along `-from`, as close as it gets with every point (x, y, z in a row) in the picture, and
 * the model in its middle. `margin`: of the picture, left free on each side. Returns what it looks at.
 */
export function fit(camera: PerspectiveCamera, points: ArrayLike<number>, from: Vector3, margin: number): Vector3 {
  const back = from.clone().normalize()
  const right = new Vector3(0, 1, 0).cross(back).normalize()
  const up = back.clone().cross(right)
  const tan = Math.tan((camera.fov * Math.PI) / 360) * (1 - 2 * margin)
  const slope = [tan * camera.aspect, tan] as const
  const high = [-Infinity, -Infinity], low = [Infinity, Infinity]
  let near = -Infinity, far = Infinity
  const p = new Vector3()
  for (let i = 0; i + 2 < points.length; i += 3) {
    p.set(points[i]!, points[i + 1]!, points[i + 2]!)
    const z = p.dot(back)
    near = Math.max(near, z)
    far = Math.min(far, z)
    for (const k of [0, 1] as const) {
      const v = p.dot(k ? up : right)
      high[k] = Math.max(high[k]!, v + slope[k] * z)
      low[k] = Math.min(low[k]!, v - slope[k] * z)
    }
  }
  if (!Number.isFinite(near)) { near = far = 0; high.fill(1); low.fill(-1) }
  const z = Math.max((high[0]! - low[0]!) / (2 * slope[0]), (high[1]! - low[1]!) / (2 * slope[1]), near + 1e-4)
  const x = (high[0]! + low[0]!) / 2, y = (high[1]! + low[1]!) / 2
  const place = (depth: number) => new Vector3().addScaledVector(right, x).addScaledVector(up, y).addScaledVector(back, depth)
  const target = place((near + far) / 2)
  camera.position.copy(place(z))
  camera.up.set(0, 1, 0)
  camera.lookAt(target)
  camera.updateMatrixWorld()
  return target
}

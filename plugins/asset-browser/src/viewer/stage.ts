/** What every model is seen with: the renderer's settings, the light, and where the camera goes. */
import {
  DirectionalLight, Mesh, NeutralToneMapping, OrthographicCamera, PMREMGenerator, PerspectiveCamera, PlaneGeometry, RawShaderMaterial, Scene,
  SRGBColorSpace, Vector3, WebGLRenderer, WebGLRenderTarget,
} from 'three'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { throwIfAborted, ViewerError } from './formats.ts'

/** `keeps`: its picture is still there after the task that drew it. */
export function makeRenderer(keeps = false): WebGLRenderer {
  let renderer: WebGLRenderer
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'default', preserveDrawingBuffer: keeps })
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

/** Until the graphics card is done with everything asked of it: whoever copies the picture before that stops the window for as long. */
export async function drawn(renderer: WebGLRenderer, signal?: AbortSignal): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext
  const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
  if (!done) return
  gl.flush()
  try {
    do {
      await new Promise(resolve => setTimeout(resolve, 4))
      throwIfAborted(signal)
    } while (gl.clientWaitSync(done, 0, 0) === gl.TIMEOUT_EXPIRED)
  } finally {
    gl.deleteSync(done)
  }
}

const TRIAL = 512
let slow: Promise<boolean> | undefined

/**
 * Whether the processor does the graphics card's work here, as in a virtual machine or over a remote desktop. Browsers do not
 * say, so a small picture that takes some arithmetic is drawn, and timed: a graphics card is done with it at once.
 */
export function drawsSlowly(renderer: WebGLRenderer): Promise<boolean> {
  // Timers are slowed down in a window nobody sees: they would tell nothing.
  if (!slow && document.visibilityState === 'hidden') return Promise.resolve(false)
  return slow ??= trial(renderer).catch(() => false)
}

async function trial(renderer: WebGLRenderer): Promise<boolean> {
  const material = new RawShaderMaterial({
    vertexShader: 'in vec3 position; void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `precision highp float; out vec4 color;
      void main() {
        vec2 p = gl_FragCoord.xy * 0.01;
        for (int i = 0; i < 200; i++) p = sin(p.yx * 1.7 + vec2(0.3, 1.1)) + 0.5 * p;
        color = vec4(p, 0.0, 1.0);
      }`,
    glslVersion: '300 es',
    depthTest: false,
    depthWrite: false,
  })
  const quad = new Mesh(new PlaneGeometry(2, 2), material)
  quad.frustumCulled = false
  const scene = new Scene().add(quad)
  const target = new WebGLRenderTarget(TRIAL, TRIAL, { depthBuffer: false })
  try {
    let best = Infinity
    // The first one has the shader compiled as well.
    for (let i = 0; i < 3; i++) {
      const before = renderer.getRenderTarget()
      const began = performance.now()
      renderer.setRenderTarget(target)
      renderer.render(scene, new OrthographicCamera())
      renderer.setRenderTarget(before)
      await drawn(renderer)
      if (i) best = Math.min(best, performance.now() - began)
    }
    return best > 25
  } finally {
    target.dispose()
    material.dispose()
    quad.geometry.dispose()
  }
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

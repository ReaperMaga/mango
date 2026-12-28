/** The one renderer nobody sees: thumbnails are drawn with it, and pictures only a graphics card can read are read back. */
import {
  CompressedTexture, FloatType, HalfFloatType, LinearFilter, Mesh, NoColorSpace, NoBlending, OrthographicCamera, PerspectiveCamera, PlaneGeometry,
  RawShaderMaterial, RGB_BPTC_SIGNED_Format, RGB_BPTC_UNSIGNED_Format, RGBA_BPTC_Format, Scene, UnsignedInt101111Type,
  UnsignedInt5999Type, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three'
import type { Pixels } from './blend.ts'
import type { Blocks } from './dds.ts'
import { checkSize, ViewerError } from './formats.ts'
import { crop } from './pixels.ts'
import { endRenderer, lit, makeRenderer, surround } from './stage.ts'

const IDLE = 10_000

export class Offscreen {
  private made: { renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera; around: WebGLRenderTarget } | null = null
  private users = 0
  private timer: ReturnType<typeof setTimeout> | undefined
  private readonly onRelease: () => void

  constructor(onRelease: () => void) {
    this.onRelease = onRelease
  }

  /** The renderer stays while `work` runs, and some seconds after the last one. */
  async use<T>(work: (stage: { renderer: WebGLRenderer; scene: Scene; camera: PerspectiveCamera }) => Promise<T> | T): Promise<T> {
    clearTimeout(this.timer)
    this.users++
    try {
      // The browser took it away (sleep, a driver's restart): a new one is simpler than waiting for it.
      if (this.made?.renderer.getContext().isContextLost()) this.release()
      if (!this.made) {
        const renderer = makeRenderer(true)
        renderer.setClearColor(0x000000, 0)
        const scene = new Scene()
        const around = surround(renderer)
        scene.environment = around.texture
        lit(scene)
        this.made = { renderer, scene, camera: new PerspectiveCamera(28, 1, 0.01, 100), around }
      }
      return await work(this.made)
    } finally {
      this.users--
      clearTimeout(this.timer)
      this.timer = setTimeout(() => this.release(), IDLE)
    }
  }

  release(force = false): void {
    if (this.users > 1 && !force) return
    clearTimeout(this.timer)
    if (!this.made) return
    this.made.around.dispose()
    endRenderer(this.made.renderer)
    this.made = null
    this.onRelease()
  }

  blocks(from: Blocks): Promise<Pixels> {
    return this.use(({ renderer }) => {
      if (!renderer.extensions.has('EXT_texture_compression_bptc')) throw new ViewerError("This computer's graphics can't read this texture's compression.")
      const format = from.format === 'bc7' ? RGBA_BPTC_Format : from.format === 'bc6s' ? RGB_BPTC_SIGNED_Format : RGB_BPTC_UNSIGNED_Format
      // WebGL takes whole blocks only; what the last ones have too much is cut off after.
      const width = Math.ceil(from.width / 4) * 4, height = Math.ceil(from.height / 4) * 4
      const texture = new CompressedTexture([{ data: from.blocks, width, height }], width, height, format)
      const whole = read(renderer, texture, from.format !== 'bc7')
      return crop(whole, Math.round((from.width * whole.width) / width), Math.round((from.height * whole.height) / height))
    })
  }

  texture(texture: Texture): Promise<Pixels> {
    return this.use(({ renderer }) => read(renderer, texture, false))
  }
}

const HDR_FORMATS: number[] = [RGB_BPTC_SIGNED_Format, RGB_BPTC_UNSIGNED_Format]
const HDR_TYPES: number[] = [HalfFloatType, FloatType, UnsignedInt5999Type, UnsignedInt101111Type]

/** Draws the texture as it is into a picture of its own size, and frees it. The top row comes first, as these formats keep it. */
function read(renderer: WebGLRenderer, texture: Texture, light: boolean): Pixels {
  const { width, height } = texture.image as { width: number; height: number }
  const max = renderer.capabilities.maxTextureSize
  const kind = texture as Texture & { isCompressedCubeTexture?: boolean; isCompressedArrayTexture?: boolean; isData3DTexture?: boolean }
  if (kind.isCompressedCubeTexture || kind.isCompressedArrayTexture || kind.isData3DTexture || !width) {
    texture.dispose()
    throw new ViewerError("Cube, array and 3D textures can't be shown.")
  }
  checkSize(width, height)
  if (Math.max(width, height) > max) {
    texture.dispose()
    throw new ViewerError("This picture is larger than this computer's graphics can show.")
  }
  const hdr = light || HDR_FORMATS.includes(texture.format) || HDR_TYPES.includes(texture.type)
  // Reading a large picture back stops the window until it is done: 4096 is more than any screen here shows.
  const by = Math.max(1, Math.max(width, height) / 4096)
  const size = { width: Math.max(1, Math.round(width / by)), height: Math.max(1, Math.round(height / by)) }
  texture.colorSpace = NoColorSpace
  texture.minFilter = texture.magFilter = LinearFilter
  texture.needsUpdate = true
  const material = new RawShaderMaterial({
    uniforms: { map: { value: texture } },
    defines: hdr ? { LIGHT: '' } : {},
    vertexShader: 'in vec3 position; in vec2 uv; out vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: `precision highp float; uniform sampler2D map; in vec2 at; out vec4 color;
      void main() {
        color = texture(map, at);
        #ifdef LIGHT
          vec3 c = max(color.rgb, 0.0);
          float low = min(c.r, min(c.g, c.b));
          c -= low < 0.08 ? low - 6.25 * low * low : 0.04;
          float peak = max(c.r, max(c.g, c.b));
          if (peak > 0.76) {
            float next = 1.0 - 0.0576 / (peak - 0.52);
            c = mix(c * next / peak, vec3(next), 1.0 - 1.0 / (0.15 * (peak - next) + 1.0));
          }
          color = vec4(mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)), 1.0);
        #endif
      }`,
    glslVersion: '300 es',
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  })
  const plane = new PlaneGeometry(2, 2)
  const quad = new Mesh(plane, material)
  quad.frustumCulled = false
  const scene = new Scene()
  scene.add(quad)
  const target = new WebGLRenderTarget(size.width, size.height, { depthBuffer: false })
  const before = renderer.getRenderTarget()
  try {
    renderer.setRenderTarget(target)
    renderer.render(scene, new OrthographicCamera())
    const data = new Uint8ClampedArray(size.width * size.height * 4)
    renderer.readRenderTargetPixels(target, 0, 0, size.width, size.height, new Uint8Array(data.buffer))
    return { ...size, data }
  } finally {
    renderer.setRenderTarget(before)
    target.dispose()
    material.dispose()
    plane.dispose()
    texture.dispose()
  }
}

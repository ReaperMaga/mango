/** A model to turn and look at. Draws a frame only when something changed. */
import {
  AnimationMixer, Color, DoubleSide, Group, LoopRepeat, MeshBasicMaterial, MeshNormalMaterial, MeshStandardMaterial, PerspectiveCamera, Raycaster,
  Scene, SkeletonHelper, Vector2, Vector3, type AnimationAction, type Material, type WebGLRenderer, type WebGLRenderTarget,
} from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { abortError, bounded, throwIfAborted } from './formats.ts'
import { gridStep, makeGrid } from './grid.ts'
import { loadModel, releaseShaders, type Loaded } from './load.ts'
import { materialsOf, texturesOf } from './pack.ts'
import type { PictureTools } from './pictures.ts'
import { endRenderer, fit, lit, makeRenderer, surround, VIEW } from './stage.ts'
import type { Clip, ModelSource, ModelView, Shading } from './types.ts'

const TEXTURE_SIDE = 4096
const TIME_EVERY = 100
const breath = () => new Promise<void>(resolve => setTimeout(resolve))

/** Any colour CSS can write, as three understands it. */
function cssColor(css: string): Color {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 1
  const context = canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return new Color(0x808080)
  context.fillStyle = css
  context.fillRect(0, 0, 1, 1)
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data
  return new Color().setRGB(r! / 255, g! / 255, b! / 255, 'srgb')
}

export function createModelView(el: HTMLElement, tools: PictureTools, onDispose: () => void): ModelView {
  const scene = new Scene()
  const camera = new PerspectiveCamera(35, 1, 0.001, 100)
  /**
   * Models are brought to one size (2 along their longest side) and stood in the middle: a ring of 0.001 and a city of
   * 100000 then need the same camera, the same steps of the wheel and the same depth.
   */
  const stand = new Group()
  scene.add(stand)
  lit(scene)
  const grid = makeGrid(9)
  scene.add(grid)
  const raycaster = new Raycaster()
  const framed = new Vector3()

  const clay = new MeshStandardMaterial({ color: 0xc4c1bc, roughness: 0.75, side: DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 })
  const normals = new MeshNormalMaterial({ side: DoubleSide })
  const wire = new MeshBasicMaterial({ color: 0x1d2024, wireframe: true, transparent: true, opacity: 0.45, toneMapped: false })

  let renderer: WebGLRenderer | null = null
  let around: WebGLRenderTarget | null = null
  let controls: OrbitControls | null = null
  let model: Loaded | null = null
  let skeleton: SkeletonHelper | null = null
  let mixer: AnimationMixer | null = null
  let action: AnimationAction | null = null
  let opening: AbortController | null = null

  let shading: Shading = 'full'
  let showSkeleton = false
  let turning = false
  let paused = false
  let visible = true
  let lost = false
  let gone = false
  let width = 0, height = 0
  let colors = { ground: new Color(0xffffff), line: new Color(0x808080), accent: new Color(0x808080) }
  let frameId = 0
  let before = 0
  let told = 0

  const view: ModelView = {
    async open(source, opts) {
      opening?.abort()
      const own = opening = new AbortController()
      const { signal } = own
      const stop = () => own.abort()
      if (opts?.signal?.aborted) stop()
      opts?.signal?.addEventListener('abort', stop, { once: true })
      try {
        return await open(source, signal)
      } catch (error) {
        if (!signal.aborted) throw error
        // They may still be at it, and nobody wants the result.
        tools.decoders.dispose()
        throw abortError()
      } finally {
        opts?.signal?.removeEventListener('abort', stop)
        if (opening === own) opening = null
      }
    },
    setShading(next) { shading = next; redraw() },
    setGrid(on) { grid.visible = on; redraw() },
    setSkeleton(on) { showSkeleton = on; bonesShown(); redraw() },
    setTurning(on) { turning = on; if (controls) controls.autoRotate = on; redraw() },
    setColors(css) {
      colors = { ground: cssColor(css.ground), line: cssColor(css.line), accent: cssColor(css.accent) }
      paint()
      redraw()
    },
    frame,
    play(index) {
      mixer?.stopAllAction()
      action = null
      const clip = index === null ? undefined : model?.clips[index]
      if (clip && model) {
        mixer ??= new AnimationMixer(model.root)
        action = mixer.clipAction(clip).setLoop(LoopRepeat, Infinity)
        action.play()
        mixer.update(0)
      }
      told = 0
      redraw()
    },
    setPaused(on) { paused = on; redraw() },
    seek(time) {
      if (!action || !mixer) return
      const { duration } = action.getClip()
      action.time = Math.min(Math.max(0, time), Math.max(0, duration - 1e-4))
      mixer.update(0)
      redraw()
    },
    onTime: null,
    setVisible(on) {
      visible = on
      if (on) measureElement()
      redraw()
    },
    clear() {
      opening?.abort()
      remove()
      redraw()
    },
    dispose() {
      if (gone) return
      gone = true
      opening?.abort()
      cancelAnimationFrame(frameId)
      observer.disconnect()
      remove()
      controls?.dispose()
      grid.geometry.dispose()
      for (const m of [grid.material, clay, normals, wire]) m.dispose()
      releaseShaders()
      around?.dispose()
      if (renderer) {
        renderer.domElement.removeEventListener('dblclick', focus)
        renderer.domElement.removeEventListener('webglcontextlost', onLost)
        renderer.domElement.removeEventListener('webglcontextrestored', onRestored)
        endRenderer(renderer)
      }
      renderer = null
      onDispose()
    },
  }

  // Called between layout and paint, once a frame: drawing right here leaves no frame with a stretched picture.
  const observer = new ResizeObserver(() => {
    if (measureElement()) draw()
  })
  observer.observe(el)

  function start(): WebGLRenderer {
    if (renderer) return renderer
    renderer = makeRenderer()
    const canvas = renderer.domElement
    canvas.style.cssText = 'display:block;width:100%;height:100%;touch-action:none;outline:none'
    canvas.addEventListener('webglcontextlost', onLost)
    canvas.addEventListener('webglcontextrestored', onRestored)
    canvas.addEventListener('dblclick', focus)
    around = surround(renderer)
    scene.environment = around.texture
    controls = new OrbitControls(camera, canvas)
    controls.enableDamping = true
    controls.zoomToCursor = true
    controls.minDistance = 0.02
    controls.maxDistance = 40
    controls.autoRotate = turning
    controls.autoRotateSpeed = 1.6
    controls.addEventListener('change', redraw)
    controls.addEventListener('start', redraw)
    el.append(canvas)
    paint()
    measureElement()
    return renderer
  }

  function onLost(event: Event) {
    // Without this the browser never gives it back.
    event.preventDefault()
    lost = true
  }

  function onRestored() {
    lost = false
    if (!renderer) return
    around?.dispose()
    around = surround(renderer)
    scene.environment = around.texture
    paint()
    redraw()
  }

  async function open(source: ModelSource, signal: AbortSignal) {
    remove()
    redraw()
    throwIfAborted(signal)
    const gl = start()
    const loaded = await loadModel(source, tools, { renderer: gl, side: Math.min(TEXTURE_SIDE, gl.capabilities.maxTextureSize), signal })
    try {
      throwIfAborted(signal)
      const size = loaded.box.getSize(new Vector3())
      const middle = loaded.box.getCenter(new Vector3())
      const longest = Math.max(size.x, size.y, size.z) || 1
      const scale = 2 / longest
      stand.scale.setScalar(scale)
      stand.position.copy(middle).multiplyScalar(-scale)
      stand.updateMatrixWorld()
      const step = gridStep(Math.max(size.x, size.z) || longest) * scale
      grid.position.y = -size.y * scale / 2 - 0.0005
      // The lines go through the file's own zero.
      Object.assign(grid.material.uniforms.origin!, { value: [((-middle.x * scale) % (step * 5)), ((-middle.z * scale) % (step * 5))] })
      grid.material.uniforms.step!.value = step

      const anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy())
      const textures = new Set<import('three').Texture>()
      loaded.root.traverse(node => {
        for (const material of materialsOf(node)) for (const [, texture] of texturesOf(material)) textures.add(texture)
      })
      stand.add(loaded.root)
      // One after the other, with room between them: all of them inside the first frame would stop the window.
      for (const texture of textures) {
        texture.anisotropy = anisotropy
        gl.initTexture(texture)
        await breath()
        throwIfAborted(signal)
      }
      stand.updateMatrixWorld(true)
      if (!lost) await bounded(gl.compileAsync(stand, camera, scene), signal, 20_000).catch(error => { if (signal.aborted) throw error })
      throwIfAborted(signal)
    } catch (error) {
      stand.remove(loaded.root)
      loaded.dispose()
      throw error
    }
    model = loaded
    bonesShown()
    frame()
    const clips: Clip[] = loaded.clips.map((c, i) => ({ name: c.name || `Clip ${i + 1}`, duration: c.duration }))
    return { info: loaded.info, clips, missing: loaded.missing }
  }

  function remove() {
    mixer?.stopAllAction()
    if (mixer && model) mixer.uncacheRoot(model.root)
    mixer = action = null
    bonesShown(false)
    if (model) {
      stand.remove(model.root)
      model.dispose()
      model = null
      renderer?.renderLists.dispose()
    }
  }

  function bonesShown(on = showSkeleton) {
    if (skeleton && (!on || skeleton.root !== model?.root)) {
      skeleton.removeFromParent()
      skeleton.dispose()
      skeleton = null
    }
    if (!on || skeleton || !model?.info.bones) return
    skeleton = new SkeletonHelper(model.root)
    skeleton.frustumCulled = false
    skeleton.renderOrder = 2
    ;(skeleton.material as Material).allowOverride = false
    skeleton.setColors(colors.accent, colors.accent)
    scene.add(skeleton)
  }

  function paint() {
    renderer?.setClearColor(colors.ground, 1)
    grid.material.uniforms.line!.value = colors.line
    skeleton?.setColors(colors.accent, colors.accent)
  }

  function frame() {
    if (!model) return
    const points = new Float32Array(model.points.length)
    const p = new Vector3()
    for (let i = 0; i < points.length; i += 3) p.fromArray(model.points, i).applyMatrix4(stand.matrixWorld).toArray(points, i)
    if (controls) {
      // What is left of a turn would carry the view on from its new place: it ends here.
      controls.enableDamping = false
      controls.update()
      controls.target.copy(fit(camera, points, VIEW, 0.12))
      controls.update()
      controls.enableDamping = true
    }
    framed.copy(camera.position)
    redraw()
  }

  /** The point under the pointer becomes the one the view turns around. */
  function focus(event: MouseEvent) {
    if (!model || !controls) return
    const box = el.getBoundingClientRect()
    raycaster.setFromCamera(new Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), camera)
    raycaster.params.Points.threshold = 0.01
    const hit = raycaster.intersectObject(model.root, true)[0]
    if (!hit) return
    const away = camera.position.clone().sub(controls.target)
    controls.target.copy(hit.point)
    camera.position.copy(hit.point).add(away.multiplyScalar(Math.min(1, Math.max(0.5, 0.8 / away.length()))))
    controls.update()
    redraw()
  }

  /** True when the element has another size than before. */
  function measureElement(): boolean {
    const w = el.clientWidth, h = el.clientHeight
    const ratio = Math.min(2, window.devicePixelRatio || 1)
    if (!renderer || (w === width && h === height && ratio === renderer.getPixelRatio())) return false
    width = w
    height = h
    if (!w || !h) return false
    renderer.setPixelRatio(ratio)
    renderer.setSize(w, h, false)
    const old = camera.aspect
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    // Opened before it had a size, or as a sliver: what was framed then does not fit now.
    if (model && old !== camera.aspect && !touched()) frame()
    return true
  }

  /** The person moved the camera since it was put where it is. */
  const touched = () => camera.position.distanceTo(framed) > 1e-3

  function redraw() {
    if (frameId || gone || !visible || !renderer) return
    frameId = requestAnimationFrame(now => {
      frameId = 0
      const passed = before && now - before < 250 ? (now - before) / 1000 : 1 / 60
      before = now
      if (!visible || gone) return
      measureElement()
      // `update` announces what still moves, which asks for the next frame.
      // As long to come to rest on a slow computer as on a fast one.
      if (controls) controls.dampingFactor = 1 - 0.88 ** (passed * 60)
      const moving = controls?.update(passed)
      const playing = !!action && !paused
      if (playing) {
        mixer!.update(passed)
        if (now - told >= TIME_EVERY) {
          told = now
          view.onTime?.(action!.time)
        }
      }
      draw()
      if (moving || playing || (turning && model)) redraw()
      else before = 0
    })
  }

  function draw() {
    if (!renderer || !visible || gone || lost || !width || !height) return
    const distance = camera.position.length()
    camera.near = Math.max(0.0015, (distance - 3) * 0.5)
    camera.far = distance + 14
    camera.updateProjectionMatrix()
    scene.overrideMaterial = shading === 'full' ? null : shading === 'normals' ? normals : clay
    renderer.render(scene, camera)
    if (shading === 'wire') {
      const { visible: ground } = grid
      grid.visible = false
      if (skeleton) skeleton.visible = false
      renderer.autoClear = false
      scene.overrideMaterial = wire
      renderer.render(scene, camera)
      renderer.autoClear = true
      grid.visible = ground
      if (skeleton) skeleton.visible = true
    }
    scene.overrideMaterial = null
  }

  return view
}

import * as T from 'three'
import { floorPlan, type OfficeAgent, type OfficeLabels } from '../utils/officeLayout'
import { studio } from './studio'
import { art } from './shapes'

const clamp = T.MathUtils.clamp
const home = { angle: .595, tilt: .54, zoom: 1, x: 0, y: 1.77, z: 0 }
const axes = Object.keys(home) as (keyof typeof home)[]
type Point = { x: number, y: number }

interface OfficeState {
  readonly paused: boolean
  readonly visible: boolean
  readonly member: number
  readonly working: readonly boolean[]
}

function discard(root: T.Object3D) {
  // Many desks use the same material, geometry or canvas texture.
  const resources = new Set<T.BufferGeometry | T.Material | T.Texture>()
  root.traverse(o => {
    if (!(o instanceof T.Mesh || o instanceof T.Sprite)) return
    resources.add(o.geometry)
    for (const paint of Array.isArray(o.material) ? o.material : [o.material]) {
      resources.add(paint)
      if (paint.map) resources.add(paint.map)
    }
  })
  resources.forEach(item => item.dispose())
  root.clear()
}

function lightRoom(scene: T.Scene) {
  const ambient = new T.HemisphereLight(0xf7ecff, 0xb398f4, 1.22)
  const sun = new T.DirectionalLight(0xffd095, 2.66)
  sun.position.set(4, 11, -8)
  const sky = new T.DirectionalLight(0xbedfff, .78)
  sky.position.set(5, 6, 9)
  const edge = new T.DirectionalLight(0xffa07f, .59)
  edge.position.set(-7, 4, 0)
  scene.add(ambient, sun, sky, edge)
  const positions = [[-7.3, 1.65, 4.1], [-6.94, 1.95, -1.62], [-3.04, 1.6, -.94], [-3.59, 1.31, .34]] as const
  const lamps = positions.map(([x, y, z]) => {
    const lamp = new T.PointLight(0xff9239, 3.52, 4, 1.95)
    scene.add(lamp)
    return { lamp, x, y, z }
  })
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  sun.shadow.normalBias = .018
  sun.shadow.bias = -.00022
  sun.shadow.radius = 3.25
  return { sun, lamps }
}

function fileSprite() {
  const paper = art(96, 96, c => {
    c.fillStyle = '#ffae52'
    c.beginPath()
    c.roundRect(16, 6, 64, 84, 8)
    c.fill()
    c.fillStyle = '#fff8e4'
    c.fillRect(23, 13, 50, 70)
    c.fillStyle = '#875b42'
    for (let i = 0; i < 4; i++) c.fillRect(31, 28 + i * 10, i === 3 ? 17 : 33, 4)
  })
  const parcel = new T.Sprite(new T.SpriteMaterial({ map: paper }))
  parcel.scale.setScalar(.8)
  parcel.visible = false
  return parcel
}

export function createOffice(
  canvas: HTMLCanvasElement, pins: HTMLElement, crew: readonly OfficeAgent[], labels: OfficeLabels,
  state: OfficeState, choose: (index: number) => void, reportZoom: (percent: number) => void, failed: () => void,
) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-1, 1, 1, -1, .1, 100)
  const { sun, lamps } = lightRoom(scene)
  const floor = new T.Group()
  const parcel = fileSprite()
  scene.add(floor, parcel)

  const current = { ...home }, target = { ...home }
  const point = new T.Vector3()
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
  const listeners = new AbortController()
  const { signal } = listeners
  const size = new ResizeObserver(refresh)
  const pointers = new Map<number, Point>()
  let dragging = false, pinch = 0
  let width = 0, height = 0, unit = 1
  let room: ReturnType<typeof studio>
  let plan: ReturnType<typeof floorPlan>['seats']
  let centers: Point[] = []
  let spanWidth: number, spanDepth: number
  let flight: { start: number, x: number, z: number, tx: number, tz: number } | undefined
  let frame = 0, last = 0, timer = 0, dirty = true
  let pending: WebGLSync | null = null

  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  const gl = renderer.getContext() as WebGL2RenderingContext
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFShadowMap
  renderer.shadowMap.autoUpdate = false

  function populate(team: readonly OfficeAgent[], words: OfficeLabels) {
    if (signal.aborted) return
    try {
      discard(floor)
      flight = undefined
      parcel.visible = false
      const layout = floorPlan(team)
      const { dx, dz, seats } = layout
      plan = seats
      centers = []
      spanWidth = 16.86 + dx
      spanDepth = 11.19 + dz
      const reach = 11 + Math.max(dx, dz) * .62
      Object.assign(sun.shadow.camera, { left: -reach, right: reach, bottom: -reach, top: reach, near: .5, far: 36 })
      sun.shadow.camera.updateProjectionMatrix()
      renderer.shadowMap.needsUpdate = true
      for (const { lamp, x, y, z } of lamps) lamp.position.set(x - dx / 2, y, z - dz / 2)
      room = studio(floor, team, layout, words)
      Object.assign(current, home)
      move(home)
    } catch (error) {
      fail(error)
    }
  }

  function handoff(from: number, to: number) {
    const source = plan[from], destination = plan[to]
    if (!source || !destination || reduced.matches || state.paused || !state.visible || document.hidden) return
    const [x, z] = source, [tx, tz] = destination
    flight = { start: timer, x, z, tx, tz }
  }

  function carry() {
    if (!flight) return
    const { x, z, tx, tz, start } = flight
    const u = Math.min(1, (timer - start) / 1.65)
    const t = .5 - .5 * Math.cos(u * Math.PI)
    parcel.visible = u < 1 && !state.paused && !reduced.matches
    parcel.position.set(x + (tx - x) * t, 1.58 + 2 * Math.sin(Math.PI * t), z + (tz - z) * t)
    parcel.material.rotation = (t - .5) * .8
    if (u >= 1 || reduced.matches) flight = undefined
  }

  function project(x: number, y: number, z: number) {
    point.set(x, y, z).project(camera)
    return { x: (point.x + 1) * width / 2, y: (1 - point.y) * height / 2 }
  }

  function positionPins() {
    const tight = width < 560 || unit < 35
    pins.classList.toggle('tight', tight)
    // At small scales keep every desk reachable by a status mark instead
    // of hiding as many as half the agents to fit their long names.
    pins.classList.toggle('tiny', unit < 23 && state.member < 0)
    centers = plan.map(([x, z]) => project(x, 1.35, z))
    // Read all translated names' sizes before writing positions. Give the selected desk priority.
    const markers = plan.map(([x, z], i) => {
      const pin = pins.children[i]
      if (!(pin instanceof HTMLElement)) return
      const top = project(x, 2.2, z)
      return { pin, i, x: Math.round(top.x), y: Math.round(top.y) - (tight ? 7 : 10),
        w: pin.offsetWidth, h: pin.offsetHeight }
    })
    markers.sort((a, b) => Number(b?.i === state.member) - Number(a?.i === state.member))
    const placed: (Point & { w: number, h: number })[] = []
    for (const marker of markers) {
      if (!marker) continue
      const { pin, x, y, w, h } = marker
      const show = x > w / 2 && x < width - w / 2 && y > h && y < height - 18
        && !placed.some(p => Math.abs(p.x - x) < (w + p.w) / 2 + 2 && y - h < p.y + 4 && p.y - p.h < y + 4)
      pin.style.visibility = show ? 'visible' : 'hidden'
      pin.style.left = x + 'px'
      pin.style.top = y + 'px'
      if (show) placed.push(marker)
    }
  }

  function frameRoom() {
    const { angle, zoom, x, y, z } = current
    const tilt = current.tilt + (width < 560 && height > 380 ? .13 * clamp((1.5 - zoom) * 2, 0, 1) : 0)
    const a = Math.sin(angle), b = Math.cos(angle), c = Math.sin(tilt), d = Math.cos(tilt)
    const { left, back } = room.walls
    if (left.visible !== (a > 0) || back.visible !== (b > 0)) renderer.shadowMap.needsUpdate = true
    left.visible = a > 0
    back.visible = b > 0
    const spanX = spanWidth * Math.abs(b) + spanDepth * Math.abs(a)
    const spanY = (spanDepth * Math.abs(b) + spanWidth * Math.abs(a)) * c + 5.12 * d
    const margin = width < 560 && height > 360 ? 144 : height < 570 ? 58 : 78
    unit = zoom * Math.max(1, Math.min((width - (width < 560 ? 17 : 36)) / spanX, (height - margin) / spanY))
    const hw = width / unit / 2, hh = height / unit / 2
    Object.assign(camera, { left: -hw, right: hw, top: hh, bottom: -hh })
    camera.position.set(x + a * d * 36, y + c * 36, z + b * d * 36)
    camera.lookAt(x, y, z)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    positionPins()
  }

  function refresh() {
    if (signal.aborted) return
    dirty = true
    if (!state.visible || document.hidden) {
      cancelAnimationFrame(frame)
      frame = last = 0
      return
    }
    if (!frame) frame = requestAnimationFrame(draw)
  }

  function draw(now: number) {
    frame = 0
    if (signal.aborted || !state.visible || document.hidden) return
    try {
      if (gl.isContextLost()) return fail()
      if (dirty) {
        const w = canvas.clientWidth, h = canvas.clientHeight
        if (!w || !h) return
        const ratio = Math.min(window.devicePixelRatio || 1, 2)
        if (width !== w || height !== h || renderer.getPixelRatio() !== ratio) {
          width = w
          height = h
          renderer.setDrawingBufferSize(width, height, ratio)
        }
      }
      const dt = Math.min(.25, (now - last) / 1000)
      const animate = !state.paused && !reduced.matches
      if (!dirty && !animate) return
      // Limit idle motion to 32 fps. Never queue another render behind a busy GPU.
      if ((!dirty && dt < 1 / 32) || (pending && gl.clientWaitSync(pending, 0, 0) === gl.TIMEOUT_EXPIRED)) {
        frame = requestAnimationFrame(draw)
        return
      }
      if (pending) gl.deleteSync(pending)
      pending = null
      last = now
      if (animate) timer += dt
      if (dirty) {
        dirty = false
        const blend = reduced.matches || dragging || dt > .15 ? 1 : 1 - Math.exp(-11 * dt)
        for (const key of axes) {
          const diff = target[key] - current[key]
          if (Math.abs(diff) < .00025 || blend === 1) current[key] = target[key]
          else {
            current[key] += diff * blend
            dirty = true
          }
        }
        frameRoom()
      }
      room.people.forEach((bot, i) => bot.tick(timer, !!state.working[i], state.member === i))
      carry()
      renderer.render(scene, camera)
      pending = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0)
      if (dirty || animate) frame = requestAnimationFrame(draw)
    } catch (error) {
      fail(error)
    }
  }

  function move(change: Partial<typeof home>) {
    Object.assign(target, change)
    target.zoom = clamp(target.zoom, .68, 5.25)
    target.tilt = clamp(target.tilt, .26, 1.29)
    // Take the short route on reset, even after several full orbits.
    if (change.angle !== undefined) {
      const arc = target.angle - current.angle
      target.angle = current.angle + Math.atan2(Math.sin(arc), Math.cos(arc))
    }
    if (change.zoom !== undefined) reportZoom(Math.round(target.zoom * 100))
    refresh()
  }

  function focus(index: number) {
    const seat = plan[index]
    if (!seat) return move(home)
    const [x, z, turn] = seat
    move({ x, y: 1.13, z, angle: turn ? .84 : .73, tilt: .535, zoom: 2.5 * spanWidth / 16.86 })
  }

  function hit(e: PointerEvent) {
    const rect = canvas.getBoundingClientRect()
    return centers.findIndex(p => Math.hypot(p.x - e.clientX + rect.left, p.y - e.clientY + rect.top) < unit * .78)
  }

  function distance() {
    const [p, q] = pointers.values()
    return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0
  }

  function start(e: PointerEvent) {
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (pointers.size === 2) {
      pinch = distance()
      dragging = true
    }
  }

  function drag(e: PointerEvent) {
    const p = pointers.get(e.pointerId)
    if (!p) {
      canvas.style.cursor = hit(e) >= 0 ? 'pointer' : 'grab'
      return
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y
    if (!dragging && Math.hypot(dx, dy) < 4) return
    dragging = true
    canvas.style.cursor = 'grabbing'
    p.x = e.clientX
    p.y = e.clientY
    if (pointers.size > 1) {
      const next = distance()
      if (pinch > 0) move({ zoom: target.zoom * next / pinch })
      pinch = next
    } else if (e.buttons === 2 || e.shiftKey || (target.zoom > 1.3 && !e.altKey)) {
      const a = Math.sin(target.angle), b = Math.cos(target.angle)
      const depth = dy / Math.sin(target.tilt)
      move({
        x: clamp(target.x - (dx * b + depth * a) / unit, -spanWidth / 2, spanWidth / 2),
        z: clamp(target.z + (dx * a - depth * b) / unit, -spanDepth / 2, spanDepth / 2),
      })
    } else move({ angle: target.angle - dx * .006, tilt: target.tilt + dy * .004 })
  }

  function end(e: PointerEvent) {
    if (!pointers.delete(e.pointerId)) return
    if (!dragging && e.type === 'pointerup' && e.button === 0) choose(hit(e))
    if (!pointers.size) {
      dragging = false
      canvas.style.cursor = 'grab'
    }
  }

  function dispose() {
    if (signal.aborted) return
    listeners.abort()
    cancelAnimationFrame(frame)
    size.disconnect()
    for (const id of pointers.keys()) {
      if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id)
    }
    pointers.clear()
    canvas.style.cursor = ''
    discard(scene)
    if (pending) gl.deleteSync(pending)
    sun.shadow.dispose()
    renderer.dispose()
  }

  function fail(error?: unknown) {
    if (signal.aborted) return
    if (error) console.warn('Office rendering failed', error)
    try {
      dispose()
    } finally {
      failed()
    }
  }

  canvas.addEventListener('webglcontextlost', () => fail(), { signal })
  canvas.addEventListener('pointerdown', start, { signal })
  canvas.addEventListener('pointermove', drag, { signal })
  canvas.addEventListener('pointerup', end, { signal })
  canvas.addEventListener('pointercancel', end, { signal })
  canvas.addEventListener('lostpointercapture', end, { signal })
  canvas.addEventListener('contextmenu', e => e.preventDefault(), { signal })
  canvas.addEventListener('wheel', e => {
    e.preventDefault()
    move({ zoom: target.zoom * Math.exp(-clamp(e.deltaY * .0017, -.3, .3)) })
  }, { passive: false, signal })
  reduced.addEventListener('change', refresh, { signal })
  document.addEventListener('visibilitychange', refresh, { signal })
  document.fonts.addEventListener('loadingdone', refresh, { signal })
  size.observe(canvas)
  populate(crew, labels)
  return {
    populate, refresh, focus, handoff, dispose,
    zoom: (by: number) => move({ zoom: target.zoom * by }),
    rotate: (by: number) => move({ angle: target.angle + by }),
    reset: () => move(home),
  }
}

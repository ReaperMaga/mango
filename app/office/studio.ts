import * as T from 'three'
import {
  deskPitch,
  workstation,
  type OfficeLayout,
  type OfficeAgent,
  type OfficeLabels,
} from '../utils/officeLayout'
import { createShapes } from './shapes'
import { skyline, grain, sign, clock, editor, kanban, roomSign } from './art'
import { createRobotBuilder } from './robots'

const navy = 0x23243d,
  ink = 0x171932,
  blue = 0x4c526e,
  brass = 0xd78148,
  wood = 0xd38957
const bone = 0xffe6c6
type Walls = { back: T.Group; left: T.Group }

export function studio(scene: T.Group, crew: readonly OfficeAgent[], layout: OfficeLayout, labels: OfficeLabels) {
  const { box, ball, tube, group, glow, shade, panel, mesh, batch, lit } = createShapes()
  const robot = createRobotBuilder()
  const light = lit(0xffdb94),
    ice = lit(0x87edff)
  const colors = [0xf87557, 0xffbb4a, 0xe3e1bd, 0x24bba2, 0x6982ba, 0xb36a84]
  const half = Math.PI / 2

  function plant(parent: T.Group, x: number, y: number, z: number, s: number, pot = bone) {
    const g = group(parent, x, y, z)
    g.scale.setScalar(s)
    shade(g, 0, 0.005, 0, 1.35, 1.23)
    tube(g, 0, 0.3, 0, 0.41, 0.58, pot, 0.32, 10)
    tube(g, 0, 0.58, 0, 0.43, 0.09, pot, 0.43, 10)
    tube(g, 0, 0.63, 0, 0.364, 0.02, 0x382331)
    for (let i = 0; i < 12; i++) {
      const branch = group(g, 0, 0.58, 0, i * 2.39)
      const length = 1.65 - (i % 4) * 0.21
      const tilt = 0.25 + (i % 4) * 0.27
      const leaf = group(branch, 0, 0, 0)
      leaf.rotation.z = tilt
      tube(leaf, 0, 0.27, 0, 0.02, 0.56, 0x3e7952)
      if (pot === 0xee8153 || pot === 0xed9059 || s === 0.93) {
        const blade = ball(
          leaf,
          0,
          length * 0.69,
          0,
          0.16,
          length * 0.46,
          0.075,
          [0x91c854, 0x2cab77, 0x58ab65][i % 3]!,
        )
        blade.rotation.z = 0.23
      } else {
        ball(
          leaf,
          0,
          length * 0.68,
          0,
          0.18,
          length * 0.4,
          0.084,
          [0x57ae61, 0x97cb57, 0x269261, 0x3a9952, 0x88bf4d][i % 5]!,
        )
      }
    }
  }
  function lantern(parent: T.Group, x: number, y: number, z: number, s: number) {
    const g = group(parent, x, y, z)
    g.scale.setScalar(s)
    tube(g, 0, 0.055, 0, 0.24, 0.1, navy)
    tube(g, 0, 0.49, 0, 0.038, 0.9, brass)
    tube(g, 0, 1.04, 0, 0.28, 0.46, lit(0xffd898), 0.4, 14)
    tube(g, 0, 0.832, 0, 0.4, 0.055, lit(0xfff1bc))
    tube(g, 0, 1.275, 0, 0.28, 0.028, lit(0xffbb6a))
    glow(g, 0, 1.06, 0.28, 2.4, 2.4, 0xff8a36, 0.64)
    glow(g, 0, 0.008, 0, 3.8, 3.8, 0xffa245, 0.7, true)
  }
  function shelving(g: T.Group, x: number, z: number, width: number, levels: number) {
    const shelf = group(g, x, 0, z)
    const h = levels * 0.62
    shade(shelf, 0, 0.008, 0.21, width * 1.65, 1.82, 0.77)
    box(shelf, 0, h / 2, -0.25, width, h, 0.08, 0x673e40)
    for (const s of [-1, 1]) box(shelf, s * (width / 2 - 0.055), h / 2, 0, 0.11, h, 0.66, wood, 0.02)
    for (let i = 0; i <= levels; i++) {
      const y = i * 0.62
      box(shelf, 0, y + 0.045, 0, width + 0.04, 0.09, 0.66, wood, 0.022)
      if (i === levels) break
      if (i === 0) {
        for (let j = 0; j < 3; j++) {
          box(shelf, ((j - 1) * (width - 0.2)) / 3, 0.355, 0.11, (width - 0.24) / 3, 0.52, 0.44, 0xa46047, 0.018)
          box(shelf, ((j - 1) * (width - 0.2)) / 3, 0.49, 0.361, 0.22, 0.035, 0.038, brass)
        }
      } else {
        let left = 0.19 - width / 2
        for (let j = 0; j < 8; j++) {
          if (left > width / 2 - 0.15) break
          const height = 0.3 + 0.16 * Math.abs(Math.sin(i * 12 + j))
          box(shelf, left, y + 0.09 + height / 2, 0.083, 0.125, height, 0.34, colors[(i * 4 + j) % 6]!, 0.01)
          box(shelf, left, y + 0.15, 0.256, 0.1, 0.02, 0.015, bone)
          left += 0.14
        }
        if (width > 1.92) {
          box(shelf, width / 2 - 0.47, y + 0.27, 0.064, 0.61, 0.35, 0.45, i % 2 ? blue : bone, 0.015)
          box(shelf, width / 2 - 0.47, y + 0.31, 0.293, 0.22, 0.07, 0.02, navy, 0.012)
        }
      }
    }
    return h + 0.09
  }
  function breakRoom(g: T.Group, side: T.Group) {
    const mounted = group(side, -8.02, 0, 0, half)
    const wall = group(g, -8.02, 0, 0, half)
    // Magnetic board and analog clock
    box(mounted, 2.6, 2.45, 0.09, 3.08, 1.93, 0.16, navy, 0.046)
    panel(mounted, 2.6, 2.45, 0.182, 2.9, 1.76, kanban(labels))
    box(mounted, 2.6, 1.49, 0.2, 3.06, 0.072, 0.16, wood)
    tube(mounted, 0.18, 2.97, 0.14, 0.53, 0.14, navy, 0.53, 40).rotation.x = half
    panel(mounted, 0.18, 2.97, 0.217, 1.02, 1.02, clock(), { transparent: true })
    const h = shelving(wall, 2.75, 0.41, 3.34, 2)
    plant(wall, 3.93, h, 0.4, 0.46)
    lantern(wall, 1.45, h, 0.45, 0.6)
    // Sofa on a woven rug
    const sofa = group(wall, -1.67, 0, 1)
    box(sofa, 0, 0.016, 0.88, 3.93, 0.032, 2.97, 0xac5250, 0.015)
    for (const edge of [-1, 1]) {
      for (let i = 0; i < 2; i++)
        box(sofa, 0, 0.034, 0.88 + edge * (1.36 - i * 0.105), 3.76, 0.005, 0.028, 0xffbd78)
      box(sofa, edge * 1.85, 0.034, 0.88, 0.03, 0.004, 2.78, 0xffbd78)
    }
    shade(sofa, 0, 0.039, 0, 5.1, 2.65, 0.86)
    box(sofa, 0, 0.24, 0, 3.18, 0.34, 1.42, 0x20515a, 0.12)
    box(sofa, 0, 0.78, -0.51, 3.15, 0.98, 0.46, 0x287a7a, 0.15).rotation.x = -0.12
    for (const s of [-1, 1]) {
      box(sofa, s * 0.677, 0.506, 0.16, 1.33, 0.29, 1.04, 0x42a396, 0.11)
      box(sofa, s * 1.47, 0.65, 0, 0.34, 0.64, 1.46, 0x2d8e86, 0.135)
      box(sofa, s * 0.72, 0.98, -0.31, 1.38, 0.81, 0.39, 0x36958d, 0.15).rotation.x = -0.18
      box(sofa, s * 0.937, 0.9, 0.03, 0.58, 0.54, 0.24, s > 0 ? 0xf79744 : 0xf8d689, 0.1).rotation.set(
        -0.29,
        s * -0.17,
        s * 0.18,
      )
    }
    shade(sofa, 0, 0.039, 1.6, 2.35, 1.52)
    for (const s of [-1, 1]) box(sofa, s * 0.62, 0.25, 1.6, 0.089, 0.42, 0.49, navy, 0.02)
    box(sofa, 0, 0.48, 1.6, 1.69, 0.13, 0.78, wood, 0.063)
    plant(sofa, 0.46, 0.547, 1.63, 0.32)
    for (let i = 0; i < 2; i++)
      box(sofa, -0.31, 0.577 + i * 0.063, 1.62, 0.49, 0.055, 0.34, colors[2 + i]!).rotation.y = i * 0.2
    lantern(wall, -3.94, 0, 0.58, 1.67)
    const high = shelving(wall, -4.88, 0.43, 1.02, 4)
    plant(wall, -4.88, high, 0.4, 0.45)
    plant(wall, 3.8, 0, 1.31, 0.72, 0xed9059)
    // Framed geometric mountain print
    box(mounted, -1.91, 2.72, 0.05, 2.67, 1.66, 0.08, wood, 0.035)
    box(mounted, -1.91, 2.72, 0.1, 2.56, 1.56, 0.04, bone)
    box(mounted, -1.91, 2.72, 0.129, 2.36, 1.36, 0.018, 0xf99862)
    ball(mounted, -1.41, 2.93, 0.144, 0.27, 0.27, 0.012, lit(0xffda7c))
    for (let i = 0; i < 3; i++) {
      const shape = new T.Shape()
      const base = -3.09 + i * 0.65
      shape.moveTo(base, 2.04)
      shape.lineTo(base + 0.55, 3.13 - i * 0.19)
      shape.lineTo(base + 1.06, 2.04)
      mesh(mounted, new T.ShapeGeometry(shape), [0x524568, 0x393d66, 0x326071][i]!, 0, 0, 0.16 + 0.01 * i)
    }
  }
  function shell(root: T.Group, dx: number, dz: number, walls: Walls) {
    const g = group(root, -dx / 2, 0, -dz / 2)
    const back = group(walls.back, -dx / 2, 0, -dz / 2)
    const left = group(walls.left, -dx / 2, 0, -dz / 2)
    // The cut slab exposes a narrow copper reveal and a rounded kick plate.
    box(root, 0, -0.55, 0, 16.58 + dx, 0.36, 10.94 + dz, ink, 0.12)
    box(root, 0, -0.405, 0, 16.73 + dx, 0.1, 11.06 + dz, 0x99624c, 0.04)
    box(root, 0, -0.195, 0, 16.84 + dx, 0.37, 11.18 + dz, navy, 0.095)
    box(root, 0, -0.05, 0, 16.56 + dx, 0.094, 10.92 + dz, wood, 0.033)
    const deck = mesh(
      root,
      new T.PlaneGeometry(16.49 + dx, 10.84 + dz),
      new T.MeshStandardMaterial({ map: grain(), roughness: 0.92 }),
      0,
      0,
      0,
    )
    deck.rotation.x = -half
    for (const s of [-1, 1]) {
      box(root, (7.47 + dx / 2) * s, -0.22, 5.596 + dz / 2, 0.79, 0.05, 0.01, light)
      box(root, 8.426 + dx / 2, -0.22, (4.64 + dz / 2) * s, 0.01, 0.05, 0.72, light)
    }
    for (const side of [0, 1]) {
      const wall = side ? group(left, -8.21, 0, dz / 2, half) : group(back, dx / 2, 0, -5.385)
      const w = side ? 11.12 + dz : 16.8 + dx
      box(wall, 0, 2.12, 0, w, 4.26, 0.34, side ? 0x565573 : 0x363750, 0.065).castShadow = false
      box(wall, 0, 4.27, 0, w + 0.08, 0.16, 0.395, blue, 0.048).castShadow = false
      box(wall, 0, 4.1, 0.19, w, 0.16, 0.12, navy, 0.025).castShadow = false
      box(wall, 0, 4.003, 0.234, w - 0.24, 0.04, 0.04, light)
      box(wall, 0, 0.16, 0.221, w, 0.3, 0.15, navy, 0.024)
      box(wall, 0, 0.3, 0.24, w, 0.056, 0.14, brass)
      for (const s of [-1, 1])
        box(wall, (w / 2 - 0.112) * s, 2.13, 0.052, 0.25, 4.28, 0.434, navy, 0.044).castShadow = false
      glow(wall, 0, 3.95, 0.28, w * 1.32, 1.28, 0xff9951, 0.26)
    }
    for (let i = 0; i < 25; i++)
      box(back, -7.84 + i * 0.206, 2.11, -5.16, 0.124, 3.77, 0.125, 0x905043, 0.018).castShadow = false
    box(back, -5.39, 2.85, -5.036, 4.94, 1.6, 0.16, navy, 0.07).castShadow = false
    panel(back, -5.39, 2.85, -4.94, 4.21, 1.08, sign(), { transparent: true })
    const h = shelving(g, -5.36, -4.61, 4.53, 2)
    plant(g, -3.56, h, -4.62, 0.5)
    for (let i = 0; i < 4; i++)
      box(g, -6.42, h + 0.05 + i * 0.1, -4.6, 0.7, 0.095, 0.46, colors[i]!, 0.01).rotation.y = i * 0.08
    // Tall city windows with aluminium mullions and a continuous timber sill.
    const window = group(back, 2.62 + dx / 2, 2.31, -5.1)
    box(window, 0, 0, 0, 10.86 + dx, 3.32, 0.22, ink, 0.032).castShadow = false
    panel(window, 0, 0, 0.119, 10.58 + dx, 3.04, skyline(dx))
    const panes = 5 + Math.round(dx / 2.1)
    for (let i = 0; i <= panes; i++) {
      const x = (i / panes - 0.5) * (10.6 + dx)
      box(window, x, 0, 0.157, 0.1, 3.16, 0.16, navy, 0.012).castShadow = false
      box(window, x + 0.046, 0, 0.246, 0.022, 3.16, 0.018, 0xd78c66).castShadow = false
    }
    box(window, 0, -1.63, 0.145, 10.97 + dx, 0.13, 0.58, wood, 0.044)
    box(window, 0, -1.716, 0.32, 10.9 + dx, 0.05, 0.08, light)
    glow(g, 2.6 + dx / 2, 0.014, -4.5, 15 + dx, 4, 0xff9f53, 0.58, true)
    plant(g, -1.62, 0, -4.18, 0.88)
    breakRoom(g, left)
    for (let i = 0; i < dz - 0.1; i += 4.4) {
      const library = group(g, -8.02, 0, 7.61 + i, half)
      const y = shelving(library, 0.18, 0.42, 3.25, 4)
      plant(library, -0.93, y, 0.36, 0.53)
      lantern(library, 1.26, y, 0.44, 0.67)
      plant(library, -1.27, 0, 1.58, 0.85, 0xed9059)
    }
  }
  function servers(g: T.Group) {
    const rack = group(g, 6.85, 0, -2.72, 0)
    shade(rack, 0, 0.005, 0.1, 3.3, 2.8)
    box(rack, 0, 1.28, 0, 2.26, 2.56, 1.1, navy, 0.092)
    for (const s of [-1, 1]) {
      box(rack, s * 0.54, 1.27, 0.55, 0.98, 2.32, 0.07, ink, 0.025)
      for (let i = 0; i < 9; i++) {
        const row = group(rack, s * 0.54, 0.28 + i * 0.241, 0.609)
        box(row, 0, 0, 0, 0.88, 0.17, 0.08, blue, 0.012)
        box(row, -0.11, 0, 0.045, 0.52, 0.07, 0.015, navy)
        box(row, 0.3, 0, 0.052, 0.088, 0.05, 0.014, i % 3 ? ice : light)
      }
    }
    plant(rack, 0.37, 2.57, 0.14, 0.58)
    plant(g, 7.49, 0, -0.84, 0.93)
  }
  function station(g: T.Group, index: number, color: number, lead: boolean, hasLamp: boolean) {
    const w = lead ? 3.47 : 3.04
    shade(g, 0, 0.007, 0.43, w * 1.47, 3.75, 0.68)
    shade(g, 0, 0.013, 0.04, 1.8, 1.5, 0.75)
    shade(g, 0, 0.012, 1.09, w * 1.33, 2.06, 0.6)
    const top = lead ? 0x925141 : 0xf4c184
    for (const s of [-1, 1]) {
      const x = s * (w / 2 - 0.23)
      box(g, x, 0.39, 1.04, 0.115, 0.76, 0.98, navy, 0.042)
      box(g, x, 0.06, 1.04, 0.205, 0.083, 1.08, ink, 0.028)
      shade(g, x, 0.009, 1.04, 0.77, 1.89, 0.79)
    }
    box(g, 0, 0.634, 1.48, w - 0.46, 0.26, 0.092, 0x874936, 0.02)
    box(g, 0, 0.74, 1.055, w, 0.16, 1.14, top, 0.06)
    box(g, 0, 0.681, 1.625, w - 0.15, 0.032, 0.018, brass)
    box(g, 0, 0.828, 0.99, w * 0.59, 0.016, 0.82, 0x444154, 0.008)
    // Keyboard, mouse and monitor
    const { keyboard, monitor } = workstation
    box(g, keyboard.x, 0.856, keyboard.z, 0.83, 0.052, 0.26, navy, 0.02)
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 11; j++)
        box(g, (j - 5) * 0.069, 0.887, 0.62 + i * 0.076, 0.058, 0.012, 0.055, i === 1 && j === 4 ? color : 0x9f9eae)
    ball(g, 0.565, 0.858, 0.71, 0.075, 0.047, 0.107, bone)
    // The keyboard, display and chair share the desk's centreline. Local -Z
    // always points from the display back to the seated operator.
    const screen = group(g, monitor.x, 0, monitor.z)
    box(screen, 0, 0.853, 0, 0.54, 0.06, 0.33, navy, 0.027)
    box(screen, 0, 0.98, 0, 0.143, 0.23, 0.087, blue, 0.025)
    const display = group(screen, 0, 1.32, 0)
    display.rotation.x = 0.1
    box(display, 0, 0, 0, 1.22, 0.69, 0.095, ink, 0.048)
    box(display, 0, 0, 0.048, 1.11, 0.6, 0.046, navy, 0.024)
    ball(display, 0, -0.02, 0.079, 0.068, 0.093, 0.017, lit(color)).rotation.z = -0.66
    ball(display, 0.04, 0.084, 0.079, 0.021, 0.036, 0.012, lit(0x9fe792)).rotation.z = -1.05
    box(display, 0.444, -0.241, 0.076, 0.1, 0.018, 0.02, ice)
    panel(display, 0, 0, monitor.faceZ, 1.136, 0.605, editor(index)).rotation.y = monitor.yaw
    glow(screen, 0, 1.32, -0.087, 2.19, 1.67, 0x62ccff, 0.28).rotation.y = monitor.yaw
    glow(screen, 0, 0.843, -0.29, 1.75, 1, 0x77dfff, 0.65, true)
    const other = (lead ? -1 : 1) * (w / 2 - 0.325)
    if (hasLamp) lantern(g, other, 0.821, 1.31, 0.64)
    else if (index !== 5) plant(g, other, 0.822, 1.295, 0.36, index === 2 ? 0xf78e63 : bone)
    else
      for (let j = 0; j < 3; j++)
        box(g, other, 0.86 + j * 0.075, 1.29, 0.44, 0.071, 0.48, colors[j]!, 0.014).rotation.y = j * 0.085
    const mug = -other * 0.79
    tube(g, mug, 0.958, 0.804, 0.105, 0.262, index % 2 ? bone : color, 0.093)
    tube(g, mug, 1.092, 0.804, 0.082, 0.01, 0x523645)
    tube(g, mug + Math.sign(mug) * 0.099, 0.956, 0.804, 0.07, 0.04, index % 2 ? bone : color).rotation.x = half
    if (lead) {
      box(g, 0, 0.447, 1.476, w - 0.45, 0.47, 0.12, navy, 0.031)
      box(g, 0, 0.49, 1.553, w - 0.76, 0.035, 0.038, light)
    }
  }

  // Low glass screens separate the bays while keeping sightlines to the desks open.
  function bays(building: T.Group, layout: OfficeLayout) {
    const { dx, dz, left, right, rows, divider } = layout
    const g = group(building, -dx / 2, 0, -dz / 2)
    if (right) {
      const glass = new T.MeshBasicMaterial({
        color: 0x96d8ee,
        opacity: 0.27,
        transparent: true,
        depthWrite: false,
      })
      for (let i = 0; i < rows; i++) {
        const rail = group(g, divider, 0, -2.16 + 4.4 * i)
        shade(rail, 0, 0.009, 0, 0.85, 4.35)
        box(rail, 0, 0.16, 0, 0.17, 0.3, 3.54, navy, 0.035)
        box(rail, 0, 0.62, 0, 0.055, 0.74, 3.44, glass)
        box(rail, 0, 1.01, 0, 0.12, 0.08, 3.57, 0x586782, 0.02)
        box(rail, 0, 1.06, 0, 0.046, 0.023, 3.5, lit(0xa6ebe8))
        for (const sign of [-1, 1]) box(rail, 0, 0.52, sign * 1.73, 0.14, 1.01, 0.12, navy, 0.03)
      }
    }
    function plaque(review: boolean, x: number) {
      const base = group(g, x, 0, rows === 1 ? -0.1 : 4.54 + dz)
      shade(base, 0, 0.008, 0, 4, 0.83, 0.62)
      for (const side of [-1, 1]) box(base, 1.1 * side, 0.225, 0, 0.1, 0.45, 0.11, navy, 0.02)
      const plate = group(base, 0, rows === 1 ? 0.71 : 0.51, 0)
      plate.rotation.x = -0.35
      box(plate, 0, 0, 0, 3.14, 0.72, 0.126, navy, 0.063)
      panel(plate, 0, 0, 0.066, 3, 0.614, roomSign(review, labels))
    }
    if (left) plaque(false, divider - (deskPitch * left) / 2)
    if (right) plaque(true, divider + (deskPitch * right) / 2)
  }
  function meetingTable(parent: T.Group) {
    const g = group(parent, 0.68, 0, 2.78)
    shade(g, 0, 0.009, 0, 9.3, 4.4, 0.74)
    for (const s of [-1, 1]) {
      box(g, s * 2, 0.4, 0, 0.175, 0.8, 1.16, navy, 0.055)
      for (const x of [-1.88, 0, 1.88]) {
        const seat = group(g, x, 0, s * 1.35)
        tube(seat, 0, 0.23, 0, 0.07, 0.45, navy, 0.32)
        box(seat, 0, 0.48, 0, 0.94, 0.18, 0.76, 0x287a7a, 0.08)
        box(seat, 0, 0.69, s * 0.32, 0.94, 0.64, 0.19, 0x36958d, 0.09)
        box(g, x, 0.882, s * 0.43, 0.69, 0.026, 0.48, bone, 0.013)
        box(g, x + 0.44, 0.887, s * 0.43, 0.045, 0.045, 0.44, navy, 0.014)
      }
    }
    box(g, 0, 0.78, 0, 6.22, 0.16, 1.8, wood, 0.08)
    plant(g, -1.03, 0.86, 0.06, 0.47)
    plant(g, 1.03, 0.86, -0.05, 0.47)
  }

  function frontShelf(front: T.Group) {
    const ledge = group(front, -3.04, 0, 4.92)
    const h = shelving(ledge, 0, 0, 2.56, 1)
    plant(ledge, 0.88, h, 0.013, 0.37)
    for (let i = 0; i < 3; i++)
      box(ledge, -0.55, h + 0.042 + i * 0.087, 0.02, 0.67, 0.085, 0.45, colors[4 - i]!, 0.014).rotation.y =
        i * 0.094
    lantern(ledge, 0.25, h, 0, 0.57)
  }

  const { seats, dx, dz } = layout
  const building = group(scene)
  shade(building, 0.27, -0.82, 0.38, 26 + dx * 1.5, 17 + dz * 1.6, 0.92)
  shade(building, 0.21, -0.817, 0.4, 23.5 + dx * 1.4, 16 + dz * 1.5, 0.91)
  // Keep the walls separate so the one facing the camera can be cut away.
  const walls = { back: group(scene), left: group(scene) }
  shell(building, dx, dz, walls)
  batch(walls.back)
  batch(walls.left)
  servers(group(building, dx / 2, 0, -dz / 2))
  const front = group(building, -dx / 2, 0, dz / 2)
  plant(front, -4.79, 0, 4.56, 0.92)
  plant(front, 7.38 + dx, 0, 4.29, 0.98, 0xee8153)
  plant(front, 6.73 + dx, 0, 4.77, 0.51)
  if (crew.length <= 3) meetingTable(front)
  bays(building, layout)
  // Low open bookcase at the near end of the lounge.
  frontShelf(front)
  if (crew.length > 3) {
    // An armchair across from the sofa, with a clear aisle to the first desk.
    const chair = group(building, -3.66 - dx / 2, 0, 1.74 - dz / 2, -half - 0.18)
    shade(chair, 0, 0.009, 0, 2.6, 2.34, 0.8)
    box(chair, 0, 0.24, 0, 1.42, 0.34, 1.26, 0x20515a, 0.12)
    box(chair, 0, 0.77, -0.51, 1.42, 1.02, 0.39, 0x287a7a, 0.14).rotation.x = -0.14
    box(chair, 0, 0.5, 0.15, 1.22, 0.31, 1.05, 0x42a396, 0.13)
    for (const s of [-1, 1]) box(chair, s * 0.63, 0.59, 0, 0.25, 0.58, 1.3, 0x2d8e86, 0.12)
    box(chair, -0.17, 0.92, -0.17, 0.61, 0.58, 0.24, 0xf79744, 0.1).rotation.set(-0.37, 0.13, -0.25)
    lantern(building, -3.59 - dx / 2, 0, 0.34 - dz / 2, 1.26)
    for (let i = 0; i < dz - 0.1; i += 4.4) {
      const reading = group(building, -4.78 - dx / 2, 0, 6.62 + i - dz / 2, half)
      shade(reading, 0, 0.006, 0, 3.8, 3.15, 0.51)
      tube(reading, 0, 0.27, 0, 0.15, 0.54, navy, 0.38)
      tube(reading, 0, 0.58, 0, 0.82, 0.13, wood, 0.82, 32)
      plant(reading, 0.28, 0.65, 0.14, 0.4)
      box(reading, -0.33, 0.68, 0.03, 0.43, 0.075, 0.58, bone, 0.013).rotation.y = -0.12
      for (const sign of [-1, 1]) {
        tube(reading, sign * 1.35, 0.27, 0, 0.43, 0.51, 0x266264)
        tube(reading, sign * 1.35, 0.55, 0, 0.45, 0.16, 0x419587)
      }
    }
  }
  const people = seats.map(([x, z, angle], i) => {
    const agent = crew[i]!
    const lead = agent.role === 'lead'
    const g = group(building, x, 0, z, angle)
    const rug = lead ? 0x8e4950 : agent.role === 'reviewer' ? 0x248077 : 0x415998
    const edge = lead ? 0xffc478 : agent.role === 'reviewer' ? 0x8fdfc5 : 0xa2c8f9
    const width = lead ? 3.92 : 3.49
    box(g, 0, 0.001, 0.489, width, 0.008, 2.95, rug)
    for (const s of [-1, 1]) {
      box(g, s * (width / 2 - 0.086), 0.0055, 0.49, 0.024, 0.002, 2.79, edge)
      box(g, 0, 0.0055, 0.49 + s * 1.39, width - 0.165, 0.002, 0.024, edge)
    }
    station(g, i, agent.color, lead, lead || i % 4 === 3)
    const bot = robot(agent.style, agent.color)
    bot.group.position.set(x, 0, z)
    bot.group.rotation.y = angle
    scene.add(bot.group)
    return bot
  })
  batch(building)
  return { people, walls }
}

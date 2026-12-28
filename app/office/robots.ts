import {
  type BufferGeometry,
  type ColorRepresentation,
  Color,
  Group,
  Mesh,
  MeshStandardMaterial,
  MeshBasicMaterial,
  Float32BufferAttribute,
  SphereGeometry,
  CylinderGeometry,
  TorusGeometry,
  Quaternion,
  Vector3,
} from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export function createRobotBuilder() {
  const shell = new MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.08 })
  const screen = new MeshBasicMaterial({ vertexColors: true })
  const sides = [-1, 1]
  const navy = 0x20273e,
    trim = 0x39435c,
    ivory = 0xfff8e9,
    steel = 0x8094ac,
    cyan = 0xadffff
  const up = new Vector3(0, 1, 0)

  // Batch the solid pieces of each moving part. The chair and the seated body share a mesh.
  function parts() {
    const shapes: BufferGeometry[] = []
    function add(shape: BufferGeometry, color: ColorRepresentation, x: number, y: number, z: number) {
      const geometry = shape.index ? shape.toNonIndexed() : shape
      const paint = new Color(color)
      const rgb = new Float32Array(geometry.getAttribute('position').count * 3)
      for (let i = 0; i < rgb.length; i += 3) paint.toArray(rgb, i)
      geometry.setAttribute('color', new Float32BufferAttribute(rgb, 3))
      shapes.push(geometry.translate(x, y, z))
    }
    function box(
      color: ColorRepresentation,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      radius: number,
      segments = 1,
    ) {
      add(new RoundedBoxGeometry(w, h, d, segments, radius), color, x, y, z)
    }
    function oval(color: ColorRepresentation, x: number, y: number, z: number, w: number, h = w, d = w, tilt = 0) {
      add(new SphereGeometry(1, 16, 10).scale(w, h, d).rotateZ(tilt), color, x, y, z)
    }
    function rod(
      color: ColorRepresentation,
      radius: number,
      x: number,
      y: number,
      z: number,
      x2: number,
      y2: number,
      z2: number,
    ) {
      const vector = new Vector3(x2 - x, y2 - y, z2 - z)
      const axis = new Quaternion().setFromUnitVectors(up, vector.clone().normalize())
      add(
        new CylinderGeometry(radius, radius, vector.length(), 16).applyQuaternion(axis),
        color,
        (x + x2) / 2,
        (y + y2) / 2,
        (z + z2) / 2,
      )
    }
    function mesh(parent: Group, material: MeshStandardMaterial | MeshBasicMaterial = shell) {
      const result = new Mesh(mergeGeometries(shapes), material)
      result.castShadow = result.receiveShadow = material === shell
      parent.add(result)
      return result
    }
    return { add, box, oval, rod, mesh }
  }

  function seat(group: Group, color: ColorRepresentation) {
    const { box, rod, oval, mesh } = parts()
    for (let i = 0; i < 5; i++) {
      const x = 0.42 * Math.sin((i * 2 * Math.PI) / 5),
        z = 0.42 * Math.cos((i * 2 * Math.PI) / 5)
      rod(trim, 0.038, 0, 0.14, 0, x, 0.1, z)
      oval(navy, x, 0.067, z, 0.068)
    }
    rod(steel, 0.063, 0, 0.13, 0, 0, 0.4, 0)
    box(navy, 0, 0.37, 0, 0.85, 0.14, 0.74, 0.07)
    box(trim, 0, 0.46, 0, 0.82, 0.13, 0.72, 0.065)
    box(navy, 0, 0.78, -0.35, 0.76, 0.86, 0.18, 0.09)
    box(trim, 0, 0.84, -0.32, 0.78, 0.77, 0.19, 0.095)
    box(color, 0, 1.07, -0.416, 0.32, 0.054, 0.02, 0.01)
    box(navy, 0, 0.7, 0, 0.55, 0.39, 0.46, 0.14)
    box(color, 0, 0.84, 0.02, 0.62, 0.43, 0.49, 0.15, 2)
    box(ivory, 0, 0.89, 0.26, 0.23, 0.092, 0.04, 0.02)
    rod(navy, 0.19, 0, 0.98, 0, 0, 1.17, 0)
    for (const s of sides) {
      box(navy, 0.18 * s, 0.57, 0.26, 0.24, 0.2, 0.52, 0.1)
      rod(trim, 0.09, 0.18 * s, 0.56, 0.42, 0.18 * s, 0.25, 0.48)
      box(color, 0.18 * s, 0.26, 0.54, 0.25, 0.2, 0.34, 0.1)
      oval(navy, 0.31 * s, 0.87, 0.04, 0.14)
    }
    mesh(group)
  }

  function face(head: Group, index: number, color: ColorRepresentation) {
    const { add, box, oval, rod, mesh } = parts()
    const glass = parts(),
      eyes = parts()
    const shade = new Color(color).multiplyScalar(0.5)
    box(color, 0, 0, 0, 1.075, 0.814, 0.834, 0.26, 3)
    box(navy, 0, -0.024, 0.317, 0.938, 0.634, 0.36, 0.18, 3)
    glass.box(0x0c1830, 0, -0.025, 0.391, 0.86, 0.54, 0.23, 0.115, 2)
    // Two glints on the visor and rosy cheek lights below the eyes.
    glass.oval(0x415879, -0.3, 0.158, 0.506, 0.046, 0.016, 0.009, 0.36)
    glass.oval(0x415879, -0.222, 0.175, 0.506, 0.017, 0.011, 0.009)
    for (const s of sides) {
      eyes.box(cyan, s * 0.19, 0, 0.503, 0.097, 0.21, 0.097, 0.048, 2)
      glass.oval(0xff9d93, s * 0.294, -0.146, 0.506, 0.051, 0.022, 0.01)
      const headphone = index === 1
      rod(navy, headphone ? 0.234 : 0.154, s * 0.49, -0.016, 0, s * 0.573, -0.016, 0)
      rod(headphone ? trim : shade, headphone ? 0.2 : 0.131, s * 0.57, -0.016, 0, s * 0.625, -0.016, 0)
      rod(headphone ? color : ivory, headphone ? 0.125 : 0.089, s * 0.622, -0.016, 0, s * 0.634, -0.016, 0)
    }
    if (index === 0) {
      rod(shade, 0.096, 0, 0.38, 0, 0, 0.45, 0)
      rod(navy, 0.033, 0, 0.45, 0, 0, 0.595, 0)
      oval(color, 0, 0.59, 0, 0.094)
      glass.oval(0xfff2ab, 0, 0.599, 0.047, 0.059)
    } else if (index === 1) {
      add(new TorusGeometry(0.536, 0.044, 8, 24, Math.PI).scale(1, 0.84, 1.6), navy, 0, 0.014, 0)
      rod(trim, 0.026, 0.59, -0.08, 0.03, 0.57, -0.215, 0.47)
      rod(trim, 0.026, 0.57, -0.215, 0.47, 0.31, -0.223, 0.54)
      oval(navy, 0.303, -0.224, 0.542, 0.091, 0.061, 0.057)
    } else if (index === 2) {
      for (const s of sides) {
        // Soft triangular ears, pinched at the tips.
        for (const inner of [false, true]) {
          const ear = new CylinderGeometry(0.03, 0.176, 0.32, 12).scale(1, 1, 0.62)
          if (inner) ear.scale(0.65, 0.65, 0.8)
          ear.rotateZ(-0.32 * s)
          add(ear, inner ? 0xffb3bc : color, 0.344 * s, 0.437, inner ? 0.111 : 0.05)
        }
      }
    } else if (index === 3) {
      oval(shade, 0, 0.27, -0.38, 0.56, 0.07, 0.477)
      oval(color, 0, 0.31, -0.38, 0.55, 0.058, 0.478)
      oval(color, 0, 0.243, -0.037, 0.539, 0.29, 0.45)
      oval(ivory, 0, 0.532, -0.048, 0.058, 0.041, 0.058)
      box(shade, 0, 0.306, 0.401, 0.308, 0.088, 0.042, 0.021)
      for (const s of [-1, 0, 1]) oval(navy, 0.08 * s, 0.304, 0.42, 0.019)
    } else if (index === 4) {
      rod(0x437744, 0.026, 0, 0.395, 0.02, 0, 0.536, 0.02)
      oval(0x9be948, 0.139, 0.559, 0.02, 0.184, 0.084, 0.085, 0.54)
      oval(0x5bc848, -0.124, 0.533, 0.02, 0.156, 0.07, 0.076, -0.38)
    } else if (index === 5) {
      const gold = 0xffcd6b
      for (const s of sides) {
        add(new TorusGeometry(0.177, 0.024, 8, 24), gold, s * 0.21, -0.02, 0.544)
        rod(gold, 0.021, 0.37 * s, 0.015, 0.544, 0.53 * s, 0.035, 0.141)
      }
      rod(gold, 0.021, -0.048, 0.01, 0.544, 0.048, 0.01, 0.544)
    }
    mesh(head)
    glass.mesh(head, screen)
    return eyes.mesh(head, screen)
  }

  function robot(index: number, color: ColorRepresentation) {
    const group = new Group(),
      head = new Group()
    seat(group, color)
    group.add(head)
    const eyes = face(head, index, color)
    const arms = sides.map(s => {
      const { box, oval, rod, mesh } = parts()
      oval(color, 0.059 * s, 0, 0.145, 0.119, 0.124, 0.223)
      rod(navy, 0.069, 0.05 * s, 0, 0.28, -0.092 * s, 0.07, 0.597)
      box(ivory, -0.044 * s, 0.052, 0.488, 0.181, 0.159, 0.25, 0.078)
      oval(color, -0.085 * s, 0.066, 0.622, 0.134, 0.079, 0.123)
      const arm = mesh(group)
      arm.position.set(0.31 * s, 0.865, 0.04)
      return arm
    })

    let attention = 0,
      lastTime = 0
    function tick(time: number, active: boolean, selected: boolean) {
      const t = time + index * 1.719
      // Follow the camera's move to this desk. A still frame applies selection immediately.
      const dt = time - lastTime
      attention += ((selected ? 1 : 0) - attention) * (dt > 0 ? 1 - Math.exp(-10 * dt) : 1)
      lastTime = time
      const nod = Math.sin(t * 2.3)
      head.position.set(0, 1.428 + nod * 0.012, 0.012)
      head.rotation.set(
        -0.115 - 0.195 * attention + 0.042 * nod * (1 - attention),
        (0.13 * Math.sin(t * 1.47) + 0.077 * Math.cos(t * 0.93)) * (1 - 0.75 * attention),
        (0.029 + 0.096 * attention) * Math.sin(t * 1.63),
      )
      const blink = Math.abs(((t + 0.6) % 4.25) - 2.12)
      eyes.position.y = -0.014
      eyes.scale.y = Math.min(1, 0.12 + blink * 10)
      const type = active && Math.sin(t * 2.42) > -0.74
      arms[0]!.rotation.x = type ? -0.068 + 0.07 * Math.cos(17 * t) : -0.02
      arms[1]!.rotation.x = type ? -0.068 + 0.07 * Math.sin(19 * t) : -0.02
    }
    tick(0, false, false)
    return { group, tick }
  }

  return robot
}

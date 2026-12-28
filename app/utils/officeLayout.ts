import type { Persona, PersonaRole } from '../types/orchestration.ts'

/** One desk per real persona. Coordinates are local to the floor, +Y up, +Z towards the keyboard. */
export interface OfficeAgent {
  id: string
  role: PersonaRole
  style: number
  color: number
}

export interface OfficeLabels {
  workers: string
  reviewers: string
  plan: string
  build: string
  review: string
}

export interface OfficeLayout {
  dx: number
  dz: number
  seats: [x: number, z: number, heading: number][]
  left: number
  right: number
  rows: number
  divider: number
}

// Shell finishes for the 3D models and matching portraits. Count within each role so
// adding workers never changes the appearance of an existing reviewer.
const finishes: Record<PersonaRole, readonly (readonly [style: number, color: number])[]> = {
  lead: [[0, 0xff9226]],
  worker: [
    [1, 0x45b2ff], [2, 0xbe89ff], [3, 0xff5d54], [5, 0xe5f2ff],
    [4, 0x86d860], [1, 0xff87c0], [3, 0x4bddf1], [2, 0xff825b],
  ],
  reviewer: [
    [4, 0x33deb3], [5, 0xffca3c], [2, 0xfe82ae], [1, 0x7d9dff],
    [3, 0xa1d856], [5, 0xf5a167], [4, 0xbb8fff], [2, 0x56d2fa],
    [1, 0xfc6f6f], [3, 0x66e2ce], [5, 0xeb98f6],
  ],
}

export function officeAgents(team: readonly Pick<Persona, 'id' | 'role'>[]): OfficeAgent[] {
  const count = { lead: 0, worker: 0, reviewer: 0 }
  return team.map(({ id, role }) => {
    const choices = finishes[role]
    const [style, color] = choices[count[role]++ % choices.length]!
    return { id, role, style, color }
  })
}

export const deskPitch = 3.9

// Desk coordinates relative to the chair. The entire station rotates with its robot.
export const workstation = {
  keyboard: { x: 0, z: .701 },
  monitor: { x: 0, z: 1.397, faceZ: -.049, yaw: Math.PI },
} as const

/** Only the lead sits by the lounge. The two independent desk grids and their glass
 * divider grow together, preserving the aisle and room for the servers on the right. */
export function floorPlan(crew: readonly OfficeAgent[]): OfficeLayout {
  const workers = crew.filter(p => p.role === 'worker').length
  const reviewers = crew.filter(p => p.role === 'reviewer').length
  const rows = crew.length <= 3 ? 1 : crew.length <= 9 ? 2 : crew.length <= 15 ? 3 : 4
  const left = Math.ceil(workers / rows)
  const right = Math.ceil(reviewers / rows)
  const firstDesk = -.12
  const dx = Math.max(0, left + right - 2) * deskPitch
  const dz = Math.max(0, rows - 2) * 4.4
  const divider = firstDesk + (left - .5) * deskPitch
  let worker = 0, reviewer = 0
  const seats = crew.map<OfficeLayout['seats'][number]>(p => {
    if (p.role === 'lead') return [-4.35 - dx / 2, -2.35 - dz / 2, Math.PI / 2]
    const review = p.role === 'reviewer'
    const pos = review ? reviewer++ : worker++
    const columns = review ? right : left
    const row = Math.floor(pos / columns)
    const col = (review ? left : 0) + pos % columns
    return [firstDesk + col * deskPitch - dx / 2, -2.61 + row * 4.4 - dz / 2, 0]
  })
  return { dx, dz, seats, left, right, rows, divider }
}

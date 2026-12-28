import test from 'node:test'
import assert from 'node:assert/strict'
import { floorPlan, officeAgents, workstation } from '../app/utils/officeLayout.ts'
import { MAX_TEAM } from '../app/utils/orchestration.ts'
import { MAX_WORKERS } from '../app/utils/runWorkflow.ts'

const lead = { id: 'lead', role: 'lead' } as const
const members = (role: 'worker' | 'reviewer', count: number) =>
  Array.from({ length: count }, (_, i) => ({ id: role + i, role }))

test('desks stay in separate bays, clear of the lounge, in every team size and order', () => {
  // Older runs allow up to MAX_TEAM people in total. New runs count workers separately.
  for (let w = 0; w < MAX_TEAM; w++) {
    for (let r = 0; r < MAX_TEAM; r++) {
      if (w > MAX_WORKERS && 1 + w + r > MAX_TEAM) continue
      const team = [lead, ...members('worker', w), ...members('reviewer', r)]
      for (const crew of [officeAgents(team), officeAgents(team.toReversed())]) {
        const { seats, divider, dx, dz } = floorPlan(crew)
        assert.equal(seats.length, crew.length)
        for (const [i, [x, z, angle]] of seats.entries()) {
          const { role } = crew[i]!
          const fromLeft = x + dx / 2
          if (role === 'lead') {
            assert.ok(fromLeft < -3 && z + dz / 2 < -2)
            assert.equal(angle, Math.PI / 2)
          } else {
            assert.ok(fromLeft >= -0.2 && fromLeft < 5 + dx, 'between lounge and servers')
            assert.ok(role === 'worker' ? fromLeft < divider : fromLeft > divider)
            assert.equal(angle, 0)
          }
          for (const [otherX, otherZ] of seats.slice(0, i)) {
            assert.ok(Math.hypot(x - otherX, z - otherZ) >= 3.5, 'desks must not overlap')
          }
        }
      }
    }
  }
})

test('the display faces the chair along the keyboard centreline', () => {
  const { keyboard, monitor } = workstation
  assert.equal(keyboard.x, 0)
  assert.equal(monitor.x, keyboard.x)
  assert.ok(keyboard.z > 0 && keyboard.z < monitor.z + monitor.faceZ)
  assert.ok(monitor.faceZ < 0, 'screen is on the operator side of the housing')
  assert.ok(Math.cos(monitor.yaw) < -0.999)
})

test('robots are distinct and adding workers preserves the lead and reviewer appearances', () => {
  const reviewers = members('reviewer', MAX_TEAM - 1)
  const original = officeAgents([lead, ...reviewers])
  const team = officeAgents([...members('worker', MAX_WORKERS), lead, ...reviewers])
  assert.deepEqual(team.slice(MAX_WORKERS), original)
  assert.equal(new Set(team.map(p => [p.style, p.color].join())).size, team.length)
})

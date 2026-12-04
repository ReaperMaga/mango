import { describe, expect, it } from 'vitest'
import { AWAY, STICK, atEnd, awayFromEnd, distanceFromEnd } from './scrollEnd'

const at = (offset: number, content = 1000, view = 400) => ({ contentOffset: { y: offset }, contentSize: { height: content }, layoutMeasurement: { height: view } })

describe('scrolling to the end', () => {
  it('measures how far the end is, never below zero (a bounce past it)', () => {
    expect(distanceFromEnd(at(0))).toBe(600)
    expect(distanceFromEnd(at(600))).toBe(0)
    expect(distanceFromEnd(at(640))).toBe(0)
  })

  it('follows new output only within a short way of the end', () => {
    expect(atEnd(at(600 - STICK + 1))).toBe(true)
    expect(atEnd(at(600 - STICK))).toBe(false)
  })

  it('offers the jump once it is a little way up, also in a chat that is not much longer than the screen', () => {
    expect(awayFromEnd(at(600 - AWAY))).toBe(false)
    expect(awayFromEnd(at(600 - AWAY - 1))).toBe(true)
    // The top of a chat 1.5 screens long: the end is 200pt+ away, though less than one screen.
    expect(awayFromEnd(at(0, 600, 400))).toBe(false)
    expect(awayFromEnd(at(0, 700, 400))).toBe(true)
  })

  it('never offers the jump at the end, or nudged off it', () => {
    expect(awayFromEnd(at(600))).toBe(false)
    expect(awayFromEnd(at(560))).toBe(false)
  })
})

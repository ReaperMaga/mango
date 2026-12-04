import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { UNDO_MS, useUndo } from './undo'

beforeEach(() => { vi.useFakeTimers(); useUndo.getState().dismiss() })
afterEach(() => { vi.useRealTimers() })

describe('the undo offer', () => {
  it('shows the message and goes away by itself after a while', () => {
    useUndo.getState().offer('Settled “A”', () => {})
    expect(useUndo.getState().current?.message).toBe('Settled “A”')
    vi.advanceTimersByTime(UNDO_MS - 1)
    expect(useUndo.getState().current).not.toBeNull()
    vi.advanceTimersByTime(1)
    expect(useUndo.getState().current).toBeNull()
  })

  it('runs the undo once and puts the bar away', () => {
    const undo = vi.fn()
    useUndo.getState().offer('x', undo)
    useUndo.getState().run()
    useUndo.getState().run()
    expect(undo).toHaveBeenCalledTimes(1)
    expect(useUndo.getState().current).toBeNull()
  })

  it('replaces an offer with the next one, and the next one gets its full time', () => {
    const first = vi.fn()
    useUndo.getState().offer('first', first)
    const k1 = useUndo.getState().current!.key
    vi.advanceTimersByTime(UNDO_MS - 100)
    useUndo.getState().offer('second', () => {})
    expect(useUndo.getState().current!.key).not.toBe(k1)
    vi.advanceTimersByTime(200)
    expect(useUndo.getState().current?.message).toBe('second')
    useUndo.getState().run()
    expect(first).not.toHaveBeenCalled()
  })

  it('does nothing when asked to undo with nothing offered', () => {
    expect(() => useUndo.getState().run()).not.toThrow()
  })
})

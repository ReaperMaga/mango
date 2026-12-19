import { describe, expect, it } from 'vitest'
import { missionControlChat, missionControlReturn } from './navigation'

describe('Mission Control chat navigation', () => {
  it('keeps the chat ID and the return target together on a board visit', () => {
    const route = missionControlChat('chat-123')
    expect(route.pathname).toBe('/chat/[id]')
    expect(route.params.id).toBe('chat-123')
    expect(missionControlReturn(route.params.from, true)).toBe('/plugins/mission-control')
  })

  it('leaves other visits and disabled plugins to the native back button', () => {
    expect(missionControlReturn(undefined, true)).toBeUndefined()
    expect(missionControlReturn('home', true)).toBeUndefined()
    expect(missionControlReturn(missionControlChat('chat-123').params.from, false)).toBeUndefined()
  })

  it('never treats a URL or multiple query values as a return destination', () => {
    expect(missionControlReturn('/settings/plugins', true)).toBeUndefined()
    expect(missionControlReturn(['mission-control', 'home'], true)).toBeUndefined()
  })
})

import { describe, expect, it } from 'vitest'
import { deviceWords } from './device'

describe('deviceWords', () => {
  it('keeps the iPhone wording on iOS and the web preview', () => {
    expect(deviceWords('ios')).toMatchObject({ device: 'iPhone', system: 'iOS' })
    expect(deviceWords('web')).toEqual(deviceWords('ios'))
  })

  it('speaks of a phone on Android', () => {
    expect(deviceWords('android')).toMatchObject({ device: 'phone', system: 'Android', settings: 'Android Settings' })
  })
})

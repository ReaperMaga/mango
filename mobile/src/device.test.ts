import { describe, expect, it } from 'vitest'
import { translate } from '@/i18n/translate'
import { deviceWords, notifyOffKey, recognition } from './device'

const LOCALES = ['en', 'de', 'ru'] as const

describe('deviceWords', () => {
  it('names an iPhone on iOS and in the web preview', () => {
    expect(deviceWords('ios')).toEqual({ device: 'iPhone', system: 'iOS' })
    expect(deviceWords('web')).toEqual(deviceWords('ios'))
  })

  it('speaks of a phone on Android', () => {
    expect(deviceWords('android')).toEqual({ device: 'phone', system: 'Android' })
  })
})

describe('sentences about the device', () => {
  const said = (os: string, onDevice: boolean) => {
    const r = recognition('device', os, onDevice)
    return LOCALES.map(l => [r.place, r.note, notifyOffKey(os)].map(key => translate(l, key)).join(' '))
  }

  it('never names the other system, in any language', () => {
    for (const onDevice of [true, false]) {
      for (const text of said('ios', onDevice)) expect(text).not.toMatch(/Android|Google/)
      for (const text of said('android', onDevice)) expect(text).not.toMatch(/iPhone|iOS|Apple/)
    }
  })

  it('says recordings may leave the phone when they do', () => {
    expect(recognition('device', 'ios', false).place).toBe('m.device.onApple')
    expect(recognition('device', 'android', false).place).toBe('m.device.onService')
    expect(recognition('none', 'ios', true).place).toBe('m.device.noRecognizer')
    expect(recognition('simulated', 'web', false).place).toBe('shell.usage.simulated')
  })
})

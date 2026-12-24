import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Locale } from '~/i18n/locales'
import { usePrefs } from '@/state/prefs'
import { fullestLimit, limitLabel, percentText, planName, resetText, usageLevel } from './usageText'

const NOW = Date.UTC(2026, 10, 19, 12, 0, 0)
const min = 60_000
const each = <T>(show: () => T) => (['en', 'de', 'ru'] as Locale[]).map((locale) => {
  usePrefs.setState({ locale })
  return show()
})

beforeEach(() => vi.stubGlobal('navigator', { languages: ['en-GB', 'de-DE', 'ru-RU'] }))
afterEach(() => {
  usePrefs.setState({ locale: 'system' })
  vi.unstubAllGlobals()
})

describe('resetText', () => {
  it('counts down to a reset', () => {
    expect(resetText(null, NOW)).toBe('')
    expect(each(() => resetText(NOW - 1, NOW))).toEqual(['Resetting now', 'Wird gerade zurückgesetzt', 'Сбрасывается сейчас'])
    expect(each(() => resetText(NOW + 12 * min, NOW))).toEqual(['Resets in 12 min', 'Zurückgesetzt in 12 min', 'Сброс через 12 мин'])
    expect(each(() => resetText(NOW + 156 * min, NOW))).toEqual(['Resets in 2 h 36 min', 'Zurückgesetzt in 2 h 36 min', 'Сброс через 2 ч 36 мин'])
  })

  it('names the day for a reset further off, as the language writes it', () => {
    const soon = each(() => resetText(NOW + 3 * 24 * 60 * min, NOW))
    expect(soon[0]).toMatch(/^Resets Sun \d\d:\d\d$/)
    expect(soon[1]).toMatch(/^Zurückgesetzt: So\.? \d\d:\d\d$/)
    expect(soon[2]).toMatch(/^Сброс: вс \d\d:\d\d$/i)
    const later = each(() => resetText(NOW + 20 * 24 * 60 * min, NOW))
    expect(later[0]).toBe('Resets 9 Dec')
    expect(later[1]).toMatch(/^Zurückgesetzt: 9\. Dez/)
    expect(later[2]).toMatch(/^Сброс: 9 дек/)
  })
})

describe('limitLabel', () => {
  const name = (id: string, label = '') => each(() => limitLabel({ id, label }))
  it('names the windows as the desktop does', () => {
    expect(name('five-hour', '5-hour')).toEqual(['5-hour', '5 Stunden', '5 часов'])
    expect(name('weekly', 'Weekly')).toEqual(['Weekly', 'Woche', 'Неделя'])
    expect(name('weekly:opus', 'Weekly · Opus')).toEqual(['Weekly · Opus', 'Woche · Opus', 'Неделя · Opus'])
  })
  it('counts other windows, with the plurals of each language', () => {
    expect(name('window:1440')).toEqual(['1-day', '1 Tag', '1 день'])
    expect(name('window:4320')).toEqual(['3-day', '3 Tage', '3 дня'])
    expect(name('window:360')).toEqual(['6-hour', '6 Stunden', '6 часов'])
    expect(name('window:90')).toEqual(['90-minute', '90 Minuten', '90 минут'])
  })
  it('keeps the name of one it does not know', () => {
    expect(name('fable', 'Fable limit')).toEqual(Array(3).fill('Fable limit'))
  })
})

describe('percentText', () => {
  it('writes a share as the language does', () => {
    expect(each(() => percentText(83.6))).toEqual(['84%', '84 %', '84 %'])
  })
})

describe('usageLevel', () => {
  it('warms at 80 and is full at 100', () => {
    expect([0, 79.9, 80, 99, 100, 130].map(usageLevel)).toEqual(['ok', 'ok', 'high', 'high', 'full', 'full'])
  })
})

describe('fullestLimit', () => {
  const hour = 60 * min
  const five = { id: 'five-hour', label: '5-hour', percent: 38, resetsAt: NOW + hour }
  const week = { id: 'weekly', label: 'Weekly', percent: 84.4, resetsAt: NOW + 50 * hour }
  it('names the one closest to its end', () => {
    expect(each(() => fullestLimit([five, week], NOW))).toEqual(['84% weekly', '84 % Woche', '84 % неделя'])
    expect(fullestLimit([], NOW)).toBe('')
  })
  it('says when a used up one starts over', () => {
    usePrefs.setState({ locale: 'en' })
    expect(fullestLimit([five, { ...week, percent: 100 }], NOW)).toBe('Limit · back in 2d 2h')
    expect(fullestLimit([{ ...week, percent: 100, resetsAt: null }], NOW)).toBe('Limit reached')
  })
})

describe('planName', () => {
  it('writes a plan as its vendor does', () => {
    expect(planName('max')).toBe('Max')
    expect(planName('Plus')).toBe('Plus')
  })
})

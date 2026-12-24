import { afterEach, describe, expect, it } from 'vitest'
import type { Locale } from '~/i18n/locales'
import { timeTexts } from '~/utils/timeText'
import { t, type Key } from '@/i18n'
import { usePrefs } from '@/state/prefs'
import { dayLabel, formatDuration, sameDay, shortAgo } from './time'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const now = at(2026, 3, 10)
const MIN = 60_000
const each = (show: () => string) => (['en', 'de', 'ru'] as Locale[]).map((locale) => {
  usePrefs.setState({ locale })
  return show()
})

afterEach(() => usePrefs.setState({ locale: 'system' }))

describe('times in the phone\'s language', () => {
  it('says how long ago, short', () => {
    expect(each(() => shortAgo(now, now))).toEqual(['now', 'jetzt', 'сейчас'])
    expect(each(() => shortAgo(now - 4 * MIN, now))).toEqual(['4m', '4 min', '4 мин'])
    expect(each(() => shortAgo(now - 180 * MIN, now))).toEqual(['3h', '3 h', '3 ч'])
    expect(each(() => shortAgo(now - 2 * 1440 * MIN, now))).toEqual(['2d', '2 T.', '2 дн'])
    const [en, de, ru] = each(() => shortAgo(at(2026, 1, 12), now))
    expect(en).toContain('Jan')
    expect(de).toMatch(/^12\. Jan/)
    expect(ru).toContain('янв')
  })

  it('says how long something took', () => {
    expect(each(() => formatDuration(8000))).toEqual(['8s', '8 s', '8 с'])
    expect(each(() => formatDuration(72_000))).toEqual(['1m 12s', '1 min 12 s', '1 мин 12 с'])
    expect(each(() => formatDuration(64 * MIN))).toEqual(['1h 4m', '1 h 4 min', '1 ч 4 мин'])
  })

  it('marks the days of a chat', () => {
    expect(each(() => dayLabel(at(2026, 3, 10, 8), now))).toEqual(['Today', 'Heute', 'Сегодня'])
    expect(each(() => dayLabel(at(2026, 3, 9, 20), now))).toEqual(['Yesterday', 'Gestern', 'Вчера'])
    expect(each(() => dayLabel(at(2025, 12, 24), now)).every(day => day.includes('2025'))).toBe(true)
    expect(sameDay(at(2026, 3, 3, 0), at(2026, 3, 3, 23))).toBe(true)
  })

  it('counts days with the plurals of Russian', () => {
    const { longAgo } = timeTexts((key, values) =>
      (typeof values === 'number' ? t(key as Key, undefined, values) : t(key as Key, values)), () => 'ru')
    usePrefs.setState({ locale: 'ru' })
    expect([2, 5].map(d => longAgo(now - d * 1440 * MIN, now))).toEqual(['2 дня назад', '5 дней назад'])
  })
})

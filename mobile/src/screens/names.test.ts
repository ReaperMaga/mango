import { afterEach, describe, expect, it } from 'vitest'
import type { Locale } from '~/i18n/locales'
import type { Env } from '@/remote/types'
import { usePrefs } from '@/state/prefs'
import { INSTANCE_STATE, OFFLINE, chatCount, connectionText, expiryText, placeOf, projectName, reconnectingText } from './names'

/** A text in English, German and Russian, one after the other: the language may change at any time. */
const each = <T>(show: () => T) => (['en', 'de', 'ru'] as Locale[]).map((locale) => {
  usePrefs.setState({ locale })
  return show()
})

afterEach(() => usePrefs.setState({ locale: 'system' }))

const PATH = 'env://h1/dev/home/agent/work/shop'
const server = { id: 'h1', name: 'forge', joined: null } as unknown as Env
const joined = { id: 'h1', name: 'Lab', joined: { instance: 'dev' } } as unknown as Env

describe('names of projects and places', () => {
  it('names a project by its folder', () => {
    expect(projectName(PATH)).toBe('shop')
  })

  it('says where a project is', () => {
    expect(each(() => placeOf(PATH, server))).toEqual(['dev on forge', 'dev auf forge', 'dev на forge'])
    expect(each(() => placeOf(PATH, joined))).toEqual(['Lab', 'Lab', 'Lab'])
    expect(placeOf(PATH, null)).toBe('dev')
    expect(placeOf('/home/me/shop', server)).toBe('')
  })
})

describe('counts', () => {
  it('counts chats', () => {
    expect(each(() => [0, 1, 5].map(chatCount))).toEqual([
      ['No chats', '1 chat', '5 chats'],
      ['Keine Chats', '1 Chat', '5 Chats'],
      ['Нет чатов', '1 чат', '5 чатов'],
    ])
  })

  it('has the plurals of Russian', () => {
    usePrefs.setState({ locale: 'ru' })
    expect([2, 4, 11, 21, 22, 112].map(chatCount)).toEqual(['2 чата', '4 чата', '11 чатов', '21 чат', '22 чата', '112 чатов'])
    expect([3, 5, 21].map(n => reconnectingText(Array(n).fill('x')))).toEqual([
      'Повторное подключение к 3 окружениям…', 'Повторное подключение к 5 окружениям…', 'Повторное подключение к 21 окружению…'])
  })
})

describe('connections', () => {
  it('names one or two environments, and counts more', () => {
    expect(each(() => reconnectingText(['Lab']))).toEqual(['Reconnecting to Lab…', 'Verbindet wieder mit Lab…', 'Повторное подключение к Lab…'])
    expect(each(() => reconnectingText(['Lab', 'dev']))).toEqual(['Reconnecting to Lab and dev…', 'Verbindet wieder mit Lab und dev…', 'Повторное подключение к Lab и dev…'])
    expect(each(() => reconnectingText(['a', 'b', 'c']))[0]).toBe('Reconnecting to 3 environments…')
  })

  it('says how a connection is, with the reason as it came', () => {
    expect(each(() => connectionText({ state: 'ok', message: null }).text)).toEqual(['Connected', 'Verbunden', 'Подключено'])
    expect(each(() => connectionText({ state: 'error', message: 'Timed out.' }).text)).toEqual([
      'Can\'t connect: Timed out.', 'Keine Verbindung: Timed out.', 'Не удаётся подключиться: Timed out.'])
    expect(connectionText({ state: 'error', message: null }).tone).toBe('error')
    expect(each(() => connectionText(undefined).text)[1]).toBe('Noch nicht geprüft')
  })

  it('reads the constants in the language shown now', () => {
    expect(each(() => INSTANCE_STATE.stopped.text)).toEqual(['Stopped', 'Gestoppt', 'Остановлено'])
    expect(each(() => OFFLINE.title)).toEqual(['No internet connection', 'Keine Internetverbindung', 'Нет подключения к интернету'])
    expect(each(() => ({ ...INSTANCE_STATE.unknown }).text)[2]).toBe('Неизвестное состояние')
  })
})

describe('the end of an access', () => {
  const now = new Date(2026, 11, 24, 12, 0).getTime()
  const later = new Date(2027, 2, 5, 18, 30).getTime()
  const before = new Date(2026, 9, 5, 18, 30).getTime()

  it('has none', () => {
    expect(each(() => expiryText(null, now))).toEqual(['No end date', 'Kein Enddatum', 'Без срока окончания'])
  })

  it('is still to come, or over', () => {
    const [en, de, ru] = each(() => expiryText(later, now))
    expect(en).toMatch(/^Until .*Mar.*2027/)
    expect(de).toMatch(/^Bis 5\. März 2027.*18:30/)
    expect(ru).toMatch(/^До 5 мар.*2027.*18:30/)
    const over = each(() => expiryText(before, now))
    expect(over[0]).toMatch(/^Ended .*Oct.*2026/)
    expect(over[1]).toMatch(/^Beendet am 5\. Okt/)
    expect(over[2]).toMatch(/^Закончился 5 окт/)
    // The moment it ends it is over.
    usePrefs.setState({ locale: 'en' })
    expect(expiryText(now, now)).toMatch(/^Ended/)
  })
})

import { afterEach, describe, expect, it } from 'vitest'
import type { Locale } from '~/i18n/locales'
import type { Env } from '@/remote/types'
import { decode, encode } from '@/remote/shareLink'
import { usePrefs } from '@/state/prefs'
import { INSTANCE_STATE, OFFLINE, chatCount, connectionWord, expiryText, linkProblem, messageOf, placeOf, projectName, reconnectingText } from './names'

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

  it('says how an environment stands in a word', () => {
    const own = {}
    expect(each(() => connectionWord(own, { state: 'ok', message: null }).label)).toEqual(['Connected', 'Verbunden', 'Подключено'])
    expect(connectionWord(own, { state: 'error', message: 'Timed out.' })).toMatchObject({ tone: 'bad' })
    expect(connectionWord(own, { state: 'reconnecting', message: null }).tone).toBe('busy')
    expect(connectionWord(own, undefined).tone).toBe('idle')
    const over = { joined: { instance: 'dev', sharedFrom: 'a/dev', shareId: 's', expiresAt: 5 } }
    expect(connectionWord(over, { state: 'error', message: null }, 5).tone).toBe('warn')
    expect(connectionWord(over, { state: 'ok', message: null }, 4).tone).toBe('good')
  })

  it('reads the constants in the language shown now', () => {
    expect(each(() => INSTANCE_STATE.stopped.label)).toEqual(['Stopped', 'Gestoppt', 'Остановлено'])
    expect(each(() => OFFLINE.title)).toEqual(['No internet connection', 'Keine Internetverbindung', 'Нет подключения к интернету'])
    expect(each(() => ({ ...INSTANCE_STATE.unknown }).label)[2]).toBe('Неизвестное состояние')
  })
})

describe('the end of an access', () => {
  const now = new Date(2026, 11, 24, 12, 0).getTime()
  const later = new Date(2027, 2, 5, 18, 30).getTime()
  const before = new Date(2026, 9, 5, 18, 30).getTime()

  it('is the owner\'s to end', () => {
    expect(each(() => expiryText(null, now))).toEqual(['When the owner revokes it', 'Wenn der Besitzer ihn widerruft', 'Пока владелец его не отзовёт'])
  })

  it('is still to come, or over', () => {
    const [en, de, ru] = each(() => expiryText(later, now))
    expect(en).toMatch(/Mar.*2027/)
    expect(de).toMatch(/^5\. März 2027.*18:30/)
    expect(ru).toMatch(/^5 мар.*2027.*18:30/)
    const over = each(() => expiryText(before, now))
    expect(over[0]).toMatch(/^Expired .*Oct.*2026/)
    expect(over[1]).toMatch(/^Abgelaufen am 5\. Okt/)
    expect(over[2]).toMatch(/^Истекла 5 окт/)
    // The moment it ends it is over.
    usePrefs.setState({ locale: 'en' })
    expect(expiryText(now, now)).toMatch(/^Expired/)
  })
})

describe('a link that cannot be joined', () => {
  const why = (text: string) => {
    try { decode(text) } catch (e) { return linkProblem(text, (e as Error).message) }
    return 'joined'
  }
  it('says what is wrong with it, and nothing while it is being typed', () => {
    usePrefs.setState({ locale: 'en' })
    const token = { v: 1, id: 'abc', n: 'dev', f: 'forge/dev', h: 'host', p: 22, u: 'agent', k: '', hk: '', e: 0 }
    expect(why('mango://jo')).toBeNull()
    expect(why('https://example.com')).toMatch(/isn't a Mango share link/)
    expect(why('mango://join/abc')).toMatch(/incomplete or damaged/)
    expect(why(encode(token))).toMatch(/incomplete or damaged/)
    expect(why(encode({ ...token, v: 2 }))).toMatch(/newer Mango/)
    usePrefs.setState({ locale: 'de' })
    expect(why(encode({ ...token, v: 2 }))).toMatch(/neueren Mango/)
  })
  it('tells a newer link apart in every language', () => {
    const newer = 'This share link is from a newer Mango. Update Mango to join it.'
    const link = 'mango://join/abc'
    const said = each(() => linkProblem(link, messageOf(new Error(newer))))
    expect(new Set(said).size).toBe(3)
    expect(said).toEqual(each(() => linkProblem(link, newer)))
    expect(said).not.toEqual(each(() => linkProblem(link, 'That is not a Mango share link.')))
  })
})

describe('what went wrong', () => {
  it('is said in the language shown, what git or a server said is not', () => {
    const [en, de, ru] = each(() => messageOf(new Error('Write a commit message first')))
    expect([en, de]).toEqual(['Write a commit message first', 'Schreibe zuerst eine Commit-Nachricht'])
    expect(ru).toMatch(/[а-я]/)
    for (const text of ['fatal: not a git repository', 'gh: Not Found (HTTP 404)']) expect(each(() => messageOf(text))).toEqual([text, text, text])
  })
  it('stays in English where the file screens tell it apart by it', () => {
    for (const text of ['File changed on disk.', 'Choose a text file up to 512 KiB', 'This file is read-only or shared']) {
      expect(each(() => messageOf(new Error(text)))).toEqual([text, text, text])
    }
  })
})

import { afterEach, describe, expect, it } from 'vitest'
import type { Locale } from '~/i18n/locales'
import type { BackgroundTask } from '~/types/chat'
import { usePrefs } from '@/state/prefs'
import { plainOutput, taskDetail, taskElapsed, tasksLabel, taskState } from './tasks'

const task = (over: Partial<BackgroundTask> = {}): BackgroundTask => ({ id: 't', kind: 'command', title: 'pnpm test', status: 'running', startedAt: 1_000, ...over })
const each = <T>(show: () => T) => (['en', 'de', 'ru'] as Locale[]).map((locale) => {
  usePrefs.setState({ locale })
  return show()
})

afterEach(() => usePrefs.setState({ locale: 'system' }))

describe('background tasks', () => {
  it('says how many still run, and when none does', () => {
    expect(each(() => tasksLabel([task(), task({ id: 'b' })]))).toEqual(['2 in background', '2 im Hintergrund', 'В фоне: 2'])
    expect(each(() => tasksLabel([task(), task({ id: 'b', status: 'done' })]))[0]).toBe('1 in background')
    expect(each(() => tasksLabel([task({ status: 'done' }), task({ status: 'error' })]))).toEqual(['Background done', 'Hintergrund fertig', 'Фон завершён'])
  })
  it('gives each state a word and a tone', () => {
    const words = (status: BackgroundTask['status']) => each(() => taskState(task({ status })).word)
    expect(words('running')).toEqual(['running', 'läuft', 'выполняется'])
    expect(words('done')).toEqual(['finished', 'fertig', 'завершено'])
    expect(words('error')).toEqual(['failed', 'fehlgeschlagen', 'сбой'])
    expect(words('stopped')).toEqual(['stopped', 'gestoppt', 'остановлено'])
    expect((['running', 'done', 'error', 'stopped'] as const).map(status => taskState(task({ status })).tone)).toEqual(['busy', 'good', 'bad', 'idle'])
  })
  it('counts time until the end, or now', () => {
    usePrefs.setState({ locale: 'en' })
    expect(taskElapsed(task(), 73_000)).toBe('1m 12s')
    expect(taskElapsed(task({ status: 'done', endedAt: 9_000 }), 99_000)).toBe('8s')
  })
  it('keeps what the agent said about a task as it is', () => {
    expect(taskDetail(task())).toBeNull()
    expect(each(() => taskDetail(task({ activity: 'Reading files' })))).toEqual(Array(3).fill('Reading files'))
    expect(taskDetail(task({ status: 'error', activity: 'Reading files' }))).toBeNull()
    expect(each(() => taskDetail(task({ status: 'done', summary: '42 passed' })))).toEqual(Array(3).fill('42 passed'))
  })
  it('drops colour codes from output', () => {
    expect(plainOutput('\x1B[32m✓\x1B[0m ok')).toBe('✓ ok')
  })
})

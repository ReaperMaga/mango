import { expect, it } from 'vitest'
import type { Thread } from '~/types/chat'
import type { Key, Params } from '@/i18n'
import { translate } from '@/i18n/translate'
import { groupKey, NO_RUN, tagText, topics } from './organizer'

const tr = (locale: 'de' | 'ru') => (key: Key, params?: Params, count?: number) => translate(locale, key, params, count)
const chat = (title: string, over: Partial<Thread> = {}): Thread => ({
  id: title, title, projectPath: 'env://h/dev/app', status: 'working', agent: 'claude', mode: 'ask',
  model: 'default', seen: true, messages: [], createdAt: 1, updatedAt: 2, ...over,
})

it('finds tags by itself and names them in the language shown', () => {
  expect(topics(chat('Fix the login'))).toEqual(['Bug'])
  expect(['Bug', 'Tests', 'CI', 'мой'].map(tag => tagText(tag, tr('ru')))).toEqual(['Баг', 'Тесты', 'CI', 'мой'])
  expect(tagText('', tr('de'))).toBe('')
})

it('knows its own tag in whichever language it was written down', () => {
  expect(topics(chat('x'), { tags: 'Тесты, Bug, login' })).toEqual(['Tests', 'Bug', 'login'])
  expect(topics(chat('Fix it'), { tags: '' })).toEqual([])
})

it('gathers chats under names and ids, never under words', () => {
  expect(groupKey(chat('a'), 'Team')).toBe(NO_RUN)
  expect(groupKey(chat('a', { team: { run: 'r1' } as Thread['team'] }), 'Team')).toBe('r1')
  expect(groupKey(chat('a'), 'Agent')).toBe('Claude Code')
})

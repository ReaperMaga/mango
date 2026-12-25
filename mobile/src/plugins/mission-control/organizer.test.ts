import { expect, it } from 'vitest'
import type { Thread } from '~/types/chat'
import type { Key, Params } from '@/i18n'
import { translate } from '@/i18n/translate'
import { groupKey, keptTags, NO_RUN, shownTags, tagText, topics } from './organizer'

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

it('keeps tags the same in every language and shows them in the one chosen now', () => {
  const kept = keptTags('Тесты, Баг,  мой login, ')
  expect(kept).toBe('Tests, Bug,  мой login, ')
  expect(shownTags(kept, tr('ru'))).toBe('Тесты, Баг,  мой login, ')
  expect(shownTags(kept, tr('de'))).toBe('Tests, Bug,  мой login, ')
  // An earlier version kept them in the language shown then.
  expect(shownTags('Тесты, login', tr('de'))).toBe('Tests, login')
  expect(shownTags('Tests, login', tr('ru'))).toBe('Тесты, login')
  expect(['', 'Bugs, ci/cd, a b c'].map(tags => shownTags(keptTags(tags), tr('ru')))).toEqual(['', 'Bugs, ci/cd, a b c'])
})

it('gathers chats under names and ids, never under words', () => {
  expect(groupKey(chat('a'), 'Team')).toBe(NO_RUN)
  expect(groupKey(chat('a', { team: { run: 'r1' } as Thread['team'] }), 'Team')).toBe('r1')
  expect(groupKey(chat('a'), 'Agent')).toBe('Claude Code')
})

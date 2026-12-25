import { afterEach, describe, expect, it } from 'vitest'
import type { Locale } from '~/i18n/locales'
import { usePrefs } from '@/state/prefs'
import { linkState } from './linkState'

const each = <T>(show: () => T) => (['en', 'de', 'ru'] as Locale[]).map((locale) => {
  usePrefs.setState({ locale })
  return show()
})
type Args = Parameters<typeof linkState>
const word = (...args: Args) => each(() => linkState(...args).word)

afterEach(() => usePrefs.setState({ locale: 'system' }))

describe('linkState', () => {
  it('words a state in the language shown', () => {
    expect(word('pr', 'open')).toEqual(['Open', 'Offen', 'Открыт'])
    expect(word('pr', 'merged')[0]).toBe('Merged')
    expect(word('pr', 'draft')[0]).toBe('Draft')
    expect(word('issue', 'closed', 'not_planned')[0]).toBe('Not planned')
    expect(word('issue', 'closed', 'duplicate')[0]).toBe('Duplicate')
    for (const said of [word('pr', 'merged'), word('issue', 'closed', 'not_planned'), word('pr', 'closed')]) expect(new Set(said).size).toBe(3)
  })
  it('names what it is while the state is unknown', () => {
    expect(word('pr', undefined)).toEqual(each(() => linkState('pr', 'open').noun))
    expect(word('issue', undefined)[0]).toBe('Issue')
  })
  it('says merge request on GitLab', () => {
    expect(each(() => linkState('pr', 'open', null, 'gitlab').noun)).toEqual(['Merge request', 'Merge Request', 'Merge request'])
    expect(each(() => linkState('pr', 'open').noun)).toEqual(['Pull request', 'Pull Request', 'Pull request'])
    expect(linkState('issue', 'open', null, 'gitlab').icon).toBe('issue')
  })
  it('keeps the tone and icon in every language', () => {
    const look = (...args: Args) => {
      const all = each(() => { const { tone, icon } = linkState(...args); return `${tone} ${icon}` })
      expect(new Set(all).size).toBe(1)
      return all[0]
    }
    expect(look('pr', 'merged')).toBe('done pr-merged')
    expect(look('pr', 'draft')).toBe('queued pr-draft')
    expect(look('pr', 'closed')).toBe('error pr-closed')
    expect(look('issue', 'closed', 'completed')).toBe('done issue-done')
    expect(look('issue', 'closed', 'not_planned')).toBe('idle issue-skipped')
  })
})

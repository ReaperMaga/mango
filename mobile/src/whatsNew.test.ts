import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { RELEASES, UNRELEASED, compareVersions, groupItems, notesFor, noteText, shouldAnnounce, type PhoneRelease } from './whatsNew'

const r = (version: string): PhoneRelease => ({ version, items: [{ kind: 'new', text: `${version}.` }] })

describe('compareVersions', () => {
  it('orders by major, minor and patch, as numbers', () => {
    expect(compareVersions('0.3.0', '0.2.5')).toBeGreaterThan(0)
    expect(compareVersions('0.10.0', '0.9.9')).toBeGreaterThan(0)
    expect(compareVersions('1.0.0', '1.0.0')).toBe(0)
    expect(compareVersions('0.2.5', '0.3.0')).toBeLessThan(0)
  })

  it('has no order for what is not a version', () => {
    expect(compareVersions('0.3', '0.3.0')).toBeNull()
    expect(compareVersions('–', '0.3.0')).toBeNull()
  })
})

describe('notesFor', () => {
  const list = [r('0.4.0'), r('0.3.1'), r('0.3.0')]

  it('finds the entry of the version itself', () => {
    expect(notesFor('0.3.1', list)?.version).toBe('0.3.1')
  })

  it('falls back to the newest entry before a version with none', () => {
    expect(notesFor('0.3.5', list)?.version).toBe('0.3.1')
    expect(notesFor('9.0.0', list)?.version).toBe('0.4.0')
  })

  it('has nothing for an older build than every entry, or an unknown version', () => {
    expect(notesFor('0.2.9', list)).toBeNull()
    expect(notesFor('–', list)).toBeNull()
    expect(notesFor('0.3.0', [])).toBeNull()
  })

  it('does not depend on the order the entries are written in', () => {
    expect(notesFor('0.4.0', [r('0.3.0'), r('0.4.0'), r('0.3.1')])?.version).toBe('0.4.0')
  })
})

describe('groupItems and shouldAnnounce', () => {
  it('splits new from fixed, keeping the order', () => {
    const g = groupItems([{ kind: 'fix', text: 'a.' }, { kind: 'new', text: 'b.' }, { kind: 'new', text: 'c.' }])
    expect(g.new.map(i => i.text)).toEqual(['b.', 'c.'])
    expect(g.fix.map(i => i.text)).toEqual(['a.'])
  })

  it('announces once per version, only to someone who has set the app up, and only with notes', () => {
    expect(shouldAnnounce(null, '0.3.0', true, true)).toBe(true)
    expect(shouldAnnounce('0.2.5', '0.3.0', true, true)).toBe(true)
    expect(shouldAnnounce('0.3.0', '0.3.0', true, true)).toBe(false)
    expect(shouldAnnounce(null, '0.3.0', true, false)).toBe(false)
    expect(shouldAnnounce(null, '0.3.0', false, true)).toBe(false)
  })
})

describe('the shipped notes', () => {
  const version = (JSON.parse(readFileSync(new URL('../app.json', import.meta.url), 'utf8')) as { expo: { version: string } }).expo.version

  it('have an entry for the version in app.json (add one when you bump it)', () => {
    expect(RELEASES.some(x => x.version === version)).toBe(true)
  })

  it('list versions newest first, each once, with a sentence per item', () => {
    for (let i = 1; i < RELEASES.length; i++) expect(compareVersions(RELEASES[i - 1]!.version, RELEASES[i]!.version)).toBeGreaterThan(0)
    for (const rel of RELEASES) {
      expect(compareVersions(rel.version, '0.0.0')).not.toBeNull()
      expect(rel.items.length).toBeGreaterThan(0)
    }
    for (const item of [...RELEASES.flatMap(x => x.items), ...UNRELEASED]) {
      for (const locale of ['en', 'de', 'ru'] as const) {
        expect(noteText(item, locale).endsWith('.')).toBe(true)
        expect(noteText(item, locale).length).toBeLessThan(150)
      }
    }
  })

  it('are in every language, for the release shown and the next one', () => {
    for (const item of [...notesFor(version)!.items, ...UNRELEASED]) {
      expect(Array.isArray(item.text)).toBe(true)
      expect(new Set(item.text).size).toBe(3)
      expect(noteText(item, 'ru')).toMatch(/[а-яё]/i)
    }
  })

  it('keep the unreleased notes out of what is shown', () => {
    const shown = notesFor(version)?.items ?? []
    expect(shown.some(i => UNRELEASED.includes(i))).toBe(false)
  })
})

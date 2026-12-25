import { describe, expect, it } from 'vitest'
import {
  createLatest, extensionOf, folderOf, fromParam, isDirty, isMarkdown, isSecret, joinPath, kindOf, lastPart, matching, opened, pathOf,
  problemOf, savedAs, sorted, toParam,
} from './files'

const file = (name: string) => ({ name, folder: false })
const folder = (name: string) => ({ name, folder: true })

describe('leaving with edits', () => {
  it('asks only while the draft differs from the file', () => {
    const e = opened('one', 'v1')
    expect(isDirty(null)).toBe(false)
    expect(isDirty(e)).toBe(false)
    expect(isDirty({ ...e, draft: 'two' })).toBe(true)
    expect(isDirty({ ...e, draft: 'one' })).toBe(false)
    expect(isDirty({ ...opened('', 'v'), draft: '' })).toBe(false)
  })

  it('keeps what was typed while a save was on its way, and saves over the new version', () => {
    const typed = { ...opened('one', 'v1'), draft: 'two, and more' }
    const after = savedAs(typed, 'two', 'v2')
    expect(after).toEqual({ saved: 'two', version: 'v2', draft: 'two, and more' })
    expect(isDirty(after)).toBe(true)
    expect(isDirty(savedAs({ ...typed, draft: 'two' }, 'two', 'v2'))).toBe(false)
  })
})

describe('a late answer', () => {
  it('is dropped once another file was asked for', async () => {
    const latest = createLatest()
    const shown: string[] = []
    const read = async (name: string, ms: number) => {
      const mine = latest.next()
      await new Promise(r => setTimeout(r, ms))
      if (mine()) shown.push(name)
    }
    await Promise.all([read('slow.ts', 20), read('quick.ts', 1)])
    expect(shown).toEqual(['quick.ts'])
  })

  it('is dropped once the screen is gone', () => {
    const latest = createLatest()
    const mine = latest.next()
    expect(mine()).toBe(true)
    latest.drop()
    expect(mine()).toBe(false)
  })
})

describe('names', () => {
  const odd = ['100%25.txt', 'a%2Fb', 'a b+c.ts', '~1~0%~', 'back\\slash.txt', 'line\nbreak', '..hidden', 'ünïcode 文件.md', '#?&=.ts', '-rf']

  it('come back from a route as they were, however often it decodes them', () => {
    for (const name of odd) {
      const path = joinPath('src/odd names', name)
      expect(fromParam(toParam(path))).toBe(path)
      expect(fromParam(decodeURIComponent(decodeURIComponent(toParam(path))))).toBe(path)
      expect(pathOf(toParam(path))).toBe(path)
    }
  })

  it('are parted by slashes only', () => {
    expect(lastPart('src/back\\slash.txt')).toBe('back\\slash.txt')
    expect(folderOf('src/orders/a.ts')).toBe('src/orders')
    expect(folderOf('a.ts')).toBe('')
    expect(joinPath('', 'a.ts')).toBe('a.ts')
  })

  it('never lead out of the project', () => {
    expect(pathOf(undefined)).toBe('')
    for (const bad of ['../x', 'src/../../x', '/etc/passwd', 'a\0b']) expect(pathOf(bad)).toBeNull()
  })

  it('say how a file opens', () => {
    expect(['a.PNG', 'a.jpeg', 'a.mp3', 'a.MOV', 'a.svg', 'png', '.mp4', 'a.png.txt'].map(kindOf))
      .toEqual(['picture', 'picture', 'audio', 'video', 'text', 'text', 'text', 'text'])
    expect(extensionOf('v1.2/Makefile')).toBe('')
    expect(isMarkdown('docs/README.MD')).toBe(true)
    expect(['.env', 'app/.env.local', '.envrc', 'my.env', '.env/readme'].map(isSecret)).toEqual([true, true, false, false, false])
  })
})

describe('a folder', () => {
  const entries = [file('b.ts'), folder('src'), file('A.ts'), folder('.github'), file('a.ts')]

  it('has its folders first, then names whatever their case', () => {
    expect(sorted(entries).map(e => e.name)).toEqual(['.github', 'src', 'A.ts', 'a.ts', 'b.ts'])
    expect(entries[0]!.name).toBe('b.ts')
  })

  it('is searched by part of a name', () => {
    expect(matching(entries, ' A.T ').map(e => e.name)).toEqual(['A.ts', 'a.ts'])
    expect(matching(entries, '  ')).toHaveLength(entries.length)
    expect(matching(entries, '.*')).toEqual([])
  })
})

describe('what went wrong', () => {
  it('is told apart by what the scripts say', () => {
    const kinds = {
      'File changed on disk. Copy your edits before reloading.': 'changed',
      'Choose a text file up to 512 KiB': 'tooLarge',
      'Choose media up to 8 MiB': 'tooLarge',
      'The edit exceeds the text limit': 'tooLarge',
      'a.png is 12 MB; pictures up to 10 MB are shown in a chat': 'tooLarge',
      'Unsupported file': 'notText',
      'This file is not UTF-8 text': 'notText',
      'Unsupported media file': 'notMedia',
      'a.png is not a PNG, JPEG, GIF, WebP, AVIF or BMP picture': 'notMedia',
      'This file is read-only or shared': 'readOnly',
      'Could not reach forge': 'other',
    }
    for (const [message, kind] of Object.entries(kinds)) expect(problemOf(message)).toEqual({ kind, reason: message })
  })

  it('is the last line of a script that broke off', () => {
    const trace = 'Traceback (most recent call last):\n  File "<string>", line 12\nFileNotFoundError: [Errno 2] No such file or directory: \'a.ts\'\n'
    expect(problemOf(trace)).toEqual({ kind: 'gone', reason: 'FileNotFoundError: [Errno 2] No such file or directory: \'a.ts\'' })
    expect(problemOf('').kind).toBe('other')
  })
})

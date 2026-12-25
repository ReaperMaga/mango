import { describe, expect, it } from 'vitest'
import type { Translate } from '@/i18n'
import { translate } from '@/i18n/translate'
import { swipeActions, undoMessage } from './swipeActions'

const ids = (status: Parameters<typeof swipeActions>[0]['status'], archived = false, elsewhere = false) => swipeActions({ status, archived }, elsewhere)

describe('swipeActions', () => {
  it('settles a chat that is in progress or failed, first, and offers to archive it', () => {
    expect(ids('working')).toEqual(['settle', 'archive'])
    expect(ids('error')).toEqual(['settle', 'archive'])
  })

  it('puts a settled chat back, first', () => {
    expect(ids('done')).toEqual(['unsettle', 'archive'])
  })

  it('leaves a chat alone while its run is going or waits on you', () => {
    expect(ids('running')).toEqual([])
    expect(ids('queued')).toEqual([])
    expect(ids('waiting')).toEqual([])
  })

  it('leaves a chat another computer runs, and an archived one, alone', () => {
    expect(ids('working', false, true)).toEqual([])
    expect(ids('working', true)).toEqual([])
  })
})

describe('undoMessage', () => {
  const en: Translate = (key, params, count) => translate('en', key, params, count)

  it('names the chat and what happened to it', () => {
    expect(undoMessage('settle', 'Add dark mode', en)).toBe('Settled “Add dark mode”')
    expect(undoMessage('unsettle', 'Add dark mode', en)).toBe('Reopened “Add dark mode”')
    expect(undoMessage('archive', 'Add dark mode', en)).toBe('Archived “Add dark mode”')
    expect(undoMessage('settle', 'Add dark mode', (key, params) => translate('de', key, params))).toBe('„Add dark mode“ erledigt')
  })

  it('has a word for a chat with no title', () => {
    expect(undoMessage('settle', '  ', en)).toBe('Settled “Chat”')
  })
})

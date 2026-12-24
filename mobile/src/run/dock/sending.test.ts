import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { TeamMessage } from '~/types/orchestration'
import { REFUSED } from '@/remote/teams'
import { keyOfText } from '@/i18n/ofText'
import { translate, type Key, type Translate } from '@/i18n/translate'
import { questionText } from '../problem'
import { ANSWER_UNCONFIRMED, answerKey, stillSending } from './sending'

const message = (id: string, text: string, over: Partial<TeamMessage> = {}): TeamMessage => ({ id, text, at: 1, ...over })
const sent = (text: string, seen: string[] = [], over: Partial<TeamMessage> = {}) => ({ message: message(`sending-${text}`, text, over), seen })

describe('messages on their way', () => {
  it('are gone once the copy has them, each for one of its own', () => {
    expect(stillSending([sent('Go on')], []).map(m => m.text)).toEqual(['Go on'])
    expect(stillSending([sent('Go on')], [message('m-1', 'Go on')])).toEqual([])
    expect(stillSending([sent('Go on'), sent('Go on')], [message('m-1', 'Go on')])).toHaveLength(1)
    expect(stillSending([sent('A'), sent('B')], [message('m-1', 'B')]).map(m => m.text)).toEqual(['A'])
  })

  it('are not taken for what the copy had before, or for what a member said', () => {
    expect(stillSending([sent('Go on', ['m-1'])], [message('m-1', 'Go on')])).toHaveLength(1)
    expect(stillSending([sent('Go on')], [message('m-1', 'Go on', { sender: 'w1', recipient: 'w2' })])).toHaveLength(1)
  })

  it('are found when the environment tidied their words, for the same person only', () => {
    expect(stillSending([sent('Go  on', [], { recipient: 'w1' })], [message('m-1', 'Go on', { recipient: 'w1' })])).toEqual([])
    expect(stillSending([sent('Go  on', [], { recipient: 'w1' })], [message('m-1', 'Go on')])).toHaveLength(1)
  })
})

it('a question asked again is another question', () => {
  expect(answerKey({ id: 'd', revision: 1 })).not.toBe(answerKey({ id: 'd', revision: 2 }))
})

it('what Mango asks itself is said in the person\'s language, line by line, and an agent\'s question stays as it is', () => {
  const written = readFileSync(new URL('../../../../app/utils/runDecisions.ts', import.meta.url), 'utf8')
  const t = ((key: Key) => translate('de', key)) as Translate
  for (const line of ['Phase sign-off required', 'Required tests have no current result', 'Review and approve the proposed plan.']) {
    expect(written).toContain(`'${line}'`)
    expect(questionText(line, t)).not.toBe(line)
  }
  expect(questionText('pnpm test\nPhase sign-off required', t)).toBe('pnpm test\nDiese Phase braucht deine Freigabe')
})

it('every refusal is said in the person\'s language, and an unconfirmed answer is known by the backend\'s own words', () => {
  expect(Object.values(REFUSED).filter(text => !keyOfText(text))).toEqual([])
  const backend = readFileSync(new URL('../../remote/sshBackend.ts', import.meta.url), 'utf8')
  expect(backend).toContain(ANSWER_UNCONFIRMED)
  for (const text of ['This answer was not accepted. Check the latest decision.', 'Refresh the run before resuming.', 'Refresh this team before controlling it.']) {
    expect(backend).toContain(text)
    expect(keyOfText(text)).toBeTruthy()
  }
})

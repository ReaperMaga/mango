import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Attachment } from '~/types/chat'
import type { DecisionAction, Orchestration, TeamMessage } from '~/types/orchestration'
import type { Step } from '~/utils/runSteps'
import { applyInboxAction } from '~/utils/runInbox'
import { createMockBackend } from '@/remote/mockBackend'
import { MOCK_RUNS_PATH, mockRunId } from '@/remote/mockRuns'
import { REFUSED, heldSteer, inboxFile, type TeamRun } from '@/remote/teams'
import { keyOfText } from '@/i18n/ofText'
import { translate, type Key, type Translate } from '@/i18n/translate'
import { questionText, questionTitle } from '../problem'
import { ANSWER_UNCONFIRMED, answerKey, answerPayload, stillSending } from './sending'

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

describe('an answer', () => {
  const file: Attachment = { id: 'a1', kind: 'image', name: 'prices.png', mime: 'image/png', path: '/home/agent/.local/share/mango/attachments/a1/prices.png', size: 9 }
  /** The answer as the phone sends it to `name`'s question, and that question as the coordinator's own reducer leaves it. */
  const answered = async (name: 'question' | 'approval' | 'signoff', action: DecisionAction, said: Parameters<typeof answerPayload>[2], rest = false) => {
    const read = (await createMockBackend(null, [name]).teamRuns(MOCK_RUNS_PATH)).find(x => x.run.id === mockRunId(name))!
    const team: TeamRun = rest ? { ...read, driver: null, run: { ...read.run, status: 'paused' } } : read
    const open = team.run.decisions!.find(d => d.status === 'pending')!
    const act = { kind: 'steer', team, payload: answerPayload(open, action, said) } as const
    let run: Orchestration
    if (rest) run = heldSteer(team, act, 'm-1')
    else {
      const sent = inboxFile(team, act, 'm-1')
      run = JSON.parse(JSON.stringify(team.run)) as Orchestration
      expect(applyInboxAction(run, sent.payload, sent.id)).toBe(true)
    }
    return run.decisions!.find(d => d.id === open.id)!
  }

  it('of an option takes along what was written and the files', async () => {
    for (const rest of [false, true]) {
      const d = await answered('question', 'answer', { option: 'Round up', text: ' As in the picture. ', attachments: [file] }, rest)
      expect(d).toMatchObject({ status: 'answered', answer: 'Round up\nAs in the picture.', attachments: [{ path: file.path }] })
    }
    expect((await answered('question', 'answer', { option: 'Round up' })).answer).toBe('Round up')
  })

  it('of Approve and Sign takes them along too', async () => {
    for (const name of ['approval', 'signoff'] as const) {
      const d = await answered(name, 'approve', { text: 'Fine for me.', attachments: [file] })
      expect([name, d.status, d.answer, d.attachments?.map(a => a.path)]).toEqual([name, 'answered', 'Fine for me.', [file.path]])
      expect((await answered(name, 'approve', {})).status).toBe('answered')
    }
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

it('a question\'s step is named the same way, and other steps keep their own name', () => {
  const t = ((key: Key) => translate('de', key)) as Translate
  const run = { decisions: [{ id: 'd1', question: 'Phase sign-off required' }, { id: 'd2', question: 'Which service?' }] } as Orchestration
  const step = (kind: string, decision?: string) => ({ kind, decision }) as Step
  expect(questionTitle(run, step('question', 'd1'), t)).toBe('Diese Phase braucht deine Freigabe')
  expect(questionTitle(run, step('question', 'd2'), t)).toBe('Which service?')
  expect(questionTitle(run, step('question', 'gone'), t)).toBeNull()
  expect(questionTitle(run, step('task'), t)).toBeNull()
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

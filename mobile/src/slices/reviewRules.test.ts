import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockBackend } from '@/remote/mockBackend'
import type { RulesSave } from '@/remote/workspace'
import { loadRules, putRule, saveRules } from './reviewRules'

const PATH = 'env://mock-forge/dev/home/agent/work/shop-api'
const EMPTY = 'env://mock-forge/dev/home/agent/work/mango'
const remote = vi.hoisted(() => ({ reviewRules: vi.fn() }))
vi.mock('@/remote', () => ({ backend: remote }))

const none = () => null
let real: ReturnType<typeof createMockBackend>
const file = async (path = PATH) => (await real.reviewRules(path)).content
/** Somebody else adds a rule to the file. */
const elsewhere = async (line: string) => {
  const { version, content } = await real.reviewRules(PATH)
  await real.reviewRules(PATH, { version, content: `${content!.trimEnd()}\n- ${line}\n` })
}

beforeEach(() => {
  real = createMockBackend()
  remote.reviewRules.mockReset()
  remote.reviewRules.mockImplementation((path: string, save?: RulesSave) => real.reviewRules(path, save))
})

describe('the review rules on the phone', () => {
  it('shows one rule on a line and saves them as the list they were', async () => {
    const { rules } = await loadRules(PATH, none)
    expect(rules.text).not.toContain('- ')
    expect(await saveRules(PATH, { ...rules, text: `${rules.text}\nTimes are in UTC` })).toMatchObject({ saved: true, rules: { text: `${rules.text}\nTimes are in UTC` } })
    expect(await file()).toBe(`${rules.file!.trimEnd()}\n- Times are in UTC\n`)
  })

  it('makes the file of a project that has none', async () => {
    const { rules } = await loadRules(EMPTY, none)
    expect(rules).toEqual({ file: null, version: null, text: '' })
    expect(await saveRules(EMPTY, { ...rules, text: 'Times are in UTC' })).toMatchObject({ saved: true })
    expect(await file(EMPTY)).toBe('# Review rules\n\n- Times are in UTC\n')
  })

  it('overwrites nothing that was written meanwhile, and loses nothing that was typed', async () => {
    const { rules } = await loadRules(PATH, none)
    const mine = { ...rules, text: `${rules.text}\nMine` }
    await elsewhere('Theirs')
    const now = await saveRules(PATH, mine)
    expect(now.saved).toBe(false)
    expect(now.rules.text.split('\n').slice(-2)).toEqual(['Theirs', 'Mine'])
    expect(await file()).not.toContain('Mine')
    expect(await saveRules(PATH, now.rules)).toMatchObject({ saved: true })
    expect(await file()).toMatch(/- Theirs\n- Mine\n$/)
  })

  it('goes on with what was not saved when the sheet opens again', async () => {
    const { rules } = await loadRules(PATH, none)
    const mine = { ...rules, text: `${rules.text}\nMine` }
    expect(await loadRules(PATH, () => mine)).toEqual({ rules: mine, moved: false })
    await elsewhere('Theirs')
    const again = await loadRules(PATH, () => mine)
    expect(again.moved).toBe(true)
    expect(again.rules.text).toMatch(/Theirs\nMine$/)
  })

  it('keeps what is typed while the file is read again', async () => {
    let draft = (await loadRules(PATH, none)).rules
    let arrive = () => {}
    remote.reviewRules.mockImplementationOnce(async (path: string) => {
      await new Promise<void>((r) => { arrive = r })
      return real.reviewRules(path)
    })
    const again = loadRules(PATH, () => draft)
    draft = { ...draft, text: `${draft.text}\nMine` }
    await elsewhere('Theirs')
    arrive()
    expect(await again).toMatchObject({ moved: true, rules: { text: expect.stringMatching(/Theirs\nMine$/) } })
  })

  it('adds a rule once', async () => {
    await putRule(PATH, 'Times are in UTC')
    const once = await file()
    expect(once).toMatch(/- Times are in UTC\n$/)
    await putRule(PATH, 'times are in UTC.')
    expect(await file()).toBe(once)
  })

  it('adds it to what the file says now, and gives up when it never holds still', async () => {
    remote.reviewRules.mockImplementationOnce(async (path: string) => {
      const was = await real.reviewRules(path)
      await elsewhere('Theirs')
      return was
    })
    await putRule(PATH, 'Mine')
    expect(await file()).toMatch(/- Theirs\n- Mine\n$/)
    remote.reviewRules.mockResolvedValue({ content: '- a\n', version: 'x', changed: true })
    await expect(putRule(PATH, 'Other')).rejects.toThrow(/changed on disk/)
  })
})

import { afterEach, describe, expect, it } from 'vitest'
import type { Locale } from '~/i18n/locales'
import { usePrefs } from '@/state/prefs'
import { approvalReason, askTitle, chatTitle, contextPart, noticeText, taskTitle, toolLabel, toolSummary } from './texts'

/** A text in English, German and Russian, one after the other: the language may change at any time. */
const each = (show: () => string) => (['en', 'de', 'ru'] as Locale[]).map((locale) => {
  usePrefs.setState({ locale })
  return show()
})

afterEach(() => usePrefs.setState({ locale: 'system' }))

describe('the texts Mango keeps in a chat', () => {
  it('names a chat that has no title of its own yet', () => {
    expect(each(() => chatTitle('New chat'))).toEqual(['New chat', 'Neuer Chat', 'Новый чат'])
    expect(each(() => chatTitle('Fix the build'))).toEqual(Array(3).fill('Fix the build'))
  })

  it('names the chats Mango titled itself, copies of them too', () => {
    for (const title of ['Create a pull request', 'Create a merge request', 'Create a release', 'Sub-agent', 'Team member', 'New chat (branch)', 'Fix the cart (branch) (continued)', 'Worker 3']) {
      const said = each(() => chatTitle(title))
      expect(said[0]).toBe(title)
      expect(said[2], title).not.toMatch(/Create|request$(?<!pull request|merge request)|release|agent|member|branch|continued|Worker/)
      if (title !== 'Worker 3') expect(said[1], title).not.toBe(title)
    }
    expect(each(() => chatTitle('Fix the cart (branch) (continued)'))).toEqual([
      'Fix the cart (branch) (continued)', 'Fix the cart (Abzweigung) (Fortsetzung)', 'Fix the cart (ответвление) (продолжение)'])
    for (const own of ['Fix the (branch) picker', '(branch)', 'Create a release note', 'Workers 3', 'background task']) expect(each(() => chatTitle(own))).toEqual([own, own, own])
    expect(each(() => taskTitle('Background command'))).toEqual(['Background command', 'Hintergrundbefehl', 'Фоновая команда'])
    expect(each(() => taskTitle('pnpm dev'))).toEqual(['pnpm dev', 'pnpm dev', 'pnpm dev'])
  })

  it('says what woke the agent, and leaves the names of its tasks', () => {
    expect(each(() => noticeText('A background task finished.'))).toEqual(['A background task finished.', 'Eine Hintergrundaufgabe ist fertig.', 'Фоновая задача завершена.'])
    const title = 'Run the tests: all of them'
    for (const who of ['Sub-agent', 'Background command', 'Background task']) {
      for (const how of ['finished', 'failed', 'was stopped']) {
        const [en, de, ru] = each(() => noticeText(`${who} ${how}: ${title}`))
        expect(en).toBe(`${who} ${how}: ${title}`)
        expect(new Set([en, de, ru]).size, en).toBe(3)
        for (const said of [de, ru]) {
          expect(said!.endsWith(`: ${title}`)).toBe(true)
          expect(said).not.toMatch(/finished|failed|stopped|agent finished|Background/)
        }
      }
    }
    // Several at once, one of them a command of two lines, one nobody named.
    const several = 'Sub-agent finished: Look at the cart\nBackground command failed: pnpm build &&\n  pnpm test\nBackground task was stopped: Background task'
    expect(each(() => noticeText(several))[1]).toBe('Sub-Agent fertig: Look at the cart\nHintergrundbefehl fehlgeschlagen: pnpm build &&\n  pnpm test\nHintergrundaufgabe gestoppt: Hintergrundaufgabe')
    const agent = 'The background task finished: all tests pass'
    expect(each(() => noticeText(agent))).toEqual([agent, agent, agent])
  })

  it('words tool rows', () => {
    expect(each(() => toolLabel('Delegated'))).toEqual(['Delegated', 'Delegiert', 'Поручено'])
    expect(each(() => toolLabel('Used'))[0]).toBe('Used')
    expect(each(() => toolSummary('finished in 2.4s'))[0]).toBe('finished in 2.4s')
    expect(each(() => toolSummary('did not finish'))[1]).not.toBe('did not finish')
  })

  it('counts, with the plurals of Russian', () => {
    expect(each(() => toolSummary('1 images'))[0]).toBe('1 image')
    usePrefs.setState({ locale: 'ru' })
    expect([1, 3, 5, 21, 112].map(n => toolSummary(`${n} lines`))).toEqual(['1 строка', '3 строки', '5 строк', '21 строка', '112 строк'])
    usePrefs.setState({ locale: 'de' })
    expect([1, 42].map(n => toolSummary(`${n} lines`))).toEqual(['1 Zeile', '42 Zeilen'])
  })

  it('says who wants what', () => {
    expect(each(() => askTitle('Codex wants to run a command'))).toEqual([
      'Codex wants to run a command', 'Codex möchte einen Befehl ausführen', 'Codex хочет выполнить команду'])
    expect(each(() => askTitle('Claude Code wants to use the Linear tools'))[0]).toBe('Claude Code wants to use the Linear tools')
    expect(each(() => approvalReason('Allow to let it carry out the plan.'))[1]).not.toBe('Allow to let it carry out the plan.')
    expect(each(() => contextPart('Free space'))[0]).toBe('Free space')
  })

  it('says why a run failed, and an error inside a notice', () => {
    const texts = [
      'Codex is not signed in. Open Settings > Agents and sign in.',
      'Mango: nothing was connected to this run for 30 minutes, so it was stopped.',
      'Not sent: a.png. File is empty.',
    ]
    for (const text of texts) {
      const said = each(() => noticeText(text))
      expect(said[0]).toBe(text)
      expect(new Set(said).size, text).toBe(3)
    }
    const around = (error: string) => `Could not make a worktree for this chat: ${error}. Nothing ran yet; send a message to try again (what you wrote goes along).`
    // `errorText` takes the full stop off, and git's own words stay.
    const [en, de] = each(() => noticeText(around('This project has no GitHub remote, so it has no releases to show')))
    expect(en).toBe(around('This project has no GitHub remote, so it has no releases to show'))
    expect(de).toContain('Dieses Projekt hat kein GitHub-Remote')
    expect(de).not.toMatch(/GitHub remote|\.\./)
    for (const said of each(() => noticeText(around('fatal: invalid reference: main')))) expect(said).toContain('fatal: invalid reference: main')
    for (const said of each(() => noticeText('API Error: 529 Overloaded'))) expect(said).toBe('API Error: 529 Overloaded')
  })

  it('words notices, those of a handoff and of a question to another agent too', () => {
    expect(each(() => noticeText('Stopped.'))).toEqual(['Stopped.', 'Gestoppt.', 'Остановлено.'])
    const texts = [
      'Compacted: 120k to 20k tokens.',
      'New conversation. Codex no longer sees the messages above.',
      'Could not make a worktree for this chat: no space left. Nothing ran yet; send a message to try again (what you wrote goes along).',
      'Nothing to hand off yet: /handoff starts a new chat from a conversation that has gone on for a while.',
      'Continues “Fix “cart”. Then ship”. Claude Code gets this handoff with your first message, not the conversation before it.',
      'Continued in a new chat: “Fix the cart (continued)”.',
      'Asked OpenCode',
      'Only a top-level chat can ask another agent.',
      'Use /ask codex <question> with a plain text question and no attachments.',
      'The call failed.',
    ]
    for (const text of texts) {
      const [en, de, ru] = each(() => noticeText(text))
      expect(en).toBe(text)
      expect(new Set([en, de, ru]).size).toBe(3)
    }
    expect(each(() => noticeText(texts[4]!))[1]).toContain('„Fix “cart”. Then ship“ fort. Claude Code erhält')
    expect(each(() => noticeText('Continued in a new chat: “Fix the cart (continued)”.'))[2]).toBe('Продолжено в новом чате: «Fix the cart (продолжение)».')
  })

  it('shows a text it does not know as it was written', () => {
    const own = 'Asked for permission, 3 lines {n} | more'
    for (const show of [chatTitle, toolLabel, toolSummary, askTitle, approvalReason, noticeText, contextPart]) {
      expect(each(() => show(own))).toEqual([own, own, own])
    }
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentUsage } from '~/agents/types'
import { sayText } from '@/i18n/ofText'
import { translate } from '@/i18n/translate'
import { usePrefs } from '@/state/prefs'
import { adapters } from './adapters'
import { readUsage } from './usage'

vi.mock('@/remote', () => ({ backend: { real: true, spawnFor: () => vi.fn() } }))

const { locale } = usePrefs.getState()
afterEach(() => {
  vi.restoreAllMocks()
  usePrefs.setState({ locale })
})

describe('the plan limits of an agent', () => {
  const reports = (usage: AgentUsage) => vi.spyOn(adapters.codex!, 'readUsage').mockResolvedValue(usage)

  it('keep their note as the adapter wrote it, which the screen says in the person’s language', async () => {
    const note = 'No plan limits: Codex is signed in with an API key, billed per token.'
    reports({ plan: null, windows: [], note })
    usePrefs.setState({ locale: 'de' })
    expect((await readUsage('codex', 'h1', 'dev')).note).toBe(note)
    for (const locale of ['de', 'ru'] as const) {
      expect(sayText(note, (key, params, count) => translate(locale, key, params, count))).toBe(translate(locale, 'm.problems.codexByToken'))
    }
  })

  it('stay as they came without one', async () => {
    const usage: AgentUsage = { plan: 'Plus', windows: [{ id: 'weekly', label: 'Weekly', percent: 12, resetsAt: null }] }
    reports(usage)
    expect(await readUsage('codex', 'h1', 'dev')).toBe(usage)
  })
})

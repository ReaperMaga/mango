import { afterEach, describe, expect, it, vi } from 'vitest'
import type { AgentUsage } from '~/agents/types'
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

  it('come with their note in the person’s language', async () => {
    reports({ plan: null, windows: [], note: 'No plan limits: Codex is signed in with an API key, billed per token.' })
    usePrefs.setState({ locale: 'de' })
    expect(await readUsage('codex', 'h1', 'dev')).toEqual({ plan: null, windows: [], note: translate('de', 'm.problems.codexByToken') })
    usePrefs.setState({ locale: 'ru' })
    expect((await readUsage('codex', 'h1', 'dev')).note).toBe(translate('ru', 'm.problems.codexByToken'))
  })

  it('stay as they came without one', async () => {
    const usage: AgentUsage = { plan: 'Plus', windows: [{ id: 'weekly', label: 'Weekly', percent: 12, resetsAt: null }] }
    reports(usage)
    expect(await readUsage('codex', 'h1', 'dev')).toBe(usage)
  })
})

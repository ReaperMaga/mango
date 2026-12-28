import { AGENTS } from '~/types/chat'
import type { RunData } from '~/composables/runWorkspace'
import { useStepWords } from '~/composables/runStepWords'
import { formatTokens } from '~/agents/context'
import { formatCost, personaRipeness } from '~/utils/orchestratorView'
import { lastOfficeSteps } from '~/utils/officeActivity'
import { liveTool } from '~/utils/runWorkspace'
import { useThreads } from '~/stores/threads'
import type { OrchestrationStats } from '~/utils/orchestration'

/** What the team is doing, shared by the Run panel and the office. */
export function useRunPeople(getData: () => RunData, getStats: () => OrchestrationStats | null) {
  const threads = useThreads()
  const { t, personaName, roleShown, strictnessText, modelText, doer, doing, title, fullTitle } = useStepWords(getData)
  return computed(() => {
    const { run, steps } = getData()
    const stats = getStats()
    const all = [...steps.all.values()]
    const latestByPerson = lastOfficeSteps(steps, doer)
    return (stats?.personas ?? []).map(s => {
      const p = run.personas.find(x => x.id === s.id)
      const own = s.chat ? threads.byId(s.chat) : null
      // As shown: with the turn a run driven elsewhere has under way (`threads.shown`).
      const chat = own && threads.shown(own)
      const mine = all.filter(x => doer(x) === s.id)
      const step = mine.find(x => x.state === 'wait') ?? mine.find(x => x.state === 'run')
      const decision = run.decisions?.some(d => d.status === 'pending' && d.persona === s.id)
      const asks = chat?.status === 'waiting' && run.status === 'running'
      const tool = run.status === 'running' && chat && liveTool(chat)
      const live = decision || asks ? { text: t(decision ? 'teamUI.hasQuestion' : 'runUI.needs'), tone: 'is-wait' }
        : chat?.status === 'error' && run.status !== 'done' ? { text: t('orchestrator.overview.personaState.failed'), tone: 'is-fail' }
          : tool ? { text: t('runUI.' + tool.key, { name: tool.name ?? '' }), tone: 'is-run' }
            : step?.state === 'run' ? { text: step.kind === 'task' ? title(step) : doing(step), tone: 'is-run' } : null
      const about = [modelText(s.agent, s.model, run.projectPath), strictnessText(p)].filter(Boolean).join(' · ')
      const usage = [
        t('orchestrator.overview.turns', s.turns), s.tokensIn + s.tokensOut ? t('orchestrator.overview.tokens', { n: formatTokens(s.tokensIn + s.tokensOut) }) : '',
        formatCost(s.costUsd), s.role === 'reviewer' ? t('orchestrator.overview.findingsRaised', s.findings) : '',
      ].filter(Boolean).join(' · ')
      const dot = live?.tone === 'is-wait' ? 'waiting' as const : live?.tone === 'is-run' ? 'running' as const : personaRipeness(s.state, run.status, chat ? chat.status : null)
      const latest = step ?? latestByPerson.get(s.id)
      const status = live ? live.text
        : step?.state === 'wait' ? t('runUI.needs')
          : run.status === 'paused' && dot === 'idle' ? t('orchestrator.state.paused')
            : dot === 'done' ? t('orchestrator.state.done') : t('shell.status.' + dot)
      const activity = latest && live?.tone !== 'is-run' ? status + ' · ' + fullTitle(latest) : status
      return {
        id: s.id, agent: s.agent, group: p?.groupId, name: personaName(p), live, about, step, chat: own?.id ?? null,
        role: s.role, dot, latest, activity, status,
        tip: [personaName(p), [AGENTS[s.agent].name, about, roleShown(p)].filter(Boolean).join(' · '), own ? usage : t('orchestrator.overview.noChat')].join('\n'),
      }
    })
  })
}

export type RunPerson = ReturnType<typeof useRunPeople>['value'][number]

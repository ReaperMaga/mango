import { AGENTS } from '~/types/chat'
import type { Persona } from '~/types/orchestration'
import { formatTokens } from '~/agents/context'
import { formatCost, personaRipeness } from '~/utils/orchestratorView'
import { groupFindings, type FindingGroup } from '~/utils/reviewFindings'
import { placements } from '~/utils/runTasks'
import { liveTool } from '~/utils/runWorkspace'
import type { DotStatus } from '@/ui'
import type { RunData } from '../data'
import type { PhoneRunWords } from '../words'

/** The team, what is open and what it cost, worked out (the desktop's `OrchestratorTeamPanel.vue`). Pure: the words are handed in. */

type Words = Pick<PhoneRunWords, 't' | 'personaName' | 'roleShown' | 'strictnessText' | 'modelText' | 'doer' | 'doing' | 'title' | 'reason'>

export interface Member {
  id: string
  persona: Persona | undefined
  name: string
  /** Its role, its model and a reviewer's strictness. */
  about: string
  /** What it does, asks or waits for. */
  live: { text: string; tone: 'waiting' | 'running' | 'error' | 'subtle' } | null
  dot: DotStatus
  /** Its chat, once this phone has it. */
  chat: string | null
}

/** Everyone in the team's order, but those that need the person first. */
export function members(data: RunData, words: Words): Member[] {
  const { run, stats, steps, chats, path } = data
  const { t } = words
  const all = [...steps.all.values()]
  const running = run.status === 'running'
  const list = stats.personas.map((s): Member => {
    const persona = run.personas.find(p => p.id === s.id)
    const chat = chats[s.id]
    const own = all.filter(x => words.doer(x) === s.id)
    const step = own.find(x => x.state === 'wait') ?? own.find(x => x.state === 'run')
    const held = running && !step ? own.find(x => x.state === 'hold') : undefined
    const tool = running && liveTool(chat)
    const asks = run.decisions?.some(d => d.status === 'pending' && d.persona === s.id) ? t('teamUI.hasQuestion')
      : chat?.status === 'waiting' && running ? t('runUI.needs') : ''
    const waits = held ? words.reason(held) : ''
    const live: Member['live'] = asks ? { text: asks, tone: 'waiting' }
      : chat?.status === 'error' && run.status !== 'done' ? { text: t('orchestrator.overview.personaState.failed'), tone: 'error' }
        : step?.state === 'run' && step.kind === 'task' ? { text: words.title(step), tone: 'running' }
          : tool ? { text: t(`runUI.${tool.key}` as 'runUI.working', { name: tool.name ?? '' }), tone: 'running' }
            : step?.state === 'run' ? { text: words.doing(step), tone: 'running' }
              : waits ? { text: waits, tone: 'subtle' } : null
    const model = [s.model === 'default' ? AGENTS[s.agent].name : '', words.modelText(s.agent, s.model, path)].filter(Boolean).join(' ')
    return {
      id: s.id,
      persona,
      name: words.personaName(persona),
      about: [words.roleShown(persona), model, words.strictnessText(persona)].filter(Boolean).join(' · '),
      live,
      dot: live?.tone === 'waiting' ? 'waiting' : live?.tone === 'running' ? 'running' : personaRipeness(s.state, run.status, chat?.status),
      chat: chat?.id ?? null,
    }
  })
  return [...list.filter(m => m.live?.tone === 'waiting'), ...list.filter(m => m.live?.tone !== 'waiting')]
}

/** How many of the workers have something to do, and why the others do not; '' while all do. */
export function workerLoad({ run, stats }: RunData, team: readonly Member[], t: Words['t']): string {
  if (run.status !== 'running') return ''
  const workers = team.filter(m => m.persona?.role === 'worker')
  const active = workers.filter(m => m.dot === 'running').length
  if (!workers.length || active === workers.length) return ''
  const why = (): string => {
    switch (stats.job.kind) {
      case 'plan': case 'assign': return t('runUI.waitLead')
      case 'review': return t('runUI.waitReview')
      case 'build': case 'fix': return t('runUI.waitBuild')
      case 'work': case 'hold': {
        const p = run.phases.find(x => x.status !== 'done')
        if (!p) return ''
        const reasons = [...new Set(placements(run, p, p.tasks ?? []).waits.values())].map(key => t(`runUI.${key}` as 'runUI.waitTasks'))
        if (p.tasks?.some(x => x.isolated && x.status === 'done' && x.integration !== 'integrated')) reasons.unshift(t('runUI.awaiting-integration'))
        return reasons.join(' · ') || t('runUI.waitTasks')
      }
      default: return ''
    }
  }
  return [t('runUI.workerLoad', { active, total: workers.length }), why()].filter(Boolean).join(' · ')
}

export interface OpenFinding {
  group: FindingGroup
  /** The review that raised it, to open it at. */
  step: string | null
}

const grouped = ({ run }: Pick<RunData, 'run'>) =>
  run.phases.flatMap(p => p.rounds.flatMap((r, i) => groupFindings(r).map(group => ({ group, phase: p.id, round: i + 1 }))))

/** What the reviews found and nobody has fixed, each once. */
export function openFindings(data: Pick<RunData, 'run' | 'steps'>): OpenFinding[] {
  const all = [...data.steps.all.values()]
  return grouped(data).filter(x => x.group.status !== 'fixed').map(x => ({
    group: x.group,
    step: all.find(s => s.phase === x.phase && s.round === x.round && (s.kind === 'review' || s.kind === 'again') && s.who === x.group.reports[0]?.persona)?.id ?? null,
  }))
}

/** What was made so far. */
export function made({ run, shots }: Pick<RunData, 'run' | 'shots'>) {
  return {
    files: new Set(run.phases.flatMap(p => p.changes?.files ?? [])).size,
    commits: run.settings.commit ? run.phases.filter(p => p.status === 'done' && !p.skipped).length : 0,
    pictures: shots.length,
    pulls: run.phases.flatMap(p => (p.delivery?.pull ? [p.delivery.pull.number] : [])),
  }
}

/** Time, tokens and cost. A value nobody reported is left out, but a missing cost is said. */
export function numbers(data: Pick<RunData, 'run' | 'stats'>, t: Words['t'], duration: (ms: number) => string): [string, string][] {
  const { stats: s } = data
  const all = grouped(data)
  const fixed = all.filter(x => x.group.status === 'fixed').length
  const rows: [string, string][] = [
    [t('teamUI.side.time'), s.activeMs >= 1000 ? duration(s.activeMs) : ''],
    [t('teamUI.side.agents'), s.busyMs >= 1000 ? duration(s.busyMs) : ''],
    [t('orchestrator.overview.turnsLabel'), String(s.turns)],
    [t('graphUI.metric.tokens'), t('teamUI.side.tokens', { in: formatTokens(s.tokensIn), out: formatTokens(s.tokensOut) })],
    [t('orchestrator.overview.cost'), formatCost(s.costUsd) ?? t('orchestrator.overview.notReported')],
    [t('orchestrator.overview.tasksLabel'), [t('orchestrator.overview.tasksValue', { done: s.tasks.done, total: s.tasks.total }),
      s.tasks.failed ? t('orchestrator.overview.failedCount', { n: s.tasks.failed }) : ''].filter(Boolean).join(' · ')],
    [t('orchestrator.overview.roundsLabel'), String(s.rounds)],
    [t('orchestrator.overview.findings'), all.length ? t('teamUI.side.fixed', { n: fixed, total: all.length }) : ''],
  ]
  return rows.filter(r => r[1])
}

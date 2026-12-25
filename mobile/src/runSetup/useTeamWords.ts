import { useEffect } from 'react'
import { AGENTS, EFFORT_LABELS, type AgentId } from '~/types/chat'
import type { Persona } from '~/types/orchestration'
import { STRICTNESS_LEVELS, strictnessOf } from '~/utils/orchestration'
import { runWords, type RunLookup } from '~/utils/runWords'
import { modelLabel, refreshAgentModels, useModelsAcross } from '@/agents/models'
import { useT, type Key } from '@/i18n'
import { workerName } from '@/run/memberName'

/** What names a team where no run is drawn (a draft, a member's page): the desktop's own words (`~/utils/runWords`), and what a member runs on. */
export function useTeamWords(path: string) {
  const t = useT()
  // Only what is known already: nothing here asks a CLI for its models.
  const models = useModelsAcross('claude', [path], false)
  const words = runWords({
    t: ((key, values, count) => t(key as Key, values, count)) as RunLookup,
    modelLabel: (agent, model) => models.of(agent).models.find(m => m.id === model)?.label ?? modelLabel(model),
    workerName: workerName(t),
  })
  const effortName = (level: string) => (level in EFFORT_LABELS ? t(`chat.effort.levels.${level}` as Key) : level)
  return {
    ...words,
    effortName,
    /** What a reviewer's strictness means, in a sentence. */
    strictnessWhat: (p: Pick<Persona, 'role' | 'strictness'>) => t(`orchestrator.strictness.levels.${STRICTNESS_LEVELS.find(l => l.level === strictnessOf(p))!.id}.what`),
    /** What a member runs on, in a line: "Opus 5.6 · High". The agent's own choice says whose it is: "Codex · Default". */
    runsOn: (p: { agent: AgentId; model: string; effort?: string | null }) =>
      [p.model === 'default' ? AGENTS[p.agent].name : '', words.modelText(p.agent, p.model, path), p.effort ? effortName(p.effort) : ''].filter(Boolean).join(' · '),
  }
}

/** The models' names, asked of the environment only for the agents of the team shown. */
export function useModelNames(team: readonly Pick<Persona, 'agent'>[], path: string) {
  const agents = [...new Set(team.map(p => p.agent))].join(' ')
  useEffect(() => {
    for (const agent of agents.split(' ')) if (agent) void refreshAgentModels(agent as AgentId, path)
  }, [agents, path])
}

import { useState } from 'react'
import { useRouter } from 'expo-router'
import { Plus } from 'lucide-react-native'
import { AGENTS, type AgentId } from '~/types/chat'
import type { Orchestration, Persona } from '~/types/orchestration'
import { leadOf, MAX_REVIEW_ROUNDS, MAX_TEAM, reviewersOf, teamProblems, workersOf } from '~/utils/orchestration'
import { patchRun, withWorker } from '~/utils/runDraft'
import { MAX_WORKERS, setWorkerGroups } from '~/utils/runWorkflow'
import { useT, type Key } from '@/i18n'
import { OptionSheet } from '@/screens/OptionSheet'
import { useTheme } from '@/theme'
import { AgentIcon, icon, ListRow, ListSection } from '@/ui'
import { AddReviewer } from './AddReviewer'
import { newGroupId } from './PersonaForm'
import { useModelNames, useTeamWords } from './useTeamWords'

/** Where a member's page is: a worker is its place among them, as its id changes when the workers are grouped again. */
export const memberPage = (run: Orchestration, persona: Persona) => ({
  pathname: '/team-member' as const,
  params: persona.role === 'worker'
    ? { path: run.projectPath, worker: String(workersOf(run).findIndex(p => p.id === persona.id)) }
    : { path: run.projectPath, id: persona.id },
})

/** One member: who it is over what it runs on, and for a reviewer how strict it is. */
function MemberRow({ run, persona, title, problem }: { run: Orchestration; persona: Persona; title: string; problem?: string }) {
  const t = useTheme()
  const router = useRouter()
  const words = useTeamWords(run.projectPath)
  const on = [words.runsOn(persona), words.strictnessText(persona)].filter(Boolean).join(' · ')
  return (
    <ListRow
      title={title}
      titleLines={2}
      subtitle={problem ?? on}
      subtitleTone={problem ? 'error' : 'subtle'}
      subtitleLines={2}
      leading={<AgentIcon agent={persona.agent} size={icon.size} color={t.colors.fgSubtle} />}
      accessibilityLabel={[title, AGENTS[persona.agent].name, on, problem].filter(Boolean).join(', ')}
      onPress={() => router.push(memberPage(run, persona))}
    />
  )
}

/** "Each phase runs like this" (the desktop's `OrchestratorTeam`): the workers, the lead, the reviewers and the fixes, in the order they work. */
export function TeamRows({ run, onChange, edit, installed }: {
  run: Orchestration
  onChange: (change: (copy: Orchestration) => unknown) => void
  /** Opens a member that was just added. */
  edit: (id: string) => void
  installed: readonly AgentId[] | null
}) {
  const t = useTheme()
  const tr = useT()
  const { personaName } = useTeamWords(run.projectPath)
  useModelNames(run.personas, run.projectPath)
  const [adding, setAdding] = useState(false)
  const [rounds, setRounds] = useState(false)
  const lead = leadOf(run)
  const workers = workersOf(run)
  const reviewers = reviewersOf(run)
  const problems = teamProblems(run)
  const problemOf = (p: Persona) => {
    if (installed && !installed.includes(p.agent)) return tr('orchestrator.problems.environment-cli')
    const found = problems.find(x => x.persona === p.id)
    return found && tr(`orchestrator.problems.${found.code}` as Key)
  }
  const plus = <Plus size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
  const n = run.settings.reviewRounds
  return (
    <>
      <ListSection title={tr('teamUI.set.each')}>
        {workers.map((p, i) => <MemberRow key={`worker-${i}`} run={run} persona={p} title={tr('teamUI.set.worker', { n: i + 1 })} problem={problemOf(p)} />)}
        {workers.length < MAX_WORKERS
          ? (
              <ListRow
                title={tr('teamUI.set.addWorker')}
                titleTone="muted"
                leading={plus}
                accessory="none"
                onPress={() => onChange(copy => setWorkerGroups(copy, withWorker(copy, newGroupId)))}
              />
            )
          : null}
        {lead ? <MemberRow run={run} persona={lead} title={tr(workers.length ? 'teamUI.set.leadJoins' : 'teamUI.set.leadBuilds')} problem={problemOf(lead)} /> : null}
        {reviewers.map(p => <MemberRow key={p.id} run={run} persona={p} title={personaName(p)} problem={problemOf(p)} />)}
        {reviewers.length + 1 < MAX_TEAM
          ? <ListRow title={tr('teamUI.set.addReviewer')} titleTone="muted" leading={plus} accessory="none" onPress={() => setAdding(true)} />
          : null}
        {reviewers.length
          ? (
              <ListRow
                title={tr('teamUI.set.leadFixes')}
                titleLines={2}
                subtitle={n ? tr('teamUI.set.upTo', undefined, n) : tr('teamUI.set.noRounds')}
                onPress={() => setRounds(true)}
              />
            )
          : <ListRow title={tr(run.settings.commit ? 'teamUI.set.leadCommits' : 'teamUI.set.leadChecks')} titleLines={2} subtitle={tr('teamUI.set.every')} />}
      </ListSection>
      <AddReviewer
        run={run}
        visible={adding}
        onClose={() => setAdding(false)}
        onChange={onChange}
        edit={edit}
      />
      <OptionSheet
        title={tr('setupUI.rounds')}
        visible={rounds}
        value={String(n)}
        options={Array.from({ length: MAX_REVIEW_ROUNDS + 1 }, (_, i) => ({ value: String(i), label: i ? tr('teamUI.set.rounds', undefined, i) : tr('teamUI.set.noRounds') }))}
        footer={tr('teamUI.set.roundsHint')}
        onChange={value => onChange(copy => patchRun(copy, { settings: { reviewRounds: Number(value) } }))}
        onClose={() => setRounds(false)}
      />
    </>
  )
}

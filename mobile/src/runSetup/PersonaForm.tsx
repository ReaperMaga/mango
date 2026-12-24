import { View } from 'react-native'
import type { AgentId } from '~/types/chat'
import type { Orchestration, Persona } from '~/types/orchestration'
import { clampStrictness, STRICTNESS_LEVELS, strictnessOf, teamProblems, workersOf } from '~/utils/orchestration'
import { changeRunPersona, withWorkerOn, type PersonaPatch } from '~/utils/runDraft'
import { recordId, setWorkerGroups } from '~/utils/runWorkflow'
import { useT } from '@/i18n'
import { space } from '@/theme'
import { Select, Text, TextField } from '@/ui'
import { RunPicker } from './RunPicker'
import { useTeamWords } from './useTeamWords'

export const newGroupId = () => recordId('group')

/**
 * One member of a run's team (the desktop's `OrchestratorPersonaEditor`): its name, what it runs on, and for a reviewer
 * how strict it is and what it looks for. A worker is a slot: only what it runs on is its own. Knows no store: `onChange`
 * gets the change to make to the run's record, by the desktop's rules, so it serves a draft and a paused run alike.
 */
export function PersonaForm({ run, persona, path, onChange, installed }: {
  run: Orchestration
  persona: Persona
  path: string
  onChange: (change: (copy: Orchestration) => unknown) => void
  installed?: readonly AgentId[] | null
}) {
  const tr = useT()
  const { personaName, personaFocus, strictnessText, strictnessWhat } = useTeamWords(path)

  // Runs of the first format have workers of their own, not slots.
  if (persona.role === 'worker' && run.format) {
    const group = run.workerGroups?.find(g => g.id === persona.groupId)
    const shared = run.status !== 'draft' && group && group.count > 1
    return (
      <View style={{ gap: space[4] }}>
        <RunPicker
          path={path}
          value={persona}
          installed={installed}
          onChange={on => onChange(copy => setWorkerGroups(copy, copy.status === 'draft'
            ? withWorkerOn(copy, workersOf(copy).findIndex(p => p.id === persona.id), on, newGroupId)
            : copy.workerGroups!.map(g => (g.id === persona.groupId ? { ...g, ...on } : g))))}
        />
        {shared ? <Text variant="caption" tone="subtle">{tr('m.setup.shareModel', { n: group.count })}</Text> : null}
      </View>
    )
  }

  const set = (patch: PersonaPatch) => onChange(copy => changeRunPersona(copy, persona.id, patch))
  // Editing a ready-made member's name or focus keeps the other as it was shown (the translation), not the English.
  const setText = (patch: PersonaPatch) => set(persona.template ? { name: personaName(persona), focus: personaFocus(persona), ...patch } : patch)
  const wrong = teamProblems(run).find(p => p.persona === persona.id && (p.code === 'unnamed' || p.code === 'duplicate-name'))
  const reviewer = persona.role === 'reviewer'
  return (
    <View style={{ gap: space[4] }}>
      <TextField
        label={tr('orchestrator.setup.name')}
        value={persona.name || persona.template ? personaName(persona) : ''}
        onChangeText={name => setText({ name })}
        maxLength={40}
        autoCorrect={false}
        error={wrong ? tr(`orchestrator.problems.${wrong.code as 'unnamed' | 'duplicate-name'}`) : undefined}
      />
      <RunPicker path={path} value={persona} installed={installed} onChange={set} />
      {reviewer
        ? (
            <Select
              label={tr('orchestrator.strictness.label')}
              hint={strictnessWhat(persona)}
              value={String(strictnessOf(persona))}
              options={STRICTNESS_LEVELS.map(({ level }) => {
                const at = { role: 'reviewer' as const, strictness: level }
                return { value: String(level), label: strictnessText(at), hint: strictnessWhat(at) }
              })}
              onChange={level => set({ strictness: clampStrictness(level) })}
            />
          )
        : null}
      <TextField
        label={tr(reviewer ? 'teamUI.set.looksFor' : 'orchestrator.setup.focus')}
        note={tr('setupUI.optional')}
        value={personaFocus(persona)}
        onChangeText={focus => setText({ focus })}
        maxLength={160}
      />
      <TextField
        label={tr('teamUI.set.instructions')}
        note={tr('setupUI.optional')}
        value={persona.brief}
        onChangeText={brief => set({ brief })}
        maxLength={4000}
        multiline
      />
    </View>
  )
}

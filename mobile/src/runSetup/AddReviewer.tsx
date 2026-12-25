import { useState } from 'react'
import { View } from 'react-native'
import type { Orchestration } from '~/types/orchestration'
import { domainExpert, PERSONA_TEMPLATES, type PersonaTemplate } from '~/utils/orchestration'
import { addRunPersona, changeRunPersona, workerDefaults } from '~/utils/runDraft'
import { useT } from '@/i18n'
import { space } from '@/theme'
import { Button, ListRow, ListSection, Sheet, TextField } from '@/ui'
import { useTeamWords } from './useTeamWords'

const NAME = 40

/** The ways to a reviewer: a ready-made one, an expert for a field, or an empty one, which opens to be written. */
export function AddReviewer({ run, visible, onClose, onChange, edit }: {
  run: Orchestration
  visible: boolean
  onClose: () => void
  onChange: (change: (copy: Orchestration) => unknown) => void
  edit: (id: string) => void
}) {
  const tr = useT()
  const { personaName, personaFocus } = useTeamWords(run.projectPath)
  const [expert, setExpert] = useState(false)
  const [field, setField] = useState('')
  const close = () => { setExpert(false); setField(''); onClose() }
  const add = (template?: string | PersonaTemplate, words?: { name: string; focus: string }) => {
    let id: string | undefined
    onChange((copy) => {
      const added = addRunPersona(copy, 'reviewer', template, () => workerDefaults(copy))
      if (!added) return false
      if (words) changeRunPersona(copy, added.id, words)
      id = added.id
      return true
    })
    close()
    if (!template && id) edit(id)
  }
  const named = field.trim()
  const addExpert = () => add(domainExpert(named), {
    name: tr('orchestrator.setup.expertName', { field: named }).slice(0, NAME),
    focus: tr('orchestrator.setup.expertFocus', { field: named }),
  })
  // Two of one kind would have one name, which stops the start.
  const used = new Set(run.personas.map(p => p.template))
  return (
    <Sheet visible={visible} onClose={close} title={expert ? tr('orchestrator.setup.expert').replace('…', '') : tr('teamUI.set.addReviewer')}>
      {expert
        ? (
            <View style={{ gap: space[4] }}>
              <TextField
                label={tr('orchestrator.setup.expertField')}
                placeholder={tr('orchestrator.setup.expertPlaceholder')}
                value={field}
                onChangeText={setField}
                maxLength={60}
                autoFocus
                returnKeyType="done"
                onSubmitEditing={() => { if (named) addExpert() }}
              />
              <Button variant="primary" block label={tr('orchestrator.setup.expertAdd')} disabled={!named} onPress={addExpert} />
            </View>
          )
        : (
            <>
              <ListSection>
                {PERSONA_TEMPLATES.filter(p => p.role === 'reviewer' && !used.has(p.id)).map((p) => {
                  const template = { template: p.id, name: p.name, focus: p.focus }
                  return <ListRow key={p.id} title={personaName(template)} subtitle={personaFocus(template)} subtitleLines={2} accessory="none" onPress={() => add(p.id)} />
                })}
              </ListSection>
              <ListSection>
                <ListRow title={tr('orchestrator.setup.expert')} onPress={() => setExpert(true)} />
                <ListRow title={tr('orchestrator.setup.blank.reviewer')} onPress={() => add()} />
              </ListSection>
            </>
          )}
    </Sheet>
  )
}

import { useStrings } from '@/state/strings'
import { useLocalSearchParams } from 'expo-router'
import { useState } from 'react'
import { usePrefs } from '@/state/prefs'
import { uid } from '@/state/threadModel'
import { ListSection, ListRow, Button, TextField, Segmented } from '@/ui'
import { ruleProblem, ruleText, MAX_RULES, type RuleAction } from '~/utils/approvalRules'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { ConfirmSection } from '@/screens/SettingsChats'

export default function ConfirmationsSettings() {
  const { path } = useLocalSearchParams<{ path?: string }>()
  const tr = useStrings()
  const prefs = usePrefs()
  const rules = path ? prefs.projectRules[path] ?? [] : prefs.rules
  const save = (next: typeof rules) => path ? prefs.set('projectRules', { ...prefs.projectRules, [path]: next }) : prefs.set('rules', next)
  const [action, choose] = useState<RuleAction>('deny')
  const [pattern, change] = useState('')
  const [armed, arm] = useState(false)
  const draft = { kind: 'command' as const, pattern: pattern.trim(), action }
  return (
    <SettingsPage id="confirmations">
      {!path ? <ConfirmSection /> : <ListRow title={tr('Project')} subtitle={path} subtitleLines={3} />}
      <ListSection title={tr('Command rules')} footer={tr(path ? 'Only this project. A prefix matches additional arguments. Deny takes precedence.' : 'All projects on this phone. A prefix matches additional arguments. Deny takes precedence.')}>
        {rules.map(r => <ListRow key={r.id} title={tr(r.action === 'allow' ? 'Allow' : 'Deny') + ' · ' + ruleText(r)} detail={tr('Remove')}
          onPress={() => save(rules.filter(rule => rule.id !== r.id))} />)}
      </ListSection>
      <Segmented label={tr('Decision')} value={action} onChange={a => { choose(a); arm(false) }}
        options={[{ value: 'deny', label: tr('Deny') }, { value: 'allow', label: tr('Allow') }]} />
      <TextField label={tr('Command prefix')} placeholder="git status" mono autoCapitalize="none" autoCorrect={false}
        value={pattern} onChangeText={v => { change(v); arm(false) }} />
      <Button disabled={!draft.pattern || !!ruleProblem(draft) || rules.length >= MAX_RULES}
        label={tr(armed ? path ? 'Confirm for this project' : 'Confirm for all projects' : 'Add rule')} onPress={() => {
          if (!armed) return arm(true)
          save([...rules, { ...draft, id: uid('rule') }])
          change('')
          arm(false)
        }} />
    </SettingsPage>
  )
}

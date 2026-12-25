import { useState } from 'react'
import { View } from 'react-native'
import { Plus, Trash2 } from 'lucide-react-native'
import { MAX_RULES, ruleProblem, ruleText, type ApprovalRule, type RuleAction } from '~/utils/approvalRules'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, Field, icon, IconButton, ListRow, ListSection, Segmented, Sheet, TextField } from '@/ui'
import { usePrefs } from '@/state/prefs'
import { uid } from '@/state/threadModel'
import { useUndo } from '@/state/undo'

const rulesOf = (project: string | null) => {
  const { rules, projectRules } = usePrefs.getState()
  return project === null ? rules : projectRules[project] ?? []
}
function save(project: string | null, next: ApprovalRule[]) {
  const { projectRules, set } = usePrefs.getState()
  if (project === null) set('rules', next)
  else set('projectRules', { ...projectRules, [project]: next })
}

/**
 * Approval rules of one scope (the desktop's `ApprovalRules`): every project's (`project` null, Settings > Chats) or
 * one project's own. The phone writes rules for commands; a removed one can be taken back.
 */
export function CommandRules({ project }: { project: string | null }) {
  const t = useTheme()
  const tr = useT()
  const rules = usePrefs(st => (project === null ? st.rules : st.projectRules[project])) ?? []
  const [adding, setAdding] = useState(false)
  const full = rules.length >= MAX_RULES

  const remove = (rule: ApprovalRule) => {
    const at = rules.indexOf(rule)
    save(project, rules.filter(r => r.id !== rule.id))
    useUndo.getState().offer(tr('m.settings.ruleRemoved'), () => {
      const now = rulesOf(project)
      if (!now.some(r => r.id === rule.id) && now.length < MAX_RULES) save(project, [...now.slice(0, at), rule, ...now.slice(at)])
    })
  }

  return (
    <>
      <ListSection title={project === null ? tr('rules.title') : undefined} footer={tr(full ? 'rules.limit' : project === null ? 'm.settings.rulesEverywhere' : 'm.settings.rulesHere')}>
        {rules.length
          ? rules.map((r) => {
              const text = r.kind === 'search' ? tr('rules.anySearch') : ruleText(r)
              return (
                <ListRow
                  key={r.id}
                  title={text}
                  titleLines={6}
                  mono={r.kind !== 'search'}
                  subtitle={`${tr(`rules.action.${r.action}`)} · ${tr(`rules.kind.${r.kind}`)}`}
                  trailing={<IconButton icon={Trash2} label={`${tr('rules.remove')}: ${text}`} edge="end" onPress={() => remove(r)} />}
                />
              )
            })
          : <ListRow title={tr('rules.none')} titleTone="muted" />}
        {full
          ? null
          : <ListRow title={tr('rules.addMore')} leading={<Plus size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />} accessory="none" onPress={() => setAdding(true)} />}
      </ListSection>
      <Sheet visible={adding} onClose={() => setAdding(false)} title={tr('rules.add')}>
        <RuleForm
          project={project}
          onSave={(rule) => {
            const now = rulesOf(project)
            if (now.length < MAX_RULES) save(project, [...now, { ...rule, id: uid('rule') }])
            setAdding(false)
          }}
        />
      </Sheet>
    </>
  )
}

/** A new rule. It lives as long as its sheet is up, so each one starts empty. */
function RuleForm({ project, onSave }: { project: string | null; onSave: (rule: Omit<ApprovalRule, 'id'>) => void }) {
  const tr = useT()
  const s = useStyles()
  const [action, setAction] = useState<RuleAction>('allow')
  const [pattern, setPattern] = useState('')
  const [tried, setTried] = useState(false)
  const rule = { kind: 'command' as const, pattern: pattern.trim(), action }
  const problem = ruleProblem(rule)
  const submit = () => {
    if (problem) setTried(true)
    else onSave(rule)
  }
  return (
    <View style={s.form}>
      <Field label={tr('rules.actionLabel')} hint={tr(project === null ? 'm.settings.rulesEverywhere' : 'm.settings.rulesHere')}>
        <Segmented<RuleAction>
          label={tr('rules.actionLabel')}
          value={action}
          onChange={setAction}
          options={[{ value: 'allow', label: tr('rules.action.allow') }, { value: 'deny', label: tr('rules.action.deny') }]}
        />
      </Field>
      <TextField
        label={tr('rules.prefix')}
        placeholder="git status"
        mono
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="done"
        value={pattern}
        onChangeText={(v) => { setPattern(v); setTried(false) }}
        onSubmitEditing={submit}
        error={tried && problem ? tr(`rules.problem.${problem}`) : null}
        hint={tr('rules.hint.command')}
      />
      <Button label={tr('rules.add')} variant="primary" block disabled={!rule.pattern} onPress={submit} />
    </View>
  )
}

const useStyles = makeStyles(() => ({ form: { gap: space[4] } }))

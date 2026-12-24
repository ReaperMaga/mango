import { View } from 'react-native'
import type { Decision } from '~/types/orchestration'
import { redactCredentials } from '~/utils/runRedaction'
import { formatLocale, useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, edge, ListSection, Text } from '@/ui'
import { questionText } from '../problem'
import { Attached, Count } from './parts'

/** Questions still open. The run's composer answers them. */
export function Asked({ decisions, onAnswer }: { decisions: readonly Decision[]; onAnswer?: () => void }) {
  const t = useT()
  const s = useStyles()
  if (!decisions.length) return null
  return (
    <ListSection title={t('teamUI.side.question')} tint>
      {decisions.map(d => (
        <View key={d.id} style={s.one}>
          <Text variant="chat" selectable>{d.kind === 'plan' ? t('teamUI.planReady') : questionText(d.question, t)}</Text>
          {d.kind === 'plan' ? null : d.options?.map(o => <Text key={o} variant="bodySm" tone="muted" selectable>{redactCredentials(o)}</Text>)}
          {onAnswer
            ? <Button size="sm" variant="primary" label={t(d.kind === 'plan' ? 'runUI.reviewPlan' : 'm.runStep.answer')} style={s.answer} onPress={onAnswer} />
            : <Text variant="caption" tone="waiting">{t('runUI.waitDecision')}</Text>}
        </View>
      ))}
    </ListSection>
  )
}

/** Decisions already taken (the desktop's `OrchestratorDone.vue`): what was asked, the answer, and by whom. */
export function Decided({ decisions, path }: { decisions: readonly Decision[]; path: string }) {
  const t = useT()
  const s = useStyles()
  if (!decisions.length) return null
  return (
    <ListSection title={t('teamUI.side.decided')} aside={<Count>{decisions.length}</Count>}>
      {decisions.map(d => (
        <View key={d.id} style={s.one}>
          <Text variant="bodySm" tone="muted" selectable>{questionText(d.question, t)}</Text>
          <Text variant="bodySm" selectable>{redactCredentials(d.answer || '') || t('runUI.sign')}</Text>
          <Attached files={d.attachments} path={path} />
          <Text variant="caption" tone="subtle">
            {[t(d.auto ? 'runUI.decidedByMango' : 'teamUI.side.byYou'), new Date(d.answeredAt ?? d.at).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' })].join(' · ')}
          </Text>
        </View>
      ))}
    </ListSection>
  )
}

const useStyles = makeStyles(() => ({
  one: { gap: space[1], paddingHorizontal: edge.start, paddingBottom: space[3] },
  answer: { marginTop: space[2] },
}))

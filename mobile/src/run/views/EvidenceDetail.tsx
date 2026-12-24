import { View } from 'react-native'
import type { Evidence, Phase } from '~/types/orchestration'
import { findingsOf } from '~/utils/orchestration'
import { withFindingTitles } from '~/utils/orchestratorView'
import { evidenceView, type EvidenceKind } from '~/utils/runEvidenceView'
import { redactCredentials } from '~/utils/runRedaction'
import { closeId, phaseStepId } from '~/utils/runSteps'
import { formatDuration } from '@/chat/time'
import { makeStyles, space } from '@/theme'
import { Button, edge, Text, type TextTone } from '@/ui'
import type { RunData } from '../data'
import { Attached } from '../step/parts'
import type { PhoneRunWords } from '../words'
import { momentOf } from './time'

const TONE: Partial<Record<EvidenceKind, TextTone>> = { failed: 'error', stale: 'waiting', interrupted: 'waiting', unavailable: 'waiting' }

/** A longer command is cut off in its row, so all of it stands here. */
const LONG = 100

/**
 * One saved piece of evidence (the desktop's `OrchestratorEvidence.vue`): what ran, how it ended, who says so and whether
 * it still counts. Only the redacted view of it is shown. `named`: the row above already is its command or its file.
 */
export function EvidenceDetail({ data, phase, evidence, words, named = false, onStep }: {
  data: RunData
  phase: Phase
  evidence: Evidence
  words: PhoneRunWords
  named?: boolean
  onStep: (id: string) => void
}) {
  const { t } = words
  const s = useStyles()
  const { run, steps, path } = data
  const v = evidenceView(run, phase, evidence)
  const from = v.source && run.phases.find(p => p.id === v.source!.phase)
  const meta = [
    v.exit !== null ? t('runUI.exit', { n: v.exit }) : '',
    v.durationMs !== null ? formatDuration(v.durationMs) : '',
    t(`runUI.${v.by}`), t('runUI.revision', { n: v.revision }), momentOf(v.at),
  ].filter(Boolean).join(' · ')
  return (
    <View style={s.proof}>
      {v.command && (!named || v.command.length > LONG) ? <View style={s.command}><Text variant="code" selectable>{v.command}</Text></View> : null}
      {v.summary ? <Text variant="bodySm" tone="muted" selectable>{redactCredentials(withFindingTitles(v.summary, findingsOf(phase)))}</Text> : null}
      {evidence.file && !named ? <Attached files={[evidence.file]} path={path} /> : null}
      <Text variant="caption" tone="subtle" tabular>
        <Text variant="caption" tone={TONE[v.kind] ?? 'subtle'}>{t(`runUI.ev_${v.kind}`)}</Text>
        {` · ${meta}`}
      </Text>
      {from
        ? (
            <Button
              size="sm"
              variant="ghost"
              edge="start"
              label={t('runUI.reusedFrom', { phase: words.phaseName(from) })}
              onPress={() => onStep(steps.all.has(closeId(from.id)) ? closeId(from.id) : phaseStepId(from.id))}
            />
          )
        : evidence.observation?.reusedFrom ? <Text variant="caption" tone="subtle">{t('runUI.reusedGone')}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  proof: { gap: space[1] },
  command: { paddingHorizontal: edge.fill, paddingVertical: space[1], borderRadius: t.radius.sm, borderCurve: 'continuous', backgroundColor: t.colors.bgInset },
}))

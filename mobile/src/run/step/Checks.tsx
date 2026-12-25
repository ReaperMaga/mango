import { useState } from 'react'
import { View } from 'react-native'
import type { Criterion, Evidence, Phase } from '~/types/orchestration'
import { redactCredentials } from '~/utils/runRedaction'
import type { Key } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, ListRow, ListSection, RipenessDot, Text } from '@/ui'
import { MARK } from '../CheckRows'
import type { RunData } from '../data'
import { EvidenceDetail } from '../views/EvidenceDetail'
import { UnfoldRow } from '../views/UnfoldRow'
import type { PhoneRunWords } from '../words'
import { canConfirm, provenChecks } from './facts'
import { Count } from './parts'

export interface Confirming {
  /** The check being confirmed under the page. */
  id: string
  start: (c: Criterion) => void
  /** Confirmed here, and the environment has not said so yet. */
  sent: (c: Criterion) => boolean
}

/** What a phase has to prove, each with how it was proven or not (the desktop's `OrchestratorChecks.vue`), and behind it the evidence. */
export function Checks({ data, phase, only, words, confirming, onStep }: {
  data: RunData
  phase: Phase
  /** A task's own. */
  only?: readonly string[]
  words: PhoneRunWords
  confirming: Confirming
  onStep: (id: string) => void
}) {
  const { t } = words
  const s = useStyles()
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const { rows, named, others, proven } = provenChecks(data.run, phase, only)
  if (!rows.length && !named.length && !others.length) return null
  const toggle = (id: string) => setOpen(o => ({ ...o, [id]: !o[id] }))
  const proof = (e: Evidence) => <EvidenceDetail key={e.id} data={data} phase={phase} evidence={e} words={words} onStep={onStep} />
  return (
    <ListSection title={t('teamUI.made.checks')} aside={rows.length ? <Count>{t('teamUI.proven', { n: proven, total: rows.length })}</Count> : undefined}>
      {rows.map(({ criterion: c, evidence, state, says }) => (
        <UnfoldRow
          key={c.id}
          title={redactCredentials(c.description)}
          titleLines={0}
          subtitle={t(says as Key)}
          subtitleLines={0}
          subtitleTone={state === 'failed' ? 'error' : state === 'unverified' ? 'waiting' : 'subtle'}
          status={MARK[state] ?? 'waiting'}
          open={!!open[c.id]}
          onToggle={() => toggle(c.id)}
        >
          <Text variant="caption" tone="subtle">
            {[t(`runUI.${c.method === 'review' ? 'reviewMethod' : c.method}`), c.required ? t('runUI.required') : ''].filter(Boolean).join(' · ')}
          </Text>
          {evidence.length ? evidence.map(proof) : <Text variant="caption" tone="subtle">{t('runUI.noEvidence')}</Text>}
          {confirming.sent(c)
            ? <Text variant="caption" tone="muted" accessibilityLiveRegion="polite">{t('runUI.awaitSync')}</Text>
            : canConfirm(data, phase, c)
              ? <Button size="sm" label={t('runUI.check')} disabled={!!confirming.id} onPress={() => confirming.start(c)} />
              : null}
        </UnfoldRow>
      ))}
      {named.map((x, i) => (
        <ListRow key={i} title={redactCredentials(x)} titleLines={0} subtitle={t('runUI.unavailable')} leading={<RipenessDot status="idle" />} />
      ))}
      {others.length
        ? <UnfoldRow title={t('runUI.otherEvidence')} value={String(others.length)} open={!!open.others} onToggle={() => toggle('others')}><View style={s.others}>{others.map(proof)}</View></UnfoldRow>
        : null}
    </ListSection>
  )
}

const useStyles = makeStyles(() => ({
  others: { gap: space[4] },
}))

import { useState } from 'react'
import type { Phase } from '~/types/orchestration'
import { baseName } from '~/utils/paths'
import { graphTitle } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'
import { byState, type RaisedFinding } from '~/utils/runStepDetail'
import { Button, ListSection, Text } from '@/ui'
import type { PhoneRunWords } from '../words'
import { UnfoldRow } from '../views/UnfoldRow'
import { Count } from './parts'

const FOUND = { open: 'error', deferred: 'waiting', fixed: 'done' } as const

/** Findings as rows (the desktop's `OrchestratorFindings.vue`): behind each what the reviewer wrote, the place, how it was looked at again and who fixes it. */
export function Findings({ findings, phase, words, unfold = false, onTask }: {
  findings: readonly RaisedFinding[]
  phase: Phase
  words: PhoneRunWords
  /** The page is about them: what is still open is unfolded. */
  unfold?: boolean
  onTask: (task: string) => (() => void) | undefined
}) {
  const { t } = words
  const [turned, setTurned] = useState<Record<string, boolean>>({})
  if (!findings.length) return null
  const several = new Set(findings.map(f => f.persona)).size > 1
  return (
    <ListSection title={t('orchestrator.overview.findings')} aside={<Count>{findings.length}</Count>}>
      {byState(findings).map(({ persona, finding: f }) => {
        const open = turned[f.id] ?? (unfold && f.status === 'open')
        return (
          <UnfoldRow
            key={f.id}
            title={graphTitle(f.title)}
            titleLines={0}
            subtitleLines={0}
            subtitle={[
              t(`orchestrator.overview.severity.${f.severity}`), t(`orchestrator.overview.findingState.${f.status}`).toLocaleLowerCase(),
              several ? words.who(persona) : '', f.where && !open ? redactCredentials(baseName(f.where)) : '',
            ].filter(Boolean).join(' · ')}
            status={FOUND[f.status]}
            open={open}
            onToggle={() => setTurned({ ...turned, [f.id]: !open })}
          >
            {f.detail ? <Text variant="bodySm" selectable>{redactCredentials(f.detail)}</Text> : null}
            {f.where ? <Text variant="code" tone="muted" selectable>{redactCredentials(f.where)}</Text> : null}
            {f.recheck ? <Text variant="bodySm" tone="muted" selectable>{`${t('orchestrator.overview.round', { n: f.recheck.round })}: ${redactCredentials(f.recheck.note)}`}</Text> : null}
            {phase.tasks?.filter(x => x.fix?.findings.includes(f.id)).map(x => (
              <Button key={x.id} size="sm" variant="ghost" edge="start" label={graphTitle(x.title)} disabled={!onTask(x.id)} onPress={onTask(x.id)} />
            ))}
          </UnfoldRow>
        )
      })}
    </ListSection>
  )
}

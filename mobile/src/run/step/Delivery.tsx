import { Linking } from 'react-native'
import type { Orchestration, Phase, PhaseDelivery } from '~/types/orchestration'
import { ciWaitView } from '~/utils/orchestratorView'
import { graphNote } from '~/utils/runGraph'
import { formatDuration, useNow } from '@/chat/time'
import { teamLink } from '@/remote/teamWorkflow'
import { ListRow, ListSection, RipenessDot, type DotStatus } from '@/ui'
import type { PhoneRunWords } from '../words'
import { Note } from './parts'

/** An exception somebody accepted, in their words. */
export function Exception({ phase, words: { t } }: { phase: Phase; words: PhoneRunWords }) {
  const text = graphNote(phase.closure?.exception)
  return text ? <ListSection title={t('runUI.exception')} tint><Note>{text}</Note></ListSection> : null
}

/** Where a phase's work went: its commit and branch, GitHub's checks, its issue and its pull request. */
export function Delivery({ run, phase, words: { t } }: { run: Orchestration; phase: Phase; words: PhoneRunWords }) {
  const d = phase.delivery
  if (!d && !phase.issue) return null
  const open = (url: string | null) => (url ? () => { Linking.openURL(url).catch(() => {}) } : undefined)
  const head = d?.head && d.head !== d.start ? d.head.slice(0, 10) : ''
  return (
    <ListSection title={t('m.runStep.delivery')}>
      {head ? <ListRow title={t('graphUI.kind.commit')} subtitle={head} subtitleMono /> : null}
      {d ? <ListRow title={t('teamUI.side.branch')} subtitle={`${d.branch} → ${d.base}`} subtitleMono subtitleLines={0} /> : null}
      {d?.ci ? <CiWait delivery={d} t={t} /> : null}
      {phase.issue ? <ListRow title={t('orchestrator.overview.issue', { n: phase.issue.number })} onPress={open(teamLink(run, 'issues', phase.issue.number))} /> : null}
      <PullRow run={run} phase={phase} t={t} />
    </ListSection>
  )
}

/** A phase's pull request, which opens on GitHub; nothing while it has none. `where`: whose it is, in a list of several. */
export function PullRow({ run, phase, t, where }: { run: Orchestration; phase: Phase; t: PhoneRunWords['t']; where?: string }) {
  const d = phase.delivery
  if (!d?.pull) return null
  const url = teamLink(run, 'pull', d.pull.number)
  return (
    <ListRow
      title={t('teamUI.openPull', { n: d.pull.number })}
      titleLines={2}
      subtitle={where}
      subtitleLines={2}
      detail={d.merged ? t('m.runStep.merged') : undefined}
      onPress={url ? () => { Linking.openURL(url).catch(() => {}) } : undefined}
    />
  )
}

const TONE = { running: 'running', error: 'error', waiting: 'waiting' } as const
/** The bounded wait for GitHub's checks (the desktop's `OrchestratorCiWait.vue`). */
function CiWait({ delivery, t }: { delivery: PhaseDelivery; t: PhoneRunWords['t'] }) {
  const v = ciWaitView(delivery, useNow(10_000))
  if (!v) return null
  const dot: DotStatus = !v.current ? 'idle' : v.state === 'passed' ? 'done' : v.state === 'pending' ? 'running' : v.state === 'failed' || v.state === 'timeout' ? 'error' : 'waiting'
  return (
    <ListRow
      title={t(`runUI.ci_${v.state}`)}
      titleLines={2}
      leading={<RipenessDot status={dot} />}
      subtitle={[
        t('runUI.ciElapsed', { time: formatDuration(v.elapsedMs), limit: formatDuration(v.limitMs) }), v.head, v.current ? '' : t('runUI.ciOlder'),
        v.state === 'pending' && v.pending !== null && v.total !== null ? t('runUI.ciPendingCount', { pending: v.pending, total: v.total }) : '',
        v.failed.length ? `${t('runUI.ciFailedChecks')}: ${v.failed.join(', ')}` : '',
      ].filter(Boolean).join(' · ')}
      subtitleTone={dot in TONE ? TONE[dot as keyof typeof TONE] : 'subtle'}
      subtitleLines={0}
    />
  )
}

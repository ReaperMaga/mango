import { canRecheck, leadOf } from '~/utils/orchestration'
import { recoveryAdvice, runOutcomeView, type OutcomeItem } from '~/utils/orchestratorView'
import { graphNote } from '~/utils/runGraph'
import { phaseStepId } from '~/utils/runSteps'
import { ListRow, ListSection } from '@/ui'
import type { RunData } from '../data'
import { problemText } from '../problem'
import type { PhoneRunWords } from '../words'
import { Count, Note } from './parts'

/** Why a resting run is not simply done (the desktop's `OrchestratorOutcome.vue`): the reasons, what is left, accepted or not proven, and what helps. */
export function Outcome({ data, words, onStep }: { data: RunData; words: PhoneRunWords; onStep: (id: string) => void }) {
  const { run, mine } = data
  const { t } = words
  const job = data.stats.job
  const view = runOutcomeView(run, job)
  if (!view) return null
  const advice = () => {
    if (!mine) return ''
    switch (recoveryAdvice(run, job, view)) {
      case 'followUp': return t(canRecheck(run) ? 'runUI.recheckHint' : 'm.runStep.followUp')
      case 'queuedHeld': return t('runUI.queuedHeld')
      case 'queued': return t('runUI.followUpQueued')
      case 'mandatoryCap': return t('runUI.mandatoryCap')
      case 'reviewCap': return t('runUI.reviewCap')
      case 'reviewLimit': return t('runUI.reviewLimitHint')
      case 'check': return t('runUI.checkQuota', { lead: words.personaName(leadOf(run)) })
      case 'resume': return t('runUI.resumeHint')
      case 'ended': return t('runUI.endedHint')
      default: return ''
    }
  }
  const helps = advice()
  // What kept it off GitHub gets its lead only here (`runOutcomeView`).
  const detail = graphNote(view.detail && problemText(view.detail, t))
  const lists = [
    { id: 'outstanding', title: t('runUI.outstandingTitle'), items: view.outstanding, more: view.more.outstanding },
    { id: 'exceptions', title: t('runUI.exceptionsTitle'), items: view.exceptions, more: view.more.exceptions },
    { id: 'unverified', title: t('runUI.unverifiedTitle'), items: view.unverified, more: view.more.unverified },
  ].filter(l => l.items.length)
  return (
    <>
      {view.reasons.length || detail
        ? (
            <ListSection title={t('teamUI.side.why')}>
              {view.reasons.map(r => <Note key={r}>{t(`runUI.why_${r}`)}</Note>)}
              {detail ? <Note tone="muted">{detail}</Note> : null}
            </ListSection>
          )
        : null}
      {lists.map(l => (
        <ListSection key={l.id} title={l.title} aside={<Count>{l.items.length + l.more}</Count>} footer={l.more ? t('runUI.moreItems', { n: l.more }) : undefined}>
          {l.items.map((item, i) => (
            <ListRow
              key={item.phase + item.kind + i}
              title={words.phaseName(run.phases.find(p => p.id === item.phase))}
              titleLines={2}
              subtitle={itemText(item, t)}
              subtitleLines={0}
              onPress={() => onStep(phaseStepId(item.phase))}
            />
          ))}
        </ListSection>
      ))}
      {helps ? <ListSection title={t('teamUI.side.next')}><Note>{helps}</Note></ListSection> : null}
    </>
  )
}

function itemText(item: OutcomeItem, t: PhoneRunWords['t']): string {
  const n = item.n ?? 0
  switch (item.kind) {
    case 'phase': return t(`orchestrator.overview.phaseState.${item.state as 'pending'}`)
    case 'tasks': return t('runUI.itemTasks', { n })
    case 'integration': return n ? t('runUI.itemIntegration', { n }) : t('runUI.itemIntegrating')
    case 'skipped': return t('runUI.itemSkipped')
    case 'accepted': return graphNote(item.text) ?? t('runUI.exception')
    case 'criterion': return `${t(`runUI.${item.state as 'failed' | 'pending' | 'unverified'}`)}: ${graphNote(item.text) ?? ''}`
    case 'finding': return t('runUI.itemFindings', { n })
    case 'review': return t('runUI.itemReviews', { n })
  }
}

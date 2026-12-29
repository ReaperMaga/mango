import { useState } from 'react'
import { View } from 'react-native'
import type { AgentId } from '~/types/chat'
import type { Orchestration, OrchestrationSettings } from '~/types/orchestration'
import { MAX_PARALLEL, MAX_REVIEW_ROUNDS } from '~/utils/orchestration'
import { checksCi, CI_WAIT_MINUTES } from '~/utils/orchestratorView'
import { instructions } from '~/utils/executionPolicy'
import { patchRun, setRunPush } from '~/utils/runDraft'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { useT } from '@/i18n'
import { OptionSheet, type Option } from '@/screens/OptionSheet'
import { space } from '@/theme'
import { ListRow, ListSection, ToggleRow } from '@/ui'
import { RunPicker } from './RunPicker'

/** A row that opens its choices in a sheet. A long choice stands under the name instead of at its end. */
export function ChoiceRow({ title, hint, value, options, onChange, disabled, under }: {
  title: string
  hint?: string
  value: string
  options: ReadonlyArray<Option<string>>
  onChange: (value: string) => void
  disabled?: boolean
  under?: boolean
}) {
  const [open, setOpen] = useState(false)
  const chosen = options.find(o => o.value === value)?.label
  return (
    <>
      <ListRow
        title={title}
        titleLines={2}
        subtitle={[under && chosen, hint].filter(Boolean).join('. ') || undefined}
        subtitleLines={4}
        detail={under ? undefined : chosen}
        disabled={disabled}
        onPress={() => setOpen(true)}
      />
      <OptionSheet title={title} visible={open} value={value} options={options} onChange={onChange} onClose={() => setOpen(false)} />
    </>
  )
}

/**
 * How a run goes about its work (the desktop's `OrchestratorSettings`), as rows while it rests.
 * Knows no store: `onChange` gets the change to make to its record, by the desktop's rules. A run on a phone is driven in its
 * environment and always in Full auto, so neither is a choice here.
 */
export function RunSettingsRows({ run, onChange, installed }: {
  run: Orchestration
  onChange: (change: (copy: Orchestration) => unknown) => void
  installed?: readonly AgentId[] | null
}) {
  const tr = useT()
  const [more, setMore] = useState(false)

  const { settings: s } = run
  // Runs of the first format take fewer settings (`patchRun`).
  const current = !!run.format
  const has = (role: string, agent?: AgentId) => run.personas.some(p => p.role === role && (!agent || p.agent === agent))
  const set = (settings: Partial<OrchestrationSettings>) => onChange(copy => patchRun(copy, { settings }))
  const toggle = (key: 'signOff' | 'recheckApprovers' | 'earlyReview' | 'continueBlockedReviews', title: string, hint?: string) => (
    <ToggleRow title={title} subtitle={hint} value={!!s[key]} onChange={on => set({ [key]: on })} />
  )

  const readOnly = !!run.workflow?.readOnly
  // A goal that wants pull requests has its branches pushed for them.
  const rules = instructions(run.goal)
  const numbers = (to: number) => Array.from({ length: to + 1 }, (_, n) => ({ value: String(n), label: String(n) }))

  return (
    <>
      <ListSection title={tr('teamUI.set.how')}>
        {current ? <ToggleRow title={tr('teamUI.set.alone')} subtitle={tr('teamUI.set.aloneHint')} value={!!s.unattended} onChange={unattended => set({ unattended })} /> : null}
        {readOnly
          ? <ListRow title={tr('setupUI.readOnly')} titleLines={3} titleTone="muted" />
          : <ToggleRow title={tr('orchestrator.setup.commit')} value={s.commit} onChange={commit => set({ commit })} />}
        {current ? <ToggleRow title={tr('teamUI.set.tests')} subtitle={tr('teamUI.set.testsHint')} value={!!s.requireTests} onChange={requireTests => set({ requireTests })} /> : null}
        {current && has('worker') && !readOnly
          ? (
              // Chosen when the run was set up: its work is laid out for it.
              <ListRow
                title={tr('teamUI.set.share')}
                subtitle={`${tr(`teamUI.set.space_${s.workspace ?? 'shared'}`)}. ${tr(`setupUI.${s.workspace ?? 'shared'}Hint`)}`}
                subtitleLines={4}
              />
            )
          : null}
        {readOnly
          ? null
          : (
              <ListRow
                title={tr('orchestrator.setup.github')}
                subtitle={run.tracker ? run.tracker.repo ? tr('orchestrator.setup.githubFixedOn', { repo: run.tracker.repo }) : tr('orchestrator.setup.githubFixedOnPlain') : tr('orchestrator.setup.githubFixedOff')}
                subtitleLines={3}
              />
            )}
      </ListSection>

      <ListSection title={tr('teamUI.set.more')} folded={!more} onToggleFold={() => setMore(!more)}>
        <ChoiceRow
          title={tr('setupUI.rounds')}
          hint={tr(!s.reviewRounds ? 'setupUI.zero' : !has('reviewer') ? 'setupUI.none' : 'teamUI.set.roundsHint')}
          value={String(s.reviewRounds)}
          options={numbers(MAX_REVIEW_ROUNDS)}
          onChange={n => set({ reviewRounds: Number(n) })}
        />
        {current
          ? (
              <>
                {toggle('signOff', tr('setupUI.signOff'))}
                <ToggleRow title={tr('setupUI.blockers')} value={s.holdBlockers !== false} onChange={holdBlockers => set({ holdBlockers })} />
                {s.reviewRounds && has('reviewer') ? toggle('recheckApprovers', tr('setupUI.recheckApprovers'), tr('setupUI.recheckApproversHint')) : null}
                {has('lead', 'codex') && has('worker') ? toggle('earlyReview', tr('runUI.earlyReview'), tr('runUI.earlyHint')) : null}
                <ChoiceRow title={tr('setupUI.turns')} value={String(s.extraTurns ?? 0)} options={numbers(4)} onChange={n => set({ extraTurns: Number(n) })} />
              </>
            )
          : (
              <ChoiceRow
                title={tr('orchestrator.setup.parallel')}
                hint={tr('orchestrator.setup.parallelHint')}
                value={String(s.parallel)}
                options={numbers(MAX_PARALLEL).slice(1)}
                onChange={n => set({ parallel: Number(n) })}
              />
            )}
        {s.reviewRounds && has('reviewer', 'codex') ? toggle('continueBlockedReviews', tr('orchestrator.setup.continueBlocked'), tr('orchestrator.setup.continueBlockedHint')) : null}
        <ToggleRow title={tr('orchestrator.setup.fresh')} subtitle={tr('orchestrator.setup.freshHint')} value={s.freshPhases !== false} onChange={freshPhases => set({ freshPhases })} />
        {!readOnly && current && checksCi(run)
          ? (
              <ChoiceRow
                title={tr('setupUI.ciWait')}
                hint={tr('setupUI.ciWaitHint')}
                value={String(CI_WAIT_MINUTES.find(n => n * 60_000 === s.ciWaitMs) ?? 0)}
                options={CI_WAIT_MINUTES.map(n => ({ value: String(n), label: n ? tr('setupUI.ciWaitMinutes', { n }) : tr('setupUI.ciWaitOff') }))}
                onChange={n => set({ ciWaitMs: Number(n) * 60_000 })}
              />
            )
          : null}
        {!readOnly && run.tracker && s.commit && !rules.pullRequests && !rules.merge
          ? <ToggleRow title={tr('orchestrator.setup.push')} subtitle={tr('orchestrator.setup.pushHint')} value={!!run.tracker.push} onChange={on => onChange(copy => setRunPush(copy, on))} />
          : null}
      </ListSection>

      {run.status === 'paused'
        ? run.workerGroups?.map(g => (
            <ListSection key={g.id} title={tr('teamUI.set.workers', undefined, g.count)}>
              <View style={{ gap: space[4], paddingVertical: space[2] }}>
                <RunPicker path={run.projectPath} value={g} installed={installed} onChange={on => onChange(copy => setWorkerGroups(copy, copy.workerGroups!.map(x => (x.id === g.id ? { ...x, ...on } : x))))} />
              </View>
            </ListSection>
          ))
        : null}
    </>
  )
}

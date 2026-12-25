import { useEffect, useState } from 'react'
import { View } from 'react-native'
import type { GhRepoLink } from '~/types/ipc'
import type { AgentId } from '~/types/chat'
import type { Orchestration, OrchestrationSettings } from '~/types/orchestration'
import { leadOf, MAX_PARALLEL, MAX_REVIEW_ROUNDS, repoText } from '~/utils/orchestration'
import { checksCi, CI_WAIT_MINUTES } from '~/utils/orchestratorView'
import { enforcesReadOnly } from '~/utils/runCapabilities'
import { applyRunDefaults, patchRun, setRunDefaults, setRunPush, setRunTracker } from '~/utils/runDraft'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { useT } from '@/i18n'
import { teamOptions } from '@/remote/teamWorkflow'
import { OptionSheet, type Option } from '@/screens/OptionSheet'
import { space } from '@/theme'
import { Button, edge, ListRow, ListSection, Text, TextField, ToggleRow } from '@/ui'
import { RunPicker } from './RunPicker'

const SPACES = ['shared', 'isolated', 'hybrid'] as const
/** "Apply to all" asks once more, for this long. */
const CONFIRM_MS = 4000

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
 * How a run goes about its work (the desktop's `OrchestratorSettings`), as rows: in its setup, and while it is paused.
 * Knows no store: `onChange` gets the change to make to its record, by the desktop's rules. A run on a phone is driven in its
 * environment and always in Full auto, so neither is a choice here.
 */
export function RunSettingsRows({ run, onChange, repo, git, pulls, onPulls, installed }: {
  run: Orchestration
  onChange: (change: (copy: Orchestration) => unknown) => void
  /** The project's repository; null for none, undefined while it is not known. */
  repo?: GhRepoLink | null
  /** The project is a git repository; only a clear no locks the worktrees. */
  git?: boolean
  /** "Pull request per phase" of a draft, which is bound to the goal when it starts. Left out, there is no such row. */
  pulls?: boolean
  onPulls?: (on: boolean) => void
  installed?: readonly AgentId[] | null
}) {
  const tr = useT()
  const [more, setMore] = useState(false)
  const [confirming, setConfirming] = useState(false)
  useEffect(() => {
    if (!confirming) return
    const timer = setTimeout(() => setConfirming(false), CONFIRM_MS)
    return () => clearTimeout(timer)
  }, [confirming])

  const { settings: s } = run
  const draft = run.status === 'draft'
  // Runs of the first format take fewer settings (`patchRun`).
  const current = !!run.format
  const lead = leadOf(run)
  const has = (role: string, agent?: AgentId) => run.personas.some(p => p.role === role && (!agent || p.agent === agent))
  const set = (settings: Partial<OrchestrationSettings>) => onChange(copy => patchRun(copy, { settings }))
  const toggle = (key: 'signOff' | 'recheckApprovers' | 'earlyReview' | 'continueBlockedReviews', title: string, hint?: string) => (
    <ToggleRow title={title} subtitle={hint} value={!!s[key]} onChange={on => set({ [key]: on })} />
  )

  const readOnly = !!run.workflow?.readOnly
  const options = teamOptions(run.goal, s.commit, !!pulls, false)
  const fixed = (is: boolean) => (is ? tr('m.setup.fixedByGoal') : undefined)
  const planner = !!lead && enforcesReadOnly(lead)
  const github = repo?.provider === 'github' ? repo : null
  /** Why nothing can be published from here; nothing while that is not known. */
  const noGithub = repo === undefined || github ? undefined : tr(repo ? 'orchestrator.setup.githubState.not-github' : 'm.setup.notOnGithub')
  const onGithub = options.issues || !!run.tracker
  const defaults = run.defaults ?? lead ?? run.personas[0]!
  const differing = run.personas.filter(p => p.agent !== defaults.agent || p.model !== defaults.model || (p.effort ?? null) !== (defaults.effort ?? null)).length
  const applyAll = () => {
    if (!confirming) { setConfirming(true); return }
    setConfirming(false)
    // A run whose defaults were never chosen shows its lead's: those become its defaults first.
    onChange((copy) => {
      if (!copy.defaults) setRunDefaults(copy, defaults)
      return applyRunDefaults(copy)
    })
  }
  const numbers = (to: number) => Array.from({ length: to + 1 }, (_, n) => ({ value: String(n), label: String(n) }))

  return (
    <>
      <ListSection title={tr('teamUI.set.how')}>
        {current ? <ToggleRow title={tr('teamUI.set.alone')} subtitle={tr('teamUI.set.aloneHint')} value={!!s.unattended} onChange={unattended => set({ unattended })} /> : null}
        {draft
          ? (
              // Turning it off always works: the lead's agent may have changed since.
              <ToggleRow
                title={tr('teamUI.set.plan')}
                subtitle={tr(planner ? 'teamUI.set.planHint' : 'setupUI.planCodex')}
                value={!!s.planFirst}
                disabled={!planner && !s.planFirst}
                onChange={planFirst => set({ planFirst })}
              />
            )
          : null}
        {readOnly
          ? <ListRow title={tr('setupUI.readOnly')} titleLines={3} titleTone="muted" />
          : (
              <ToggleRow
                title={tr('orchestrator.setup.commit')}
                subtitle={draft ? fixed(options.fixedCommit) : undefined}
                value={draft ? options.commit : s.commit}
                disabled={draft && options.fixedCommit}
                onChange={commit => set({ commit })}
              />
            )}
        {current ? <ToggleRow title={tr('teamUI.set.tests')} subtitle={tr('teamUI.set.testsHint')} value={!!s.requireTests} onChange={requireTests => set({ requireTests })} /> : null}
        {onPulls && !readOnly
          ? (
              <ToggleRow
                title={tr('m.setup.pulls')}
                subtitle={noGithub ?? fixed(options.fixedPulls) ?? tr('m.setup.pullsHint')}
                value={options.pulls}
                disabled={options.fixedPulls || !github && !options.pulls}
                onChange={onPulls}
              />
            )
          : null}
        {current && has('worker') && !readOnly
          ? (
              <ChoiceRow
                title={tr('teamUI.set.share')}
                under
                hint={git === false ? tr('setupUI.gitOnly') : undefined}
                value={s.workspace ?? 'shared'}
                disabled={!draft}
                options={SPACES.map(value => ({ value, label: tr(`teamUI.set.space_${value}`), hint: tr(`setupUI.${value}Hint`), disabled: value !== 'shared' && git === false }))}
                onChange={workspace => set({ workspace: workspace as (typeof SPACES)[number] })}
              />
            )
          : null}
        {readOnly
          ? null
          : draft
            ? (
                <ToggleRow
                  title={tr('orchestrator.setup.github')}
                  subtitle={noGithub ?? fixed(options.issues && !pulls) ?? (github && onGithub ? tr('orchestrator.setup.githubState.ready', { repo: repoText(github) }) : tr('teamUI.set.githubHint'))}
                  value={onGithub}
                  disabled={options.issues || !github && !run.tracker}
                  onChange={on => onChange(copy => setRunTracker(copy, on))}
                />
              )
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
        {!readOnly && run.tracker && s.commit && !options.pulls
          ? <ToggleRow title={tr('orchestrator.setup.push')} subtitle={tr('orchestrator.setup.pushHint')} value={!!run.tracker.push} onChange={on => onChange(copy => setRunPush(copy, on))} />
          : null}
        {draft
          ? (
              <View style={{ gap: space[4], paddingVertical: space[3] }}>
                <TextField label={tr('setupUI.name')} note={tr('setupUI.optional')} value={run.title} maxLength={200} onChangeText={title => onChange(copy => patchRun(copy, { title }))} />
                <View style={{ paddingHorizontal: edge.start }}>
                  <Text variant="label">{tr('orchestrator.setup.defaults')}</Text>
                  <Text variant="caption" tone="subtle">{tr('teamUI.set.defaultsHint')}</Text>
                </View>
                <RunPicker path={run.projectPath} value={defaults} installed={installed} onChange={on => onChange(copy => setRunDefaults(copy, on))} />
                <Button
                  label={confirming ? tr('orchestrator.setup.applyConfirm', undefined, differing) : tr('orchestrator.setup.applyAll')}
                  disabled={!differing}
                  onPress={applyAll}
                  style={{ marginHorizontal: edge.start }}
                />
              </View>
            )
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

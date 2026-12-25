import { useState } from 'react'
import { KeyboardAvoidingView, Platform } from 'react-native'
import { useRouter, type Href } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import type { Criterion, Phase } from '~/types/orchestration'
import { runOutcomeView } from '~/utils/orchestratorView'
import { graphTitle } from '~/utils/runGraph'
import { phaseStepId, type PhaseSteps, type Step } from '~/utils/runSteps'
import { phaseFindings, ranOn, stepFacts, stepFresh, stepNow, stepNumbers, stepWait } from '~/utils/runStepDetail'
import type { RunLookup } from '~/utils/runWords'
import { clockOf, formatDuration } from '@/chat/time'
import { formatLocale, type Key } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { AgentIcon, Banner, Button, ButtonRow, edge, EmptyState, icon, ListRow, ListSection, Text } from '@/ui'
import { useRunNav, type RunPartProps } from './nav'
import { problemText, questionText } from './problem'
import { RunBody } from './RunBody'
import { StepRow } from './StepRow'
import { Checks, type Confirming } from './step/Checks'
import { ConfirmDock } from './step/ConfirmDock'
import { Asked, Decided } from './step/Decisions'
import { Delivery, Exception } from './step/Delivery'
import { canComment, canSteer, draftAbout, plannedTasks } from './step/facts'
import { Files } from './step/Files'
import { Findings } from './step/Findings'
import { Outcome } from './step/Outcome'
import { Count, Head, Note, Numbers, Paths, Pictures, Report, Words } from './step/parts'
import { runView, setRunView } from './view'
import { SAID, stepDot, useRunWords, type PhoneRunWords } from './words'

type Props = RunPartProps & { step: string }

/** Everything the record holds about a step, or a phase (`phase:<id>`): the desktop's Run tool window on a page of its own. */
export function StepPage({ data, team, step: id }: Props) {
  const { run, path, steps } = data
  const s = useStyles()
  const words = useRunWords(data)
  const { t } = words
  const router = useRouter()
  const nav = useRunNav(path, run.id)
  const headerHeight = useHeaderHeight()
  const [checking, setChecking] = useState('')
  const [sent, setSent] = useState<Record<string, number>>({})

  const step = steps.all.get(id)
  const at = steps.phases.find(p => phaseStepId(p.id) === id)
  const phase = run.phases.find(p => p.id === (step ? step.phase : at?.id))
  const criterion = phase?.criteria?.find(c => c.id === checking)
  const proofs = (c: Criterion) => phase?.evidence?.filter(e => e.criterion === c.id).length ?? 0
  const confirming: Confirming = {
    id: criterion ? checking : '',
    start: c => setChecking(c.id),
    sent: c => sent[c.id] === proofs(c),
  }
  // The run this page came from, not another one over it.
  const toRun = () => router.dismissTo({ pathname: '/team', params: { path, id: run.id } } as unknown as Href)
  const onTask = (task: string) => {
    const found = [...steps.all.values()].find(x => x.task === task)
    return found && found.id !== id ? () => nav.step(found.id) : undefined
  }
  const comment = canComment(data, step)
    ? () => {
        const name = step ? [words.phaseName(phase), words.fullTitle(step)].filter(Boolean).join(', ') : words.phaseName(phase)
        setRunView(run.id, { draft: draftAbout(runView(run.id).draft, step, name) })
        toRun()
      }
    : undefined
  const shared: Shared = { data, words, confirming, nav, onTask, comment, onAnswer: canSteer(data) ? toRun : undefined }

  const fresh = stepFresh(data.projection.live, step ?? null, t as RunLookup, when)
  const behind = team.offline || team.failing
  return (
    <KeyboardAvoidingView style={s.page} behavior={Platform.OS === 'web' ? undefined : 'padding'} keyboardVerticalOffset={headerHeight}>
      <RunBody foot={!criterion} onRefresh={team.reload}>
        {behind
          ? (
              <Banner
                tone={team.offline ? 'info' : 'error'}
                title={team.offline ? t('m.errors.offline') : problemText(team.error, t) || t('m.run.notLoaded')}
                message={fresh}
                action={team.offline ? undefined : <Button size="sm" label={t('common.actions.retry')} onPress={() => { void team.reload() }} />}
              />
            )
          : fresh ? <Text variant="caption" tone="waiting">{fresh}</Text> : null}
        {step
          ? <StepParts {...shared} step={step} />
          : at && phase
            ? <PhaseParts {...shared} at={at} phase={phase} />
            : <EmptyState title={t('m.runStep.gone')} body={t('m.runStep.goneHint')} action={<Button label={t('m.runStep.backToRun')} onPress={toRun} />} />}
      </RunBody>
      {phase && criterion
        ? (
            <ConfirmDock
              key={criterion.id}
              data={data}
              team={team}
              phase={phase}
              criterion={criterion}
              onClose={() => setChecking('')}
              onSent={() => {
                // A run at rest is saved with it; a coordinator takes it when it next looks.
                if (run.status === 'running') setSent(now => ({ ...now, [criterion.id]: proofs(criterion) }))
                setChecking('')
              }}
            />
          )
        : null}
    </KeyboardAvoidingView>
  )
}

const when = (at: number) => new Date(at).toLocaleString(formatLocale(), { dateStyle: 'short', timeStyle: 'short' })

interface Shared {
  data: RunPartProps['data']
  words: PhoneRunWords
  confirming: Confirming
  nav: ReturnType<typeof useRunNav>
  /** Opens a task's page; undefined when it has none, or this is it. */
  onTask: (task: string) => (() => void) | undefined
  /** Starts a message to the team about what the page shows; undefined while none can be sent. */
  comment?: () => void
  onAnswer?: () => void
}

function StepParts({ data, words, confirming, nav, onTask, comment, onAnswer, step }: Shared & { step: Step }) {
  const { run, path } = data
  const { t } = words
  const lookup = t as RunLookup
  const facts = stepFacts(data, step)
  const { phase, task, isReview } = facts
  const owner = run.personas.find(p => p.id === words.doer(step))
  const on = owner && ranOn(owner, task)
  const chat = owner && facts.begun ? data.chats[owner.id] : undefined
  const wait = stepWait(run, facts, step, lookup)
  const conflict = task?.integration === 'conflict'
  const now = conflict ? { text: t('runUI.resolveHint'), tone: 'is-wait' as const }
    : task?.resolvedTree && task.integration === 'pending' ? { text: t('runUI.resolvePending') }
      : stepNow(run, step, facts.decision, lookup, words)
  // How it ended, where nothing goes on: who it was stands in the row below.
  const who = words.who(words.doer(step))
  // Why a goal is not met stands under its own heading.
  const ended = step.id === 'end' ? (runOutcomeView(run, data.stats.job)?.reasons.length ? '' : graphTitle(words.endSays())) : words.says(step).map(x => x.text).filter(x => x && x !== who).join(' · ')
  const state = step.status && step.id !== 'end' ? t(`graphUI.status.${step.status}` as Key) : ''
  // A length alone says nothing yet: the state goes before it.
  const only = step.ms !== null && ended === formatDuration(step.ms) && state
  const said = now?.text || (only ? `${state} · ${ended}` : ended || state)
  const goal = step.kind === 'goal'
  return (
    <>
      <Head
        title={words.fullTitle(step)}
        under={[words.phaseName(phase), step.round > 1 ? t('teamUI.side.round', { n: step.round }) : ''].filter(Boolean).join(' · ')}
        status={stepDot(step.state)}
      />
      <ListSection line={false}>
        {wait
          ? <ListRow title={wait.before + graphTitle(wait.holder.title) + wait.after} titleLines={0} onPress={onTask(wait.holder.task)} />
          : said ? <ListRow title={said} titleLines={0} titleTone={now?.tone === 'is-wait' ? 'waiting' : 'fg'} /> : null}
        {owner && on
          ? (
              <ListRow
                title={words.personaName(owner)}
                titleLines={2}
                subtitle={[words.modelText(on.agent, on.model, path), words.strictnessText(owner)].filter(Boolean).join(' · ')}
                subtitleLines={2}
                leading={<AgentIcon agent={on.agent} size={icon.size} />}
              />
            )
          : null}
        <Acts words={words} open={chat ? () => nav.chat(chat.id) : undefined} comment={comment} />
      </ListSection>
      <Asked decisions={facts.decision ? [facts.decision] : []} onAnswer={onAnswer} />
      {step.id === 'end' ? <Outcome data={data} words={words} onStep={nav.step} /> : null}
      <Pictures shots={facts.shots} path={path} title={t('teamUI.made.pictures')} side={sideOf(data, t)} />
      {phase ? <Findings findings={facts.findings} phase={phase} words={words} unfold={isReview} onTask={onTask} /> : null}
      <Words title={t(goal ? 'orchestrator.overview.goal' : 'runUI.task')} text={task || goal ? facts.brief : questionText(facts.brief, t)} />
      <Report title={t(goal ? 'orchestrator.overview.summary' : 'orchestrator.overview.report')} text={facts.report} path={path} />
      <Decided decisions={facts.decided} path={path} />
      {phase && facts.checks ? <Checks data={data} phase={phase} only={facts.checks.only} words={words} confirming={confirming} onStep={nav.step} /> : null}
      {step.kind === 'close' && phase ? <><Exception phase={phase} words={words} /><Delivery run={run} phase={phase} words={words} /></> : null}
      <Files changes={facts.changes} />
      <Paths title={t('runUI.reads')} paths={task?.reads} />
      <Paths title={t('runUI.writes')} paths={task?.writes} />
      {([['teamUI.side.before', facts.before], ['teamUI.side.after', facts.after]] as const).map(([key, list]) => (list.length
        ? <ListSection key={key} title={t(key)}>{list.map(x => <StepRow key={x.id} step={x} words={words} full onPress={() => nav.step(x.id)} />)}</ListSection>
        : null))}
      <Numbers
        title={t('teamUI.side.numbers')}
        numbers={stepNumbers(data, step, task, { t: lookup, formatDuration, clock: clockOf })}
        note={facts.critical ? t('graphUI.inspect.critical') : undefined}
      />
    </>
  )
}

function PhaseParts({ data, words, confirming, nav, onTask, comment, onAnswer, at, phase }: Shared & { at: PhaseSteps; phase: Phase }) {
  const { run, path } = data
  const { t } = words
  const says = words.phaseSays(at)
  // Nothing of it has begun: what it will do, in which order, and what it is done when.
  const planned = phase.status === 'pending' && !phase.skipped
  const tasks = plannedTasks(at, phase)
  const decisions = (run.decisions ?? []).filter(d => d.phase === phase.id)
  const signOff = phase.signOff || run.settings.signOff
  const checks = <Checks data={data} phase={phase} words={words} confirming={confirming} onStep={nav.step} />
  return (
    <>
      <Head title={words.phaseName(phase) || t('runUI.phase')} under={t('orchestrator.overview.position', { n: at.index + 1, total: run.phases.length })} status={stepDot(at.state)} />
      <ListSection line={false}>
        <ListRow
          title={says.text || t(`orchestrator.overview.phaseState.${phase.skipped ? 'skipped' : phase.status}`)}
          titleLines={0}
          titleTone={says.tone && SAID[says.tone] === 'waiting' ? 'waiting' : 'fg'}
        />
        {phase.skipped ? <Note tone="muted">{t('orchestrator.overview.skippedNote')}</Note> : null}
        {phase.added ? <Note tone="muted">{t('orchestrator.overview.added')}</Note> : null}
        <Acts words={words} comment={comment} />
      </ListSection>
      <Asked decisions={decisions.filter(d => d.status === 'pending' && !d.task)} onAnswer={onAnswer} />
      <Words title={t('orchestrator.overview.goal')} text={phase.goal} />
      {/* What people with write access wrote on the phase's issue: untrusted, so it loads no pictures. */}
      <Report title={t('orchestrator.overview.notes')} text={phase.notes} path={null} />
      <Report title={t('orchestrator.overview.leadSummary')} text={phase.summary} path={path} />
      <Exception phase={phase} words={words} />
      {tasks.length
        ? (
            <ListSection title={t('orchestrator.overview.tasks')} aside={<Count>{tasks.length}</Count>}>
              {tasks.map(({ step, task, after }) => (planned
                ? (
                    <ListRow
                      key={step.id}
                      title={graphTitle(task.title) || t('runUI.task')}
                      titleLines={0}
                      subtitle={[graphTitle(task.brief), after.length ? t('m.run.after', { name: after.map(x => graphTitle(x.title)).join(', ') }) : ''].filter(Boolean).join('\n')}
                      subtitleLines={0}
                      onPress={() => nav.step(step.id)}
                    />
                  )
                : <StepRow key={step.id} step={step} words={words} onPress={() => nav.step(step.id)} />))}
            </ListSection>
          )
        : planned ? <ListSection title={t('orchestrator.overview.tasks')}><Note tone="muted">{t('runUI.noTasks')}</Note></ListSection> : null}
      {planned && !phase.evidence?.length ? <DoneWhen phase={phase} words={words} /> : checks}
      {planned && (signOff || phase.independent)
        ? (
            <ListSection title={t('teamUI.side.order')}>
              {signOff ? <Note>{t('teamUI.side.askFirst')}</Note> : null}
              {phase.independent ? <Note>{t('teamUI.side.overlap')}</Note> : null}
            </ListSection>
          )
        : null}
      <Findings findings={phaseFindings(phase)} phase={phase} words={words} onTask={onTask} />
      <Decided decisions={decisions.filter(d => d.status === 'answered')} path={path} />
      <Delivery run={run} phase={phase} words={words} />
      <Files changes={phase.changes} />
      <Numbers
        title={t('teamUI.side.numbers')}
        numbers={at.ms ? [[t('teamUI.side.took'), formatDuration(at.ms)], [t('orchestrator.overview.roundsLabel'), phase.rounds.length ? String(phase.rounds.length) : '']] : []}
      />
    </>
  )
}

/** What a phase not begun has to prove. */
function DoneWhen({ phase, words: { t } }: { phase: Phase; words: PhoneRunWords }) {
  const checks = phase.criteria?.length ? phase.criteria.map(c => c.description) : phase.checks ?? []
  if (!checks.length) return null
  return <ListSection title={t('teamUI.side.doneWhen')}>{checks.map((c, i) => <ListRow key={i} title={graphTitle(c)} titleLines={0} />)}</ListSection>
}

function Acts({ words: { t }, open, comment }: { words: PhoneRunWords; open?: () => void; comment?: () => void }) {
  const s = useStyles()
  if (!open && !comment) return null
  return (
    <ButtonRow style={s.acts}>
      {open ? <Button size="sm" label={t('runUI.chat')} onPress={open} /> : null}
      {comment ? <Button size="sm" label={t('teamUI.side.comment')} accessibilityHint={t('m.runStep.commentHint')} onPress={comment} /> : null}
    </ButtonRow>
  )
}

/** ", after": which of a picture's two sides it is. */
const sideOf = (data: RunPartProps['data'], t: PhoneRunWords['t']) => (id: string) => {
  const group = data.groups.find(g => g.some(x => x.id === id))
  return group && group.length > 1 ? `, ${t(group.at(-1)!.id === id ? 'runUI.after' : 'runUI.before').toLocaleLowerCase()}` : ''
}

const useStyles = makeStyles(t => ({
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  acts: { paddingHorizontal: edge.start, paddingVertical: space[2] },
}))

import { AppState, Linking } from 'react-native'
import { useTeamRuns } from '@/state/teamRuns'
import { useNetwork } from '@/state/network'
import type { ElsewhereRun } from '@/state/threadModel'
import { chatSection, countsLabel, runCounts, titles, type Section } from '@/plugins/mission-control/board'
import { prepareTeam, teamOptions, teamLink } from '@/remote/teamWorkflow'
import { runRepository } from '~/utils/executionPolicy'
import type { Orchestration } from '~/types/orchestration'
import { useStrings } from '@/state/strings'
import { OptionSheet } from '@/screens/OptionSheet'
import { useAgentModels } from '@/agents/models'
import { startPolling } from '@/screens/livePoll'
import { useState, useCallback, useRef } from 'react'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { AGENTS, type Attachment, type CliAgentId, type Thread } from '~/types/chat'
import type { Decision, DecisionAction } from '~/types/orchestration'
import { recoveryAdvice, recoveryFailure, reviewCap, reviewRequired, resumable } from '~/utils/orchestratorView'
import { nextJob, canRecheck, findingsOf, newOrchestration, newPersona, titleOf, waitingMessages } from '~/utils/orchestration'
import { closureHolds } from '~/utils/runDecisions'
import { criterionState, outdatedEvidence } from '~/utils/criterionEvidence'
import { setWorkerGroups } from '~/utils/runWorkflow'
import { taskState } from '~/utils/runTasks'
import { backend } from '@/remote'
import type { TeamAction, TeamRun } from '@/remote/teams'
import { useThreads } from '@/state/threads'
import { envOf, syncEnv } from '@/remote/chatSync'
import { ScreenScroll } from '@/screens/Screen'
import { OFFLINE, messageOf, projectName } from '@/screens/names'
import { Banner, Button, ButtonRow, RipenessDot, ListRow, ListSection, Segmented, Text, ToggleRow } from '@/ui'
import { TeamInput } from '@/screens/TeamInput'
import { outcomeLabels, outcomeNotes } from '@/plugins/mission-control/board'
import { sharedOutcome } from '~/utils/sharedRuns'

const agents = (['claude', 'codex', 'opencode'] as const).map(value => ({ value, label: value === 'claude' ? 'Claude' : AGENTS[value].name }))

export default function Team() {
  const { path = '', id } = useLocalSearchParams<{ path: string; id?: string }>()
  const tr = useStrings()
  const router = useRouter()
  const version = useRef(0)
  const [selected, select] = useState(id)
  // Start from the last saved copy, so a run opens while offline or before the environment answers.
  const [runs, setRuns] = useState<TeamRun[]>(() => Object.values(useTeamRuns.getState().runs).filter(t => t.run.projectPath === path))
  const [loaded, setLoaded] = useState(false)
  const offline = useNetwork(st => st.online === false)
  const [goal, setGoal] = useState('')
  const [note, setNote] = useState('')
  const [recipient, setRecipient] = useState('')
  const [picking, setPicking] = useState(false)
  const [count, setCount] = useState(0)
  const [wantReview, setReview] = useState(false)
  const [commit, setCommit] = useState(false)
  const [pulls, setPulls] = useState(false)
  const options = teamOptions(goal, commit, pulls, wantReview)
  const review = options.review
  const [planFirst, setPlanFirst] = useState(false)
  const [members, setMembers] = useState<{ agent: CliAgentId; model: string }[]>([
    { agent: 'codex', model: 'default' }, { agent: 'claude', model: 'default' }, { agent: 'codex', model: 'default' },
  ])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState('')
  const threads = useThreads(s => s.threads)
  const elsewhere = useThreads(s => s.elsewhere)
  const current = runs.find(t => t.run.id === selected)
  const run = current?.run
  const recheckKey = 'recheck-' + run?.id + '-' + current?.rev
  const outcome = current && sharedOutcome(current.run, current.driver)
  const next = run && (run.status === 'paused' || run.status === 'failed') ? nextJob(run) : null
  const advice = run && recoveryAdvice(run, next)
  const failure = run && recoveryFailure(run)
  const notes = outcome && outcomeNotes(outcome)
  const load = useCallback(async () => {
    const request = ++version.current
    const list = await backend.teamRuns(path)
    if (version.current !== request) return
    useTeamRuns.getState().save(list)
    setRuns(list)
    setLoaded(true)
    const at = envOf(path)
    if (at) await syncEnv(at)
  }, [path])
  useFocusEffect(useCallback(() => {
    return startPolling(() => load().then(() => setError(''), e => setError(messageOf(e))), 8000, {
      immediate: true, canRun: () => AppState.currentState === 'active' && useNetwork.getState().online !== false,
    })
  }, [load]))
  const act = async (action: TeamAction, sent?: () => void) => {
    if (busy) return
    const key = action.kind === 'resume' && action.recheck ? recheckKey : action.kind
    if (['start', 'resume', 'stop'].includes(action.kind) && confirm !== key) return setConfirm(key)
    setBusy(true)
    setError('')
    setConfirm('')
    try {
      if (action.kind === 'start') await prepareTeam(action.run, options.pulls, p => backend.ghRepo(p))
      await backend.teamAction(path, action)
      if (action.kind === 'start') { select(action.run.id); setGoal(''); setCommit(false); setPulls(false) }
      if (action.kind === 'steer' && action.payload?.kind === 'message') setNote('')
      sent?.()
      await load()
    } catch (e) { setError(tr(messageOf(e))) }
    finally { setBusy(false) }
  }
  const start = (files: Attachment[], clear: () => void) => {
    const draft = newOrchestration(path, members[0]!)
    draft.goalAttachments = files
    draft.settings.planFirst = planFirst
    draft.goal = goal.trim()
    draft.settings.where = 'environment'
    draft.settings.commit = options.commit
    if (count) setWorkerGroups(draft, [{ id: 'group-mobile', count, ...members[1]! }])
    if (review) draft.personas.push(newPersona('reviewer', members[2]!, 'code-quality'))
    void act({ kind: 'start', run: draft }, clear)
  }
  const back = () => { select(undefined); setConfirm(''); setNote(''); setRecipient('') }
  const recipients = [{ value: '', label: tr('Lead') }, { value: 'team', label: tr('Whole team') },
    ...(run?.personas ?? []).filter(p => p.role !== 'lead').map(p => ({ value: p.id, label: p.name }))]
  return <ScreenScroll>
    <Stack.Screen options={{ title: tr('Orchestrator') }} />
    <Text variant="label">{projectName(path)}{backend.real ? '' : ' · ' + tr('Simulated')}</Text>
    {offline ? <Banner title={tr(OFFLINE.title)} message={tr(OFFLINE.message)} /> : error ? <Banner tone="error" message={error} /> : null}
    {selected ? <Button variant="ghost" label={tr('All runs')} onPress={back} /> : null}
    {current && run ? <>
      <Text variant="title">{titleOf(run)}</Text>
      <Text>{tr(outcomeLabels[outcome!.result])}{run.phases.length
        ? ' · ' + run.phases.filter(p => p.status === 'done' || p.skipped).length + '/' + run.phases.length + ' ' + tr('Phases complete')
        : run.status === 'running' ? ' · ' + tr('Planning') : ''}</Text>
      {runRepository(run) ? <ListSection title="GitHub">
        <ListRow title={runRepository(run)!} subtitle={[run.settings.commit && tr('Automatic commits'),
          run.policy?.pullRequests && tr('Pull request per phase'), run.policy?.merge && tr('Automatic merge')].filter(Boolean).join(' · ')} subtitleLines={3} />
        {run.tracker?.issue ? <TeamReference run={run} number={run.tracker.issue.number} /> : null}
      </ListSection> : null}
      {failure != null && (run.outcome?.kind === 'incomplete' || advice === 'queued')
        ? <Banner tone="error" message={[tr(failure.message === 'stoppedTurn' ? 'Agent turn stopped.'
          : failure.message === 'unreadableTurn' ? 'Unreadable agent reply. Open the chat for details.' : 'Agent turn failed.'), failure.detail].filter(Boolean).join(' ')} />
        : run.note && run.outcome?.kind !== 'incomplete' && advice !== 'reviewCap' && advice !== 'mandatoryCap' && advice !== 'queuedHeld' && advice !== 'queued' && advice !== 'reviewLimit'
          ? <Banner message={run.note} /> : null}
      {notes ? <Banner tone={outcome!.result === 'incomplete' ? 'waiting' : 'info'}
        message={[...notes.keys.map(tr), notes.detail].filter(Boolean).join(' ')} /> : null}
      {run.settings.where === 'environment' && (run.status === 'paused' || current.driver === 'environment' && run.status === 'running')
        ? run.decisions?.filter(d => d.status === 'pending').map(d =>
          <TeamDecision key={d.id + ':' + d.revision} decision={d} team={current} busy={busy} act={act} />) : null}
      {current.driver === 'environment' && run.status === 'running' ? <>
        <ButtonRow>
          <Button label={tr('Pause')} disabled={busy} onPress={() => void act({ kind: 'pause', team: current })} />
          <Button label={tr(confirm === 'stop' ? 'Confirm stop' : 'Stop')} variant="danger" disabled={busy} onPress={() => void act({ kind: 'stop', team: current })} />
        </ButtonRow>
        <ListSection title={tr('Messages')}>
          {run.messages?.slice(-5).map(m => <ListRow key={m.id} title={m.text} subtitle={m.answer || m.attachments?.map(a => a.name).join(', ')} />)}
          <ListRow title={tr('Recipient')} detail={recipients.find(r => r.value === recipient)?.label} onPress={() => setPicking(true)} />
        </ListSection>
        <OptionSheet title={tr('Recipient')} visible={picking} value={recipient} options={recipients}
          onChange={v => { setRecipient(v); setNote('') }} onClose={() => setPicking(false)} />
        <TeamInput key={run.id + recipient} path={path} label={tr('Instruction to the team')} value={note} disabled={busy}
          change={v => { setNote(v.slice(0, 4000)); setConfirm('') }}>
          {(blocked, files, clear) => <Button label={tr(recipient || files.length ? 'Send' : 'Steer now')} disabled={blocked || !note.trim()}
            onPress={() => void act({ kind: 'steer', team: current, text: note, payload: { kind: 'message', attachments: files, recipient: recipient || undefined } }, clear)} />}
        </TeamInput>
      </> : !run.archived && run.settings.where === 'environment' && ['draft', 'failed', 'paused'].includes(run.status) ? <>
        {run.outcome?.kind === 'incomplete' && canRecheck(run) ? <>
          <Banner message={tr('The last check uses one lead turn. A pass may need one more turn for the summary, followed by any authorized publication.')} />
          <Button disabled={busy || !!note.trim()} label={tr(confirm === recheckKey ? 'Confirm recheck' : 'Recheck goal')}
            onPress={() => void act({ kind: 'resume', recheck: true, team: current })} />
        </> : null}
        {advice === 'queuedHeld' ? <Banner message={tr('Your instruction is queued. Resolve the pending decision first.')} /> : null}
        {advice === 'queued' ? <Banner message={tr('Choose Resume to send the queued instruction to the lead. New turns use quota.')} /> : null}
        {advice === 'reviewLimit' ? <Banner message={tr('You can increase review rounds on desktop, up to five.')} /> : null}
        {advice === 'mandatoryCap' || advice === 'reviewCap' ? <Banner message={tr(advice === 'mandatoryCap'
          ? 'All five review rounds are used. Required review cannot be waived. Start a new run to complete it.'
          : 'All five review rounds are used. Further changes require a new run. Only accept an exception if you can document why.')} /> : null}
        {run.status === 'failed' && advice === 'followUp' && !canRecheck(run) ? <Banner message={tr('Open this run on desktop to revise the goal.')} /> : null}
        {run.status === 'paused' && run.outcome?.kind === 'incomplete' ? <>
          {waitingMessages(run).length || canRecheck(run) ? null : <Banner message={tr('Ask the lead to add a phase, then resume. Resume alone adds no checks.')} />}
          {waitingMessages(run).length ? <>
            <Text variant="label">{tr('Queued for Resume')}</Text>
            {run.messages?.filter(m => waitingMessages(run).includes(m.id)).map(m => <Text key={m.id}>{m.text}</Text>)}
          </> :
            <TeamInput key={run.id} path={path} label={tr('Instruction to the team')} value={note} disabled={busy}
              change={v => { setNote(v.slice(0, 4000)); setConfirm('') }}>
              {(blocked, files, clear) => <Button label={tr('Send')} disabled={blocked || !note.trim()}
                onPress={() => void act({ kind: 'steer', team: current, text: note, payload: { kind: 'message', attachments: files } }, clear)} />}
            </TeamInput>}
        </> : null}
        <Banner message={tr('Resuming uses agent quota and full auto permissions in this environment.')} />
        <Button disabled={busy || run.status !== 'draft' && !resumable(run, next)} label={tr(confirm === 'resume' ? 'Confirm resume' : 'Resume')} onPress={() => void act({ kind: 'resume', team: current })} />
      </> : run.status === 'running' ? <Text>{tr('Controlled by another computer')}</Text> : null}
      {run.summary ? <Text>{run.summary}</Text> : null}
      <ListSection title={tr('Team')} footer={countsLabel(runCounts(run, threads, elsewhere), tr) || undefined}>
        {memberOrder(run, threads, elsewhere).map(({ persona: p, chat, section }) => {
          const member = chat ? threads[chat] : undefined
          return <ListRow key={p.id} leading={member ? <RipenessDot status={elsewhere[member.id]?.status ?? member.status} /> : undefined} title={p.name} subtitle={AGENTS[p.agent]?.name + ' · ' + p.model}
            detail={section && tr(titles[section])} onPress={member ? () => router.push({ pathname: '/chat/[id]', params: { id: member.id } }) : undefined} />
        })}
      </ListSection>
      {run.phases.map(p => <ListSection key={p.id} title={p.title}>
        <ListRow title={tr(p.status)} subtitle={p.summary || p.goal} subtitleLines={4} />
        {p.delivery ? <ListRow title={p.delivery.branch} mono subtitle={p.delivery.head?.slice(0, 12)} detail={'→ ' + p.delivery.base} /> : null}
        {p.issue ? <TeamReference run={run} number={p.issue.number} /> : null}
        {p.delivery?.pull ? <TeamReference run={run} number={p.delivery.pull.number} pull merged={p.delivery.merged} /> : null}
        {p.delivery?.validation ? <ListRow title={tr('Validation')} subtitle={p.delivery.validation} subtitleLines={4} /> : null}
        {findingsOf(p).filter(f => f.status !== 'fixed').map(f =>
          <ListRow key={f.id} title={f.title} subtitle={f.where} detail={tr(f.severity)} subtitleTone="error" />)}
        {p.tasks?.map(task => {
          const state = taskState(run, p, task)
          const url = task.issue && teamLink(run, 'issues', task.issue.number)
          return <ListRow key={task.id} title={(task.issue ? `#${task.issue.number} · ` : '') + task.title}
            subtitle={state.reason || task.report || task.brief} detail={tr(state.status)}
            onPress={url ? () => { Linking.openURL(url).catch(() => {}) } : undefined} />
        })}
        {p.criteria?.map(c => <ListRow key={c.id} title={c.description} detail={tr(criterionState(p, c))} />)}
        {p.evidence?.slice(-6).map(e => <ListRow key={e.id} title={e.summary} subtitle={e.file?.name} detail={outdatedEvidence(p, e) ? tr('Outdated') : tr(e.source)} />)}
      </ListSection>)}
    </> : selected ? <Text>{tr(offline ? 'This run has not been loaded on this device yet.' : loaded ? 'This run is no longer available.' : 'Waiting for the shared run…')}</Text> : <>
      {runs.length ? <ListSection title={tr('Runs')}>{runs.map(({ run: r }) => <ListRow key={r.id} title={titleOf(r)} detail={tr(outcomeLabels[sharedOutcome(r).result])} onPress={() => { setConfirm(''); select(r.id) }} />)}</ListSection> : null}
      <TeamInput path={path} label={tr('New team goal')} value={goal} disabled={busy}
        change={v => { setGoal(v.slice(0, 20000)); setConfirm('') }}>
      {(blocked, files, clear) => <>
      <ListSection>
        <ToggleRow title={tr('Plan first')} subtitle={tr('Review the plan before the team edits files.')} disabled={members[0]?.agent !== 'codex'}
          value={planFirst} onChange={on => { setPlanFirst(on); setConfirm('') }} />
        <ListRow title={tr('Workers') + ' · ' + count} trailing={<ButtonRow>
          {count > 0 ? <Button size="sm" label={tr('Fewer')} onPress={() => { setCount(count - 1); setConfirm('') }} /> : null}
          <Button size="sm" label={tr(count ? 'More' : 'Enable two workers')} disabled={count >= 8} onPress={() => { setCount(count ? count + 1 : 2); setConfirm('') }} />
        </ButtonRow>} />
        <ToggleRow title={tr('Code review')} value={review} disabled={options.fixedReview || busy} onChange={on => { setReview(on); setConfirm('') }} />
      </ListSection>
      <ListSection title="Git">
        <ToggleRow title={tr('Automatic commits')} disabled={busy || options.fixedCommit} value={options.commit}
          onChange={on => { setCommit(on); setConfirm('') }} />
        <ToggleRow title={tr('Pull request per phase')} disabled={busy || options.fixedPulls} value={options.pulls}
          subtitle={tr('Create a GitHub issue and a dedicated branch before work starts.')}
          onChange={on => { setPulls(on); setConfirm('') }} />
      </ListSection>
      {members.map(({ agent, model }, index) => {
        if (index === 1 && !count || index === 2 && !review) return null
        const role = ['Lead', 'Workers', 'Reviewer'][index]!
        const change = (a: CliAgentId, m: string) => {
          if (index === 0 && a !== 'codex') setPlanFirst(false)
          setConfirm('')
          setMembers(members.map((member, i) => i === index ? { agent: a, model: m } : member))
        }
        return <ListSection title={tr(role)} key={role}>
          <Segmented label={tr(role)} options={agents} value={agent} onChange={a => change(a, 'default')} />
          <TeamModel agent={agent} path={path} model={model} change={m => change(agent, m)} />
        </ListSection>
      })}
      <Banner message={[
        tr('Full auto uses agent quota and can edit files and run commands while Mango is closed.'),
        options.issues && !options.pulls && tr('Mango will create GitHub issues.'),
        !options.commit && (options.pulls || options.push) && tr('Commit the changes yourself before publication.'),
        options.push && tr('Mango will push each phase branch.'),
        !options.push && options.pulls && tr('Push each branch yourself before Mango opens the PR.'),
        options.merge && tr('Mango will merge verified pull requests automatically.'),
      ].filter(Boolean).join(' ')} />
      {runs.some(r => !r.run.archived && r.run.status !== 'done') ? <Banner message={tr('Open the existing run to continue.')} /> :
        <Button variant="primary" label={tr(confirm === 'start' ? 'Confirm full auto' : planFirst ? 'Create plan' : 'Start team')} loading={busy}
          disabled={blocked || !goal.trim() || members.some(m => !/^[a-zA-Z0-9][a-zA-Z0-9_./:+-]{0,127}$/.test(m.model))} onPress={() => start(files, clear)} />}
      </>}
      </TeamInput>
    </>}
  </ScreenScroll>
}

// Members that need you or have unread results come first, in board order.
function memberOrder(run: Orchestration, threads: Record<string, Thread>, elsewhere: Record<string, ElsewhereRun>) {
  const rank: Section[] = ['waiting', 'error', 'finished', 'running', 'idle', 'settled']
  return run.personas.map((persona, index) => {
    const chat = run.chats[persona.id]
    const member = chat ? threads[chat] : undefined
    const section = member && !member.archived ? chatSection(member, elsewhere) : undefined
    return { persona, chat, section, index }
  }).sort((a, b) => (a.section ? rank.indexOf(a.section) : rank.length) - (b.section ? rank.indexOf(b.section) : rank.length) || a.index - b.index)
}

function TeamReference({ run, number, pull, merged }: { run: Orchestration; number: number; pull?: boolean; merged?: boolean }) {
  const tr = useStrings()
  const url = teamLink(run, pull ? 'pull' : 'issues', number)
  return <ListRow title={tr(pull ? 'Pull request' : 'Issue') + ' #' + number} detail={merged ? tr('Merged') : undefined}
    onPress={url ? () => { Linking.openURL(url).catch(() => {}) } : undefined} />
}

function TeamDecision({ decision: d, team, busy, act }: {
  decision: Decision; team: TeamRun; busy: boolean; act: (action: TeamAction, sent?: () => void) => Promise<void>
}) {
  const tr = useStrings()
  const [answer, setAnswer] = useState('')
  const phases = team.run.phases.filter(p => d.kind === 'plan' || p.id === d.phase)
  const phase = d.kind === 'closure' && phases[0]
  const cap = phase && reviewCap(team.run, phase)
  const mandatory = phase && reviewRequired(team.run, phase)
  return <>
    <Text variant="title">{tr('Needs you')}</Text>
    {!cap || !mandatory ? <Text>{d.question}</Text> : null}
    {cap ? <Text>{tr(cap === 'mandatoryCap'
      ? 'All five review rounds are used. Required review cannot be waived. Start a new run to complete it.'
      : 'All five review rounds are used. Further changes require a new run. Only accept an exception if you can document why.')}</Text> : null}
    {phases.map(p => <ListSection key={p.id}>
      <ListRow title={p.title} subtitle={p.goal} subtitleLines={0} />
      {p.tasks?.map(task => <ListRow key={task.id} title={task.title} subtitleLines={0} subtitle={[
        task.brief, task.dependsOn?.length ? tr('After') + ' ' + task.dependsOn.map(id => p.tasks?.find(x => x.id === id)?.title).join(', ') : '',
        task.writes?.join(', '),
      ].filter(Boolean).join('\n')} />)}
      {p.criteria?.map(c => <ListRow key={c.id} title={tr(criterionState(p, c))} subtitle={c.description} subtitleLines={0} />)}
    </ListSection>)}
    {d.options?.map(option => <Button key={option} label={option} onPress={() => setAnswer(option)} />)}
    {cap !== 'mandatoryCap' ? <TeamInput path={team.run.projectPath} label={tr('Reply')} value={answer} change={v => setAnswer(v.slice(0, 4000))} disabled={busy}>
      {(blocked, files, clear) => {
        const send = (action: DecisionAction) => void act({ kind: 'steer', team, payload: {
          kind: 'answer', id: d.id, revision: d.revision, answer, action, attachments: files,
        } }, clear)
        const approval = d.kind === 'plan' || d.kind === 'closure'
        return <>
          {approval && !mandatory ? <Button variant="primary" disabled={blocked || d.kind === 'closure' && (!phases[0] || !!closureHolds(team.run, phases[0], true).length)} label={tr(d.kind === 'plan' ? team.run.status === 'paused' ? 'Approve plan' : 'Approve and start' : 'Sign off')} onPress={() => send('approve')} /> : null}
          {!cap ? <Button disabled={blocked || !answer.trim()} label={tr(approval ? 'Request changes' : 'Send reply')} onPress={() => send(approval ? 'changes' : 'answer')} /> : null}
          {phase && !mandatory ? <Button disabled={blocked || !answer.trim()} label={tr('Accept with reason')} onPress={() => send('accept')} /> : null}
          {!cap && d.kind !== 'publication' ? <Button variant="ghost" disabled={blocked || !answer.trim()} label={tr('Ask for clarification')} onPress={() => send('clarify')} /> : null}
        </>
      }}
    </TeamInput> : null}
  </>
}

function TeamModel({ agent, path, model, change }: { agent: CliAgentId; path: string; model: string; change: (m: string) => void }) {
  const [open, show] = useState(false)
  const tr = useStrings()
  const catalog = useAgentModels(agent, path, model, open)
  return <>
    <ListRow title={tr('Model')} detail={catalog.label} onPress={() => show(true)} />
    <OptionSheet title={AGENTS[agent].name} visible={open} value={model}
      options={catalog.models.map(m => ({ value: m.id, label: m.label }))}
      onChange={change} onClose={() => show(false)} />
  </>
}

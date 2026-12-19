import { useStrings } from '@/state/strings'
import { OptionSheet } from '@/screens/OptionSheet'
import { useAgentModels } from '@/agents/models'
import { startPolling } from '@/screens/livePoll'
import { useState, useCallback, useRef } from 'react'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { AGENTS, type CliAgentId } from '~/types/chat'
import { newOrchestration, newPersona, titleOf } from '~/utils/orchestration'
import { backend } from '@/remote'
import type { TeamAction, TeamRun } from '@/remote/teams'
import { useThreads } from '@/state/threads'
import { envOf, syncEnv } from '@/remote/chatSync'
import { ScreenScroll } from '@/screens/Screen'
import { messageOf, projectName } from '@/screens/names'
import { Banner, Button, ButtonRow, RipenessDot, ListRow, ListSection, Segmented, Text, TextField } from '@/ui'

const options = (['claude', 'codex', 'opencode'] as const).map(value => ({ value, label: value === 'claude' ? 'Claude' : AGENTS[value].name }))

export default function Team() {
  const { path = '', id } = useLocalSearchParams<{ path: string; id?: string }>()
  const tr = useStrings()
  const router = useRouter()
  const version = useRef(0)
  const [selected, select] = useState(id)
  const [runs, setRuns] = useState<TeamRun[]>([])
  const [goal, setGoal] = useState('')
  const [note, setNote] = useState('')
  const [members, setMembers] = useState<{ agent: CliAgentId; model: string }[]>([
    { agent: 'codex', model: 'default' }, { agent: 'claude', model: 'default' }, { agent: 'codex', model: 'default' },
  ])
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState('')
  const threads = useThreads(s => s.threads)
  const current = runs.find(t => t.run.id === selected)
  const run = current?.run
  const load = useCallback(async () => {
    const request = ++version.current
    const list = await backend.teamRuns(path)
    if (version.current !== request) return
    setRuns(list)
    const at = envOf(path)
    if (at) await syncEnv(at)
  }, [path])
  useFocusEffect(useCallback(() => {
    return startPolling(() => load().catch(e => setError(messageOf(e))), 8000, { immediate: true })
  }, [load]))
  const act = async (action: TeamAction) => {
    if (busy) return
    if (['start', 'resume', 'stop'].includes(action.kind) && confirm !== action.kind) return setConfirm(action.kind)
    setBusy(true)
    setError('')
    setConfirm('')
    try {
      await backend.teamAction(path, action)
      if (action.kind === 'start') { select(action.run.id); setGoal('') }
      if (action.kind === 'steer') setNote('')
      await load()
    } catch (e) { setError(messageOf(e)) }
    finally { setBusy(false) }
  }
  const start = () => {
    const draft = newOrchestration(path, members[0]!)
    draft.goal = goal.trim()
    draft.settings.where = 'environment'
    draft.settings.commit = false
    draft.personas.push(newPersona('worker', members[1]!, 'builder'), newPersona('reviewer', members[2]!, 'code-quality'))
    void act({ kind: 'start', run: draft })
  }
  const back = () => { select(undefined); setConfirm(''); setNote('') }
  return <ScreenScroll>
    <Stack.Screen options={{ title: tr('Orchestrator') }} />
    <Text variant="label">{projectName(path)}{backend.real ? '' : ' · ' + tr('Simulated')}</Text>
    {error ? <Banner tone="error" message={error} /> : null}
    {selected ? <Button variant="ghost" label={tr('All runs')} onPress={back} /> : null}
    {current && run ? <>
      <Text variant="title">{titleOf(run)}</Text>
      <Text>{tr(run.status)}{run.phases.length
        ? ' · ' + run.phases.filter(p => p.status === 'done' || p.skipped).length + '/' + run.phases.length + ' ' + tr('Phases complete')
        : run.status === 'running' ? ' · ' + tr('Planning') : ''}</Text>
      {run.note ? <Banner message={run.note} /> : null}
      {current.driver === 'environment' && run.status === 'running' ? <>
        <ButtonRow>
          <Button label={tr('Pause')} disabled={busy} onPress={() => void act({ kind: 'pause', team: current })} />
          <Button label={tr(confirm === 'stop' ? 'Confirm stop' : 'Stop')} variant="danger" disabled={busy} onPress={() => void act({ kind: 'stop', team: current })} />
        </ButtonRow>
        <TextField label={tr('Instruction to the team')} multiline maxLength={4000} value={note} onChangeText={v => { setNote(v); setConfirm('') }} />
        <Button label={tr('Steer now')} disabled={busy || !note.trim()} onPress={() => void act({ kind: 'steer', team: current, text: note })} />
      </> : run.settings.where === 'environment' && ['draft', 'failed', 'paused'].includes(run.status) ? <>
        <Banner message={tr('Resuming uses agent quota and full auto permissions in this environment.')} />
        <Button disabled={busy} label={tr(confirm === 'resume' ? 'Confirm resume' : 'Resume')} onPress={() => void act({ kind: 'resume', team: current })} />
      </> : run.status === 'running' ? <Text>{tr('Controlled by another computer')}</Text> : null}
      {run.summary ? <Text>{run.summary}</Text> : null}
      <ListSection title={tr('Team')}>
        {run.personas.map(p => {
          const chat = run.chats[p.id]
          const member = chat ? threads[chat] : undefined
          return <ListRow key={p.id} leading={member ? <RipenessDot status={member.status} /> : undefined} title={p.name} subtitle={AGENTS[p.agent]?.name + ' · ' + p.model}
            detail={member && tr(member.status)} onPress={chat && threads[chat] ? () => router.push({ pathname: '/chat/[id]', params: { id: chat } }) : undefined} />
        })}
      </ListSection>
      {run.phases.map(p => <ListSection key={p.id} title={p.title}>
        <ListRow title={tr(p.status)} subtitle={p.summary || p.goal} subtitleLines={4} />
        {p.tasks?.map(task => <ListRow key={task.id} title={task.title} subtitle={task.report} detail={tr(task.status)} />)}
      </ListSection>)}
    </> : selected ? <Text>{tr('Waiting for the shared run…')}</Text> : <>
      {runs.length ? <ListSection title={tr('Runs')}>{runs.map(({ run: r }) => <ListRow key={r.id} title={titleOf(r)} detail={tr(r.status)} onPress={() => { setConfirm(''); select(r.id) }} />)}</ListSection> : null}
      <TextField label={tr('New team goal')} multiline value={goal} maxLength={20000} onChangeText={v => { setGoal(v); setConfirm('') }} />
      {members.map(({ agent, model }, index) => {
        const role = ['Lead', 'Builder', 'Reviewer'][index]!
        const change = (a: CliAgentId, m: string) => {
          setConfirm('')
          setMembers(members.map((member, i) => i === index ? { agent: a, model: m } : member))
        }
        return <ListSection title={tr(role)} key={role}>
          <Segmented label={tr(role)} options={options} value={agent} onChange={a => change(a, 'default')} />
          <TeamModel agent={agent} path={path} model={model} change={m => change(agent, m)} />
        </ListSection>
      })}
      <Banner message={tr('Full auto. The team can edit files and run commands without asking. It spends agent quota and continues when you close Mango. Automatic commits are off.')} />
      <Button variant="primary" label={tr(confirm === 'start' ? 'Confirm full auto' : 'Start team')} loading={busy}
        disabled={!goal.trim() || members.some(m => !/^[a-zA-Z0-9][a-zA-Z0-9_./:+-]{0,127}$/.test(m.model))} onPress={start} />
    </>}
  </ScreenScroll>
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

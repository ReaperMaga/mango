import { useCallback, useEffect, useState } from 'react'
import { Stack, useRouter, type Href } from 'expo-router'
import { AGENTS } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import { patchRun } from '~/utils/runDraft'
import { recordId } from '~/utils/runWorkflow'
import { useT, type Key } from '@/i18n'
import { backend } from '@/remote'
import { isOwner } from '@/remote/shell'
import { putAway } from '@/remote/teams'
import { prepareTeam } from '@/remote/teamWorkflow'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { messageOf, OFFLINE, projectName } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { TeamInput } from '@/screens/TeamInput'
import { useNetwork } from '@/state/network'
import { keyOfText } from '@/i18n/ofText'
import { useTeamRuns } from '@/state/teamRuns'
import { Banner, Button, haptic, ListRow, ListSection, Sheet, SHEET_GONE, Text } from '@/ui'
import { useRunDrafts } from './draft'
import { RunSettingsRows } from './RunSettingsRows'
import { finishedRuns, startFacts, startRecord, startStops, type StartFact, type Stop } from './start'
import { memberPage, TeamRows } from './TeamRows'
import { useSetupFacts } from './useSetupFacts'
import { useTeamWords } from './useTeamWords'

const GOAL_MAX = 20_000

const FACTS: Record<StartFact, Key> = {
  fullAuto: 'm.setup.fullAuto',
  atWork: 'm.setup.atWork',
  planFirst: 'm.setup.willShowPlan',
  reviewerJoins: 'm.setup.reviewerJoins',
  commits: 'm.setup.willCommit',
  commitYourself: 'm.setup.commitYourself',
  issues: 'm.setup.willIssue',
  pushPhases: 'm.setup.willPush',
  pushCurrent: 'm.setup.willPushCurrent',
  pushYourself: 'm.setup.pushYourself',
  pulls: 'm.setup.willPull',
  merges: 'm.setup.willMerge',
  nothingLeaves: 'm.setup.nothingLeaves',
}

/** Tells the page whether the goal field is busy: recording, or a file still on its way. */
function Blocked({ is, tell }: { is: boolean; tell: (is: boolean) => void }) {
  useEffect(() => { tell(is) }, [is, tell])
  return null
}

/** Setting up a run in a project's environment (the desktop's `OrchestratorSetup`): the goal, the team, how it works, and Start. */
export function SetupPage({ path }: { path: string }) {
  const tr = useT()
  const router = useRouter()
  const { personaName } = useTeamWords(path)
  const offline = useNetwork(st => st.online === false)
  const facts = useSetupFacts(path)
  const { draft, env, at, installed } = facts
  const [blocked, setBlocked] = useState(false)
  const [tried, setTried] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  /** Counts up to put the keyboard in the goal. */
  const [focus, setFocus] = useState(0)
  const change = useCallback((edit: (copy: Orchestration) => unknown) => useRunDrafts.getState().edit(path, edit), [path])
  const title = <Stack.Screen options={{ title: tr('orchestrator.name') }} />
  if (!draft) return <ScreenScroll>{title}</ScreenScroll>

  const { run } = draft
  const stops = startStops(draft, facts)
  const shown = stops.filter(s => !(s.kind === 'problem' && (s.code === 'no-goal' ? !tried : s.code === 'environment-checking' && (facts.error || offline))))
  const noGoal = stops.some(s => s.kind === 'problem' && s.code === 'no-goal')
  const held = stops.some(s => !(s.kind === 'problem' && s.code === 'no-goal'))
  const who = (id: string) => run.personas.find(p => p.id === id)

  const press = () => {
    setTried(true)
    setError(null)
    if (noGoal) haptic('warning')
    else setAsking(true)
  }
  const start = async () => {
    if (busy) return
    setBusy(true)
    const record = startRecord(draft)
    try {
      await prepareTeam(record, draft.pulls, p => backend.ghRepo(p))
      await backend.teamAction(path, { kind: 'start', run: record })
    } catch (e) {
      const text = messageOf(e)
      const key = keyOfText(text)
      // It may have been saved there before it failed: that run is then the one to go on with, and this draft another.
      const list = await backend.teamRuns(path).catch(() => null)
      if (list) useTeamRuns.getState().save(list)
      if (list?.some(r => r.run.id === record.id)) change((copy) => { copy.id = recordId('run') })
      setError(key ? tr(key) : text)
      setBusy(false)
      setAsking(false)
      return
    }
    // The project shows one run: the finished ones make room for it. One that cannot be written now stays where it is.
    for (const team of finishedRuns(facts.runs, path)) void backend.teamAction(path, { kind: 'change', team, change: putAway() }).catch(() => {})
    setAsking(false)
    setTimeout(() => {
      useRunDrafts.getState().drop(path)
      router.replace({ pathname: '/team', params: { path, id: record.id } })
    }, SHEET_GONE)
  }

  const row = (stop: Stop): { title: string; to?: Href; onPress?: () => void } => {
    switch (stop.kind) {
      case 'run': return { title: tr('m.setup.openExisting'), to: { pathname: '/team', params: { path, id: stop.id } } }
      case 'install':
      case 'signIn': return {
        title: tr(stop.kind === 'install' ? 'orchestrator.where.check.cliMissing' : 'setupUI.signIn', { agent: AGENTS[stop.agent].name }),
        to: env && at ? { pathname: '/settings/agent', params: { agent: stop.agent, env: env.id, instance: at.instance } } : undefined,
      }
      case 'planLead': return { title: tr('setupUI.planCodex'), to: memberPage(run, who(stop.persona)!) }
      case 'github': return { title: tr('m.setup.connectGithub') }
      case 'problem': {
        const problem = tr(`orchestrator.problems.${stop.code}`)
        const p = stop.persona ? who(stop.persona) : undefined
        if (p) return { title: tr('orchestrator.problems.persona', { name: personaName(p), problem }), to: memberPage(run, p) }
        // Node and gh are among the tools of an environment, on its page; who only joined one cannot install them.
        const tools = (stop.code === 'environment-node' || stop.code === 'environment-gh') && env && at && isOwner(env)
        return {
          title: problem,
          to: !tools ? undefined : env.joined
            ? { pathname: '/env/[id]', params: { id: env.id } }
            : { pathname: '/env/[id]/[instance]', params: { id: env.id, instance: at.instance } },
          onPress: stop.code === 'no-goal' ? () => setFocus(n => n + 1) : undefined,
        }
      }
    }
  }

  return (
    <ScreenScroll>
      {title}
      {offline ? <Banner title={OFFLINE.title} message={OFFLINE.message} /> : null}
      <Text variant="headline" accessibilityRole="header">{tr('teamUI.set.ask', { project: projectName(path) })}</Text>
      <TeamInput
        key={focus}
        path={path}
        label={tr('orchestrator.setup.goal')}
        placeholder={tr('teamUI.set.goal')}
        labelHidden
        autoFocus={focus > 0}
        value={run.goal}
        change={goal => change(copy => patchRun(copy, { goal: goal.slice(0, GOAL_MAX) }))}
        saved={run.goalAttachments}
        onSaved={goalAttachments => change(copy => patchRun(copy, { goalAttachments }))}
        disabled={busy}
      >
        {is => <Blocked is={is} tell={setBlocked} />}
      </TeamInput>
      <TeamRows run={run} onChange={change} edit={id => router.push({ pathname: '/team-member', params: { path, id } })} installed={installed} />
      <RunSettingsRows
        run={run}
        onChange={change}
        repo={facts.repo}
        git={facts.git}
        pulls={draft.pulls}
        onPulls={on => useRunDrafts.getState().setPulls(path, on)}
        installed={installed}
      />
      {shown.length
        ? (
            <ListSection title={tr('m.setup.before')}>
              {shown.map((stop) => {
                const { title, to, onPress } = row(stop)
                return <ListRow key={JSON.stringify(stop)} title={title} titleLines={4} onPress={to ? () => router.push(to) : onPress} />
              })}
            </ListSection>
          )
        : null}
      {facts.error && !offline
        ? <Banner tone="error" message={facts.error} action={<Button size="sm" label={tr('common.actions.retry')} onPress={() => void facts.retry()} />} />
        : null}
      {error ? <Banner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      <Button
        variant="primary"
        block
        label={tr(run.settings.planFirst && !run.settings.unattended ? 'setupUI.create' : 'orchestrator.setup.start')}
        disabled={held || blocked || busy || offline}
        onPress={press}
      />
      <Sheet visible={asking} onClose={() => { if (!busy) setAsking(false) }} title={tr('orchestrator.name')}>
        <ConfirmBox
          title={tr('m.setup.startAsk')}
          message={startFacts(draft).map(f => tr(FACTS[f])).join('\n\n')}
          keepLabel={tr('common.actions.cancel')}
          actionLabel={tr('orchestrator.setup.start')}
          danger={false}
          busy={busy}
          onKeep={() => setAsking(false)}
          onConfirm={() => void start()}
        />
      </Sheet>
    </ScreenScroll>
  )
}

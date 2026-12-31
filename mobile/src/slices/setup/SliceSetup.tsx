import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Stack, useRouter, type Href } from 'expo-router'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import { LIMITS } from '~/slices/contract'
import { branchFrom, validBranch } from '~/slices/view'
import { AGENTS, type Attachment } from '~/types/chat'
import type { Choice } from '~/types/slices'
import { cachedCatalog, useAgentModels } from '@/agents/models'
import { isOwner } from '@/remote/shell'
import { questionText } from '@/run/problem'
import { ChoiceRow } from '@/runSetup/RunSettingsRows'
import { useRunDrafts } from '@/runSetup/draft'
import { RunPicker } from '@/runSetup/RunPicker'
import { installedIn } from '@/runSetup/installed'
import { messageOf, OFFLINE, projectName } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { TeamInput } from '@/screens/TeamInput'
import { useNetwork } from '@/state/network'
import { usePrefs } from '@/state/prefs'
import { newChatDefaults } from '@/state/prefsModel'
import { space, useTheme } from '@/theme'
import { AgentIcon, Banner, Button, haptic, icon, ListRow, ListSection, Sheet, Text, TextField, ToggleRow } from '@/ui'
import { doSlices, putFinishedAway, readRuns } from '../sync'
import { useRules } from '../useRules'
import { useSliceWords } from '../words'
import { EMPTY_DRAFT, runFrom, settingsOf, useSliceDrafts, type SliceDraft } from './draft'
import { obstacles, type Obstacle } from './obstacles'
import { useFacts } from './useFacts'

/** Tells the page whether the goal's field is busy: recording, or a file still on its way. */
function Blocked({ is, tell }: { is: boolean; tell: (is: boolean) => void }) {
  useEffect(() => { tell(is) }, [is, tell])
  return null
}

/** The goal and what it is built with, then Plan: nothing is built before the plan was read, unless the person wants it so. */
export function SliceSetup({ path }: { path: string }) {
  const router = useRouter()
  const words = useSliceWords(path)
  const { t } = words
  const offline = useNetwork(st => st.online === false)
  const facts = useFacts(path)
  const { git, check, auth, last } = facts
  const ready = useSliceDrafts(st => st.ready)
  const oldReady = useRunDrafts(st => st.ready)
  const saved = useSliceDrafts(st => st.drafts[path])
  const draft = saved ?? EMPTY_DRAFT
  const [blocked, setBlocked] = useState(false)
  const [tried, setTried] = useState(false)
  const [focus, setFocus] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const edit = (change: Partial<SliceDraft>) => useSliceDrafts.getState().edit(path, change)

  // A goal somebody had begun to write in the setup there was before goes on here.
  useEffect(() => {
    if (!ready || !oldReady) return
    const old = useRunDrafts.getState().drafts[path]?.run
    if (!old) return
    if (!useSliceDrafts.getState().drafts[path]?.goal.trim() && (old.goal.trim() || old.goalAttachments?.length)) {
      useSliceDrafts.getState().edit(path, { goal: old.goal, attachments: old.goalAttachments ?? [] })
    }
    useRunDrafts.getState().drop(path)
  }, [ready, oldReady, path])

  /* ---------- what it is built with ---------- */
  const installed = useMemo(() => installedIn(check), [check])
  const usable = useMemo(
    () => (installed ?? []).filter(agent => !auth || auth.some(a => a.agent === agent && a.loggedIn)),
    [installed, auth],
  )
  const picked = usePrefs(st => st.defaultAgent)
  const chatDefaults = usePrefs(st => st.chatDefaults)
  const agent = picked ?? usable[0] ?? installed?.[0] ?? 'claude'
  const { models } = useAgentModels(agent, path, 'default', true)
  const usual = useMemo((): Choice => {
    const { model, effort } = newChatDefaults({ chatDefaults }, agent, models)
    return { agent, model, effort: effort ?? null }
  }, [chatDefaults, agent, models])
  const settings = settingsOf(draft, { builder: usual, agents: usable, models: a => cachedCatalog(a, path).models, last })
  const stops = obstacles(settings, { open: facts.open, git, check, auth })
  const noGoal = !draft.goal.trim()

  const start = async () => {
    setTried(true)
    setError('')
    if (noGoal) {
      haptic('warning')
      setFocus(n => n + 1)
      return
    }
    setBusy(true)
    const id = `o-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
    try {
      await doSlices(path, { kind: 'start', run: runFrom(id, path, draft, settings, last, Date.now()) })
    } catch (e) {
      setError(messageOf(e))
      setBusy(false)
      // It may have been saved there before it failed: the row above then leads to it.
      void readRuns(path).catch(() => {})
      return
    }
    putFinishedAway(path, id)
    useSliceDrafts.getState().drop(path)
    router.replace({ pathname: '/team', params: { path, id } })
  }

  /* ---------- what stands in the way ---------- */
  const { env, instance } = facts
  const way = (o: Obstacle): { title: string; solve?: string; go?: () => void } => {
    const to = (href: Href) => () => router.push(href)
    switch (o.kind) {
      case 'run': return { title: t('m.setup.openExisting'), go: to({ pathname: '/team', params: { path, id: o.id } }) }
      case 'no-git': return { title: t('slices.problem.no-git'), solve: t('m.slices.noGit'), go: to({ pathname: '/workspace', params: { path, tool: 'terminal' } }) }
      case 'empty': case 'busy': return { title: t(`slices.problem.${o.kind}`), solve: t(`slices.solve.${o.kind}`), go: to({ pathname: '/changes', params: { path } }) }
      case 'detached': return { title: t('slices.problem.detached'), solve: t('slices.solve.detached'), go: () => edit({ branch: '' }) }
      case 'branch': return { title: t('slices.setup.branchBad') }
      case 'install': case 'signIn': return {
        title: t(o.kind === 'install' ? 'orchestrator.where.check.cliMissing' : 'setupUI.signIn', { agent: AGENTS[o.agent].name }),
        go: env && instance ? to({ pathname: '/settings/agent', params: { agent: o.agent, env: env.id, instance } }) : undefined,
      }
      case 'provider': return { title: t('m.slices.provider', { agent: AGENTS[o.agent].name }) }
      // Node is among the tools of an environment, on its page; who only joined one cannot install it.
      case 'node': return {
        title: t('orchestrator.problems.environment-node'),
        go: !env || !instance || !isOwner(env) ? undefined
          : to(env.joined ? { pathname: '/env/[id]', params: { id: env.id } } : { pathname: '/env/[id]/[instance]', params: { id: env.id, instance } }),
      }
    }
  }

  return (
    <ScreenScroll>
      <Stack.Screen options={{ title: t('orchestrator.name') }} />
      {offline ? <Banner title={OFFLINE.title} message={OFFLINE.message} /> : null}
      <View style={{ gap: space[1] }}>
        <Text variant="headline" accessibilityRole="header">{t('slices.setup.title')}</Text>
        <Text variant="caption" tone="subtle">{projectName(path)}</Text>
      </View>
      <TeamInput
        key={focus}
        path={path}
        label={t('slices.setup.title')}
        placeholder={t('slices.say.goal')}
        labelHidden
        autoFocus={focus > 0}
        value={draft.goal}
        change={goal => edit({ goal: goal.slice(0, LIMITS.words) })}
        saved={draft.attachments}
        onSaved={(attachments: Attachment[]) => edit({ attachments })}
        disabled={busy}
      >
        {is => <Blocked is={is} tell={setBlocked} />}
      </TeamInput>
      {tried && noGoal ? <Text variant="caption" tone="error" accessibilityLiveRegion="polite">{t('slices.setup.noGoal')}</Text> : null}

      <ListSection>
        <Who title={t('slices.setup.builder')} says={words.full(settings.builder, AGENTS[settings.builder.agent].name)} choice={settings.builder}>
          <RunPicker path={path} value={settings.builder} onChange={builder => edit({ builder })} installed={installed} />
        </Who>
        <Who title={t('slices.side.reviews')} says={words.full(settings.reviewer, AGENTS[settings.reviewer.agent].name)} choice={settings.reviewer}>
          <RunPicker path={path} value={settings.reviewer} onChange={reviewer => edit({ reviewer })} installed={installed} />
        </Who>
        <ChoiceRow
          title={t('slices.setup.intoLabel')}
          value={draft.branch === null ? 'here' : 'new'}
          under
          options={[
            { value: 'here', label: git ? git.branch ?? t('m.git.detached') : t('m.tools.reading'), hint: t('slices.setup.current') },
            { value: 'new', label: draft.branch === null ? t('slices.setup.newBranch') : settings.newBranch!, hint: t('slices.setup.newBranchHint') },
          ]}
          onChange={v => edit({ branch: v === 'new' ? draft.branch ?? '' : null })}
        />
        {draft.branch === null
          ? null
          : (
              <View style={{ paddingBottom: space[3] }}>
                <TextField
                  label={t('slices.setup.branchTitle')}
                  mono
                  value={draft.branch}
                  placeholder={branchFrom(draft.goal)}
                  onChangeText={branch => edit({ branch })}
                  error={validBranch(settings.newBranch!) ? null : t('slices.setup.branchBad')}
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                />
              </View>
            )}
        <ChoiceRow
          title={t('slices.setup.atOnceLabel')}
          value={String(settings.atOnce)}
          options={Array.from({ length: LIMITS.atOnce }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }))}
          onChange={n => edit({ atOnce: Number(n) })}
        />
        <ToggleRow title={t('slices.setup.askFirst')} subtitle={t('slices.setup.askFirstHint')} value={settings.askFirst} onChange={askFirst => edit({ askFirst })} />
        <Rules path={path} />
      </ListSection>

      {stops.length
        ? (
            <ListSection title={t('m.setup.before')} tint>
              {stops.map((o) => {
                const { title, solve, go } = way(o)
                return <ListRow key={JSON.stringify(o)} title={title} titleLines={0} subtitle={solve} accessory={go ? undefined : 'none'} onPress={go} />
              })}
            </ListSection>
          )
        : null}
      {facts.error && !offline
        ? <Banner tone="error" message={questionText(facts.error, t)} action={<Button size="sm" label={t('common.actions.retry')} onPress={() => void facts.retry()} />} />
        : null}
      {error ? <Banner tone="error" message={questionText(error, t)} onDismiss={() => setError('')} /> : null}
      <View style={{ gap: space[2] }}>
        <Button variant="primary" block label={t('slices.setup.plan')} loading={busy} disabled={stops.length > 0 || blocked || offline || !ready} onPress={() => { void start() }} />
        {git?.dirty ? <Text variant="caption" tone="muted">{t('slices.setup.dirty', { n: git.dirty }, git.dirty)}</Text> : null}
        <Text variant="caption" tone="subtle">{t('slices.setup.remote')}</Text>
      </View>
    </ScreenScroll>
  )
}

/** What every review of this project follows, in a sheet of its own. */
function Rules({ path }: { path: string }) {
  const { t } = useSliceWords(path)
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  const rules = useRules({ path, open, close })
  return (
    <>
      <ListRow title={t('slices.rules.title')} onPress={() => setOpen(true)} />
      <Sheet visible={open} onClose={close} title={t('slices.rules.title')} action={rules.action}>{rules.body}</Sheet>
    </>
  )
}

/** Who does a part of the work; pressed, its agent, model and effort can be changed in place. */
function Who({ title, says, choice, children }: { title: string; says: string; choice: Choice; children: ReactNode }) {
  const theme = useTheme()
  const [open, setOpen] = useState(false)
  const Fold = open ? ChevronDown : ChevronRight
  return (
    <View>
      <ListRow
        title={title}
        subtitle={says}
        subtitleLines={2}
        leading={<AgentIcon agent={choice.agent} size={icon.size} color={theme.colors.fgSubtle} />}
        accessory="none"
        expanded={open}
        opens={false}
        trailing={<Fold size={icon.size} strokeWidth={icon.stroke} color={theme.colors.fgSubtle} />}
        onPress={() => setOpen(!open)}
      />
      {open ? <View style={{ gap: space[3], paddingBottom: space[4] }}>{children}</View> : null}
    </View>
  )
}

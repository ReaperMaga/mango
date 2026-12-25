import { useCallback, useEffect, useMemo, useState } from 'react'
import { View } from 'react-native'
import { ArrowLeft, Box, FolderGit2, GitBranch, ShieldCheck } from 'lucide-react-native'
import type { PermissionMode } from '~/agents/types'
import { AGENTS, type AgentId } from '~/types/chat'
import { envPath, parseEnvPath } from '~/utils/envPath'
import { modelLabel, useAgentModels } from '@/agents/models'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { AgentIcon, Banner, Button, FolderIcon, icon, IconButton, ListRow, ListSection, Sheet, Spinner, Status, Text, TextField, ToggleRow, haptic } from '@/ui'
import { backend } from '@/remote'
import { AGENT_HOME, validInstanceDir } from '@/remote/shell'
import { projectsKey, useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { missingModel, MODES, modeForProject, newChatDefaults, PHONE_AGENTS } from '@/state/prefsModel'
import { MODELS_WAIT_MS, useThreads } from '@/state/threads'
import { messageOf, placeOf, projectName } from './names'
import { OptionSheet } from './OptionSheet'
import { knownProjects, placesOf, type Place } from './places'
import { runLine } from './settings/ModelDefaults'

type Step = 'project' | 'folder' | 'agent'

export interface NewChatSheetProps {
  visible: boolean
  onClose: () => void
  /** The new chat's id: open it. */
  onCreated: (id: string) => void
  /** Start in this project (the agent is all that's left to pick). */
  path?: string
  /** Offer only this environment's projects (and with `instance`, only that instance's). */
  envId?: string
  instance?: string
}

/**
 * Starting a chat from anywhere: pick the project (every project of every environment on this
 * phone, recently used first, or any folder in an instance), then the agent among those installed
 * there, for a git repository whether the chat gets a worktree of its own, and its permissions.
 * Opened from a project, it skips straight to the agent.
 */
export function NewChatSheet({ visible, onClose, onCreated, path: fixed, envId, instance }: NewChatSheetProps) {
  const tr = useT()
  const s = useStyles()
  const allEnvs = useEnvs(st => st.envs)
  const instances = useEnvs(st => st.instances)
  const scanned = useEnvs(st => st.projects)
  const threads = useThreads(st => st.threads)
  const [step, setStep] = useState<Step>('project')
  const [path, setPath] = useState<string | null>(null)
  const [loading, setLoading] = useState(false)
  /** Asked again by "Try again". */
  const [attempt, setAttempt] = useState(0)

  const envs = useMemo(() => (envId ? allEnvs.filter(e => e.id === envId) : allEnvs), [allEnvs, envId])
  const places = useMemo(() => placesOf(envs, instances).filter(p => !instance || p.instance === instance), [envs, instances, instance])
  const projects = useMemo(() => knownProjects(places, scanned, threads), [places, scanned, threads])
  const several = envs.length > 1 || places.length > 1

  useEffect(() => {
    if (!visible) return
    setPath(fixed ?? null)
    setStep(fixed ? 'agent' : 'project')
  }, [visible, fixed])

  useEffect(() => {
    if (!visible || fixed) return
    // Fill in what this phone hasn't read yet: a server's instances, an instance's projects.
    const st = useEnvs.getState()
    const work: Promise<unknown>[] = []
    for (const e of envs) {
      if (e.joined) {
        if (!st.projects[`${e.id}/${e.joined.instance}`]) work.push(st.refreshProjects(e.id, e.joined.instance).catch(() => {}))
      } else if (attempt || !st.instances[e.id]) {
        work.push(st.refresh(e.id))
      }
    }
    if (!work.length) return
    let alive = true
    setLoading(true)
    void Promise.all(work).finally(() => { if (alive) setLoading(false) })
    return () => { alive = false }
  }, [visible, fixed, envs, attempt])

  const pick = (p: string) => { setPath(p); setStep('agent') }
  const back = !fixed && step !== 'project'
    ? <IconButton icon={ArrowLeft} label={tr('common.actions.back')} onPress={() => setStep('project')} />
    : undefined

  return (
    <Sheet visible={visible} onClose={onClose} title={tr(step === 'folder' ? 'm.tools.otherFolder' : 'shell.chat.new')} action={back}>
      {step === 'project'
        ? (
            !places.length
              ? loading
                ? <Loading label={tr('m.tools.readingEnvs')} />
                : (
                    <Banner
                      title={tr('m.tools.nowhere')}
                      message={tr(envs.length ? 'm.tools.nothingRuns' : 'm.tools.joinFirst')}
                      action={envs.length ? <Button label={tr('common.actions.retry')} size="sm" onPress={() => setAttempt(n => n + 1)} /> : undefined}
                    />
                  )
              : (
                  <>
                    {projects.length
                      ? (
                          <ListSection title={tr('m.tools.project')}>
                            {projects.map(p => (
                              <ListRow
                                key={p.path}
                                title={p.name}
                                subtitle={several ? placeOf(p.path, allEnvs.find(e => e.id === p.envId) ?? null) : undefined}
                                leading={<FolderIcon />}
                                onPress={() => pick(p.path)}
                              />
                            ))}
                          </ListSection>
                        )
                      : loading ? <Loading label={tr('m.tools.readingProjects')} /> : null}
                    <ListSection footer={projects.length || loading ? undefined : tr('m.tools.noRepos')}>
                      <ListRow title={tr('m.tools.pickFolder')} leading={<FolderIcon line />} onPress={() => setStep('folder')} />
                    </ListSection>
                  </>
                )
          )
        : step === 'folder'
          ? <View style={s.form}><FolderStep places={places} several={several} onPick={pick} /></View>
          : path
            ? <AgentStep key={path} path={path} onCreated={onCreated} />
            : null}
    </Sheet>
  )
}

function Loading({ label }: { label: string }) {
  const s = useStyles()
  return <View style={s.loading}><Status label={label} tone="busy" /></View>
}

/** Any folder in an instance, typed: the desktop opens folders that aren't repositories too. */
function FolderStep({ places, several, onPick }: { places: Place[]; several: boolean; onPick: (path: string) => void }) {
  const tr = useT()
  const [at, setAt] = useState(0)
  const [dir, setDir] = useState(`${AGENT_HOME}/`)
  const [error, setError] = useState<string | null>(null)
  const place = places[Math.min(at, places.length - 1)]

  const go = () => {
    if (!place) return
    const folder = dir.trim().replace(/\/+$/, '') || '/'
    try {
      validInstanceDir(folder)
    } catch (e) {
      setError(!folder.startsWith('/') ? tr('project.absolutePath') : folder.split('/').includes('..') ? tr('project.dotDot') : messageOf(e))
      return
    }
    onPick(envPath({ hostId: place.env.id, instance: place.instance, dir: folder }))
  }

  return (
    <>
      {several
        ? (
            <ListSection title={tr('project.where')}>
              {places.map((p, i) => (
                <ListRow
                  key={`${p.env.id}/${p.instance}`}
                  title={p.env.joined ? p.env.name : tr('envs.place.where', { instance: p.instance, host: p.env.name })}
                  role="radio"
                  checked={i === at}
                  accessory={i === at ? 'check' : 'none'}
                  onPress={() => { haptic('select'); setAt(i) }}
                />
              ))}
            </ListSection>
          )
        : null}
      <TextField
        label={tr('project.folder')}
        value={dir}
        onChangeText={(v) => { setDir(v); setError(null) }}
        mono
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus
        returnKeyType="next"
        onSubmitEditing={go}
        error={error}
        hint={tr('m.tools.folderHint')}
      />
      <Button label={tr('m.tools.continue')} variant="primary" block onPress={go} disabled={!place} />
    </>
  )
}

/**
 * What the chat starts with, then one button: the agent (those installed in the project's environment,
 * the one from Settings chosen) with the model and effort it will use, its branch or a new worktree (the desktop's "New chat in a
 * worktree": its own folder and branch, made when the first message goes), and its permissions.
 */
function AgentStep({ path, onCreated }: { path: string; onCreated: (id: string) => void }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const [installed, setInstalled] = useState<AgentId[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [inWorktree, setInWorktree] = useState(false)
  const loc = parseEnvPath(path)
  const envId = loc?.hostId
  const env = useEnvs(st => st.envs.find(e => e.id === envId) ?? null)
  const [git, setGit] = useState<{ repo: boolean; branch: string | null } | null>(null)
  // The scan finds only git repositories, so a project from it is one before git has answered.
  const scanned = useEnvs(st => (loc ? st.projects[projectsKey(loc.hostId, loc.instance)]?.find(p => p.path === path) : undefined))
  const repo = git ? git.repo : !!scanned
  const branch = git ? git.branch : scanned?.branch ?? null

  useEffect(() => {
    let alive = true
    backend.gitState(path).then(g => { if (alive) setGit(g) }, () => {})
    return () => { alive = false }
  }, [path])

  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const at = parseEnvPath(path)
    if (!at || !env) return
    let alive = true
    setError(null)
    setInstalled(null)
    backend.agentsInstalled(env, at.instance).then(
      (list) => { if (alive) setInstalled(list) },
      (e) => { if (alive) setError(messageOf(e)) },
    )
    return () => { alive = false }
  }, [path, env, attempt])

  const defaultAgent = usePrefs(st => st.defaultAgent)
  const defaultMode = usePrefs(st => modeForProject(st, path))
  const [ownMode, setMode] = useState<PermissionMode | null>(null)
  const mode = ownMode ?? defaultMode
  const [pickingMode, setPickingMode] = useState(false)
  const [picked, setPicked] = useState<AgentId | null>(null)
  // The agent set in Settings comes first.
  const agents = [...PHONE_AGENTS].sort((a, b) => Number(b === defaultAgent) - Number(a === defaultAgent))
  const agent = picked ?? agents.find(a => installed?.includes(a)) ?? null
  // What the store will start it with, from the same list: the environment's, read again when it is old.
  const chatDefaults = usePrefs(st => st.chatDefaults)
  const catalog = useAgentModels(agent ?? 'claude', agent ? path : null, 'default', true)
  const run = agent ? newChatDefaults({ chatDefaults }, agent, catalog.models) : null
  const missing = agent ? missingModel({ chatDefaults }, agent, catalog.models) : null
  const [waited, setWaited] = useState(false)
  // Only the list can say whether the chosen model runs here. A list that does not come never holds up the chat.
  const reading = !!missing && !!catalog.loading && !waited
  useEffect(() => {
    if (!missing || !catalog.loading) return
    setWaited(false)
    const timer = setTimeout(() => setWaited(true), MODELS_WAIT_MS)
    return () => clearTimeout(timer)
  }, [agent, missing, catalog.loading])
  const closeModes = useCallback(() => setPickingMode(false), [])

  if (!env) return <Banner tone="error" title={tr('m.tools.envGone')} message={tr('m.tools.envGoneHint')} />

  return (
    <>
      <ListSection>
        <ListRow title={projectName(path)} detail={placeOf(path, env)} leading={<FolderIcon />} />
      </ListSection>
      {error
        ? (
            <Banner
              tone="error"
              title={tr('m.settings.agentsUnchecked')}
              message={error}
              action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => setAttempt(n => n + 1)} />}
              style={s.apart}
            />
          )
        : !installed
            ? <Loading label={tr('m.settings.checkingAgents')} />
            : !agent
                ? <Banner title={tr('m.tools.noAgents')} message={tr('m.tools.noAgentsHint')} style={s.apart} />
                : (
                    <ListSection title={tr('chat.message.agent')}>
                      {agents.map((a) => {
                        const ok = installed.includes(a)
                        return (
                          <ListRow
                            key={a}
                            title={AGENTS[a].name}
                            leading={<AgentIcon agent={a} size={icon.size} color={t.colors.fgSubtle} />}
                            detail={ok ? undefined : tr('chat.run.notInstalled')}
                            role="radio"
                            checked={a === agent}
                            accessory={a === agent ? 'check' : 'none'}
                            disabled={!ok}
                            onPress={() => { haptic('select'); setPicked(a) }}
                          />
                        )
                      })}
                    </ListSection>
                  )}
      {agent && run && !error
        ? (
            <ListSection footer={missing && !reading ? tr('m.settings.notOffered', { model: modelLabel(missing), agent: AGENTS[agent].name }) : tr('m.tools.modelLater')}>
              <ListRow
                title={tr('settings.projects.model')}
                leading={<Box {...gray} />}
                detail={reading ? undefined : runLine(catalog.models.find(m => m.id === run.model)?.label ?? modelLabel(run.model), run.effort, tr)}
                trailing={reading ? <Spinner size={16} label={tr('m.composer.readingModels')} /> : undefined}
              />
            </ListSection>
          )
        : null}
      <ListSection>
        {repo && branch && !inWorktree
          ? (
              <ListRow
                title={tr('releases.fact.branch')}
                leading={<GitBranch {...gray} />}
                trailing={<Text variant="mono" tone="subtle" numberOfLines={1} ellipsizeMode="middle" style={s.shrink}>{branch}</Text>}
              />
            )
          : null}
        {repo
          ? (
              <ToggleRow
                title={tr('chat.pane.inWorktree', { term: tr('chat.terms.worktree') })}
                subtitle={inWorktree ? tr('chat.pane.inWorktreeHint') : undefined}
                leading={<FolderGit2 {...gray} />}
                value={inWorktree}
                onChange={setInWorktree}
              />
            )
          : null}
        <ListRow title={tr('chat.run.permissions')} leading={<ShieldCheck {...gray} />} detail={tr(`general.modes.${mode}.label`)} onPress={() => setPickingMode(true)} />
      </ListSection>
      <Button
        label={tr('m.tools.startChat')}
        variant="primary"
        block
        disabled={!agent || !!error}
        loading={reading}
        style={s.start}
        onPress={() => { if (agent) onCreated(useThreads.getState().create({ projectPath: path, agent, mode, inWorktree: inWorktree && repo }).id) }}
      />
      <OptionSheet<PermissionMode>
        visible={pickingMode}
        title={tr('chat.run.permissions')}
        options={MODES.map(m => ({ value: m, label: tr(`general.modes.${m}.label`), hint: tr(`general.modes.${m}.hint`) }))}
        value={mode}
        onChange={setMode}
        onClose={closeModes}
      />
    </>
  )
}

const useStyles = makeStyles(() => ({
  form: { gap: space[4] },
  loading: { paddingVertical: space[6], alignItems: 'center' },
  apart: { marginVertical: space[3] },
  start: { marginTop: space[4] },
  shrink: { flexShrink: 1 },
}))

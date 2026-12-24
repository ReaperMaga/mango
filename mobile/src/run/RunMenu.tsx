import { useEffect, useState, type ComponentType } from 'react'
import { Linking, View } from 'react-native'
import {
  Archive, ChevronsDownUp, ChevronsUpDown, CircleDot, History, PenLine, Pencil, Plus, SlidersHorizontal, Square, Target, Users, type LucideProps,
} from 'lucide-react-native'
import { titleOf } from '~/utils/orchestration'
import { patchRun } from '~/utils/runDraft'
import { teamLink } from '@/remote/teamWorkflow'
import { putAway, type TeamAction } from '@/remote/teams'
import { useT, type Key } from '@/i18n'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { runTitle } from '@/screens/ProjectTree'
import { space, useTheme } from '@/theme'
import { Banner, Button, ButtonRow, haptic, icon, ListRow, ListSection, Sheet, SHEET_GONE, TextField } from '@/ui'
import { menuEntries, type Entry, type EntryId } from './menu/entries'
import { GoalSheet } from './menu/GoalSheet'
import { useMenuNav } from './menu/useMenuNav'
import { useRunNav, type RunPartProps } from './nav'
import { problemText } from './problem'
import { setRunView, useRunView } from './view'

const ROWS: Record<EntryId, { label: Key; icon: ComponentType<LucideProps> }> = {
  goal: { label: 'teamUI.menu.goal', icon: Pencil },
  readGoal: { label: 'orchestrator.overview.goal', icon: Target },
  team: { label: 'orchestrator.overview.team', icon: Users },
  settings: { label: 'teamUI.menu.settings', icon: SlidersHorizontal },
  name: { label: 'teamUI.menu.name', icon: PenLine },
  issue: { label: 'orchestrator.overview.issue', icon: CircleDot },
  unfold: { label: 'teamUI.menu.unfold', icon: ChevronsUpDown },
  fold: { label: 'teamUI.menu.fold', icon: ChevronsDownUp },
  new: { label: 'orchestrator.overview.newRun', icon: Plus },
  earlier: { label: 'teamUI.menu.earlier', icon: History },
  stop: { label: 'teamUI.menu.stop', icon: Square },
  archive: { label: 'orchestrator.overview.archive', icon: Archive },
}
const HINTS: Record<NonNullable<Entry['hint']>, Key> = {
  pauseToChange: 'teamUI.menu.settingsHint',
  pauseFirst: 'm.runMenu.pauseFirst',
  shelves: 'orchestrator.overview.newRunHint',
}

/** What else there is to do with a run (the menu of the desktop's `OrchestratorRun.vue`), and the goal's sheet, which opens from it and from the page. */
export function RunMenu({ data, team: state }: RunPartProps) {
  const { run, steps, path, team } = data
  const t = useT()
  const theme = useTheme()
  const nav = useRunNav(path, run.id)
  const go = useMenuNav(path, run.id)
  const { sheet, folds } = useRunView(run.id)
  const [mode, setMode] = useState<'rows' | 'name' | 'stop' | 'archive'>('rows')
  const [name, setName] = useState('')
  const [failed, setFailed] = useState(false)
  const open = sheet === 'menu'
  useEffect(() => { if (open) { setMode('rows'); setFailed(false) } }, [open])
  // The settings are a page: their choices open sheets of their own.
  useEffect(() => {
    if (sheet !== 'settings') return
    setRunView(run.id, { sheet: '' })
    go.settings()
  }, [sheet, run.id, go])

  const close = () => setRunView(run.id, { sheet: '' })
  const then = (next: () => void) => { close(); setTimeout(next, SHEET_GONE) }
  const act = async (action: TeamAction, done: () => void) => {
    setFailed(false)
    if (await state.act(action)) done()
    else {
      setFailed(true)
      setMode(now => (now === 'name' ? now : 'rows'))
      haptic('warning')
      void state.reload()
    }
  }
  const archive = (done: () => void) => void act({ kind: 'change', team, change: putAway() }, done)
  const rename = () => {
    const title = name.trim()
    if (title === run.title) { close(); return }
    void act({ kind: 'change', team, change: copy => patchRun(copy, { title }) }, close)
  }

  const phases = steps.phases.filter(p => p.layers.length)
  const foldAll = (unfold: boolean) => setRunView(run.id, { sheet: '', look: 'graph', folds: Object.fromEntries(phases.map(p => [p.id, unfold])) })
  const others = state.teams.filter(x => x.run.id !== run.id)
  const earlier = others.filter(x => x.run.archived).length
  const issue = run.tracker?.issue && teamLink(run, 'issues', run.tracker.issue.number)

  const press: Record<EntryId, () => void> = {
    goal: () => then(() => setRunView(run.id, { sheet: 'goal' })),
    readGoal: () => then(() => setRunView(run.id, { sheet: 'goal' })),
    team: () => then(nav.people),
    settings: () => then(go.settings),
    name: () => { setName(run.title); setFailed(false); setMode('name') },
    issue: () => then(() => { if (issue) Linking.openURL(issue).catch(() => {}) }),
    unfold: () => foldAll(true),
    fold: () => foldAll(false),
    // The project shows one run: one that is not over is put away before another takes its place, a finished one when that starts.
    new: () => (data.mine && run.status !== 'done' ? archive(() => then(nav.setup)) : then(nav.setup)),
    earlier: () => then(go.earlier),
    stop: () => { setFailed(false); setMode('stop') },
    archive: () => { setFailed(false); setMode('archive') },
  }
  const row = ({ id, hint, disabled }: Entry) => {
    const { label, icon: Icon } = ROWS[id]
    return (
      <ListRow
        key={id}
        title={t(label, id === 'issue' ? { n: run.tracker!.issue!.number } : undefined)}
        titleLines={2}
        subtitle={hint && t(HINTS[hint])}
        subtitleLines={3}
        leading={<Icon size={icon.size} strokeWidth={icon.stroke} color={theme.colors.fgSubtle} />}
        detail={id === 'earlier' && earlier ? String(earlier) : undefined}
        destructive={id === 'stop'}
        accessory="none"
        disabled={disabled || state.busy}
        onPress={press[id]}
      />
    )
  }
  const problem = failed && state.error ? <Banner tone="error" message={problemText(state.error, t)} /> : null

  return (
    <>
      <Sheet visible={open} onClose={close} title={mode === 'name' ? t('teamUI.menu.name') : mode === 'rows' ? t('teamUI.more') : runTitle(run, t)}>
        {mode === 'stop'
          ? (
              <ConfirmBox
                title={t('orchestrator.overview.stopConfirm')}
                message={t('orchestrator.overview.stopHint')}
                keepLabel={t('common.actions.cancel')}
                actionLabel={t('teamUI.menu.stop')}
                busy={state.busy}
                onKeep={() => setMode('rows')}
                onConfirm={() => void act({ kind: 'stop', team }, close)}
              />
            )
          : mode === 'archive'
            ? (
                <ConfirmBox
                  title={t('m.runMenu.archiveAsk')}
                  message={t('m.runMenu.archiveHint')}
                  keepLabel={t('common.actions.cancel')}
                  actionLabel={t('orchestrator.overview.archive')}
                  danger={false}
                  busy={state.busy}
                  onKeep={() => setMode('rows')}
                  onConfirm={() => archive(close)}
                />
              )
            : mode === 'name'
              ? (
                  <View style={{ gap: space[4] }}>
                    {problem}
                    <TextField
                      label={t('setupUI.name')}
                      placeholder={titleOf({ title: '', goal: run.goal }) || t('orchestrator.untitled')}
                      value={name}
                      onChangeText={setName}
                      maxLength={200}
                      autoFocus
                      returnKeyType="done"
                      onSubmitEditing={rename}
                    />
                    <ButtonRow style={{ justifyContent: 'flex-end' }}>
                      <Button variant="ghost" label={t('common.actions.cancel')} disabled={state.busy} onPress={() => setMode('rows')} />
                      <Button variant="primary" label={t('runUI.save')} loading={state.busy} onPress={rename} />
                    </ButtonRow>
                  </View>
                )
              : (
                  <>
                    {problem ? <View style={{ paddingBottom: space[3] }}>{problem}</View> : null}
                    {menuEntries(data, folds, others.length > 0).map(group => <ListSection key={group[0]!.id}>{group.map(row)}</ListSection>)}
                  </>
                )}
      </Sheet>
      <GoalSheet data={data} team={state} />
    </>
  )
}

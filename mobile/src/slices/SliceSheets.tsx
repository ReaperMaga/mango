import { useRef } from 'react'
import { useRouter } from 'expo-router'
import { landedOn } from '~/slices/view'
import { useRunNav } from '@/run/nav'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { useSliceRuns } from '@/state/sliceRuns'
import { useTeamRuns } from '@/state/teamRuns'
import { ListRow, ListSection, Sheet, Text } from '@/ui'
import { StepMenu } from './StepMenu'
import { useRules } from './useRules'
import type { SliceSheet, SliceView } from './useSliceView'

/** What floats over a page of a run: one sheet, so that a question can follow a choice in its place. */
export function SliceSheets({ v }: { v: SliceView }) {
  const { t } = v.words
  // What it says stays while it slides away.
  const last = useRef<SliceSheet | null>(null)
  if (v.sheet) last.current = v.sheet
  const shown = last.current
  const close = () => v.setSheet(null)
  const rules = useRules({ path: v.path, open: v.sheet?.kind === 'rules', close })
  const title = !shown ? '' : shown.kind === 'output' ? shown.title
    : shown.kind === 'rules' ? t('slices.rules.title')
    : shown.kind === 'remove' ? t(shown.of === 'check' ? 'slices.mustBeTrue' : 'slices.slices')
    : shown.kind === 'more' ? v.run.slices.find(x => x.id === v.step)?.title ?? t('slices.mustBeTrue') : v.run.title || t('slices.untitled')
  return (
    <Sheet visible={!!v.sheet} onClose={close} title={title} action={shown?.kind === 'rules' ? rules.action : undefined}>
      {shown?.kind === 'rules' ? rules.body : shown ? <Content v={v} sheet={shown} close={close} /> : null}
    </Sheet>
  )
}

function Content({ v, sheet, close }: { v: SliceView; sheet: Exclude<SliceSheet, { kind: 'rules' }>; close: () => void }) {
  const { t, ask } = v.words
  const router = useRouter()
  switch (sheet.kind) {
    case 'menu': return <Menu v={v} close={close} />
    case 'more': return <StepMenu v={v} />
    case 'output': return <Text variant="mono" tone="muted" selectable>{sheet.text || t('slices.side.noOutput')}</Text>
    case 'remove': return (
      <ConfirmBox
        title={t('slices.edit.removeSure')}
        message={sheet.text}
        keepLabel={t('common.actions.cancel')}
        actionLabel={t('slices.edit.remove')}
        onKeep={close}
        // Its page is about nothing then.
        onConfirm={() => { void v.act({ kind: 'edit', edit: { what: sheet.of === 'check' ? 'remove-check' : 'remove-slice', id: sheet.id } }).then((gone) => { if (gone && router.canGoBack()) router.back() }) }}
      />
    )
    case 'switch': return (
      <ConfirmBox
        title={t('slices.ask.switchTitle', { branch: sheet.branch })}
        message={t('slices.ask.switch', { branch: sheet.branch })}
        keepLabel={t('common.actions.cancel')}
        actionLabel={t('slices.ask.switchDo')}
        danger={false}
        onKeep={close}
        onConfirm={() => { void v.switchAndPull(sheet.branch) }}
      />
    )
    case 'ask': {
      const said = ask(sheet.does.ask!)
      return (
        <ConfirmBox
          title={said.title}
          message={said.body}
          keepLabel={t('common.actions.cancel')}
          actionLabel={said.label}
          danger={said.danger}
          onKeep={close}
          onConfirm={() => { void v.act(sheet.does.action) }}
        />
      )
    }
  }
}

/** What there is to do with the whole run, each only while it applies. */
function Menu({ v, close }: { v: SliceView; close: () => void }) {
  const { run, path } = v
  const { t } = v.words
  const nav = useRunNav(path, run.id)
  const others = Object.values(useSliceRuns(s => s.runs)).some(x => x.run.projectPath === path && x.run.id !== run.id)
  const old = Object.values(useTeamRuns(s => s.runs)).some(x => x.run.projectPath === path)
  const then = (go: () => void) => () => { close(); go() }
  const chat = v.chat('plan')
  // A run that waits is with its coordinator too: stopping it is how to be done with it.
  const goes = v.team.held && (run.status === 'running' || run.status === 'waiting') && (!v.busy || v.busy === 'pausing')
  const fresh = !v.team.held && !run.archived
  return (
    <>
      <ListSection>
        {run.events.length ? <ListRow title={t('slices.menu.happened')} accessory="none" onPress={then(() => v.open('events'))} /> : null}
        <ListRow title={t('slices.menu.whole')} accessory="none" onPress={then(() => v.open('run'))} />
        <ListRow title={t('slices.rules.open')} accessory="none" onPress={() => v.setSheet({ kind: 'rules' })} />
        {chat ? <ListRow title={t('slices.plannerChat')} accessory="none" onPress={then(chat)} /> : null}
        {run.settings.newBranch && landedOn(run) ? <ListRow title={t('slices.pull')} accessory="none" disabled={v.sending} onPress={() => { void v.pull() }} /> : null}
        {others || old ? <ListRow title={t('slices.earlier')} accessory="none" onPress={then(nav.earlier)} /> : null}
      </ListSection>
      {goes || fresh
        ? (
            <ListSection>
              {/* It says what it does, and going on takes it back: no question on top of that. */}
              {goes ? <ListRow title={t('slices.stop')} subtitle={t('slices.stopHint')} subtitleLines={3} accessory="none" disabled={v.sending} onPress={() => { void v.tell({ kind: 'stop', team: v.team }) }} /> : null}
              {fresh ? <ListRow title={t('slices.newGoal')} accessory="none" disabled={v.sending} onPress={() => v.newGoal()} /> : null}
            </ListSection>
          )
        : null}
    </>
  )
}

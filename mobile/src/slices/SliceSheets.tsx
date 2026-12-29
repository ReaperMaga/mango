import { useRef } from 'react'
import type { Button } from '~/slices/view'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { useRunNav } from '@/run/nav'
import { useSliceRuns } from '@/state/sliceRuns'
import { useTeamRuns } from '@/state/teamRuns'
import { ListRow, ListSection, Sheet, Text } from '@/ui'
import { PlanLine } from './SlicePlan'
import type { SliceSheet, SliceView } from './useSliceView'

/** What floats over a page of a run: one sheet, so that a question can follow a choice in its place. */
export function SliceSheets({ v }: { v: SliceView }) {
  const { t } = v.words
  // What it says stays while it slides away.
  const last = useRef<SliceSheet | null>(null)
  if (v.sheet) last.current = v.sheet
  const shown = last.current
  const close = () => v.setSheet(null)
  const title = !shown ? '' : shown.kind === 'more' || shown.kind === 'output' ? shown.title
    : shown.kind === 'remove' ? t(shown.of === 'check' ? 'slices.mustBeTrue' : 'slices.slices')
    : shown.kind === 'line' ? shown.of === 'check' ? t('slices.mustBeTrue') : v.run.slices.find(s => s.id === shown.id)?.title ?? t('slices.slices') : v.run.title || t('slices.untitled')
  return (
    <Sheet visible={!!v.sheet} onClose={close} title={title}>
      {shown ? <Content v={v} sheet={shown} close={close} /> : null}
    </Sheet>
  )
}

function Content({ v, sheet, close }: { v: SliceView; sheet: SliceSheet; close: () => void }) {
  const { t, ask } = v.words
  switch (sheet.kind) {
    case 'menu': return <Menu v={v} close={close} />
    case 'more': return <ListSection>{sheet.buttons.map(b => <Choice key={b.label} v={v} button={b} />)}</ListSection>
    case 'line': return <PlanLine v={v} of={sheet.of} id={sheet.id} />
    case 'output': return <Text variant="mono" tone="muted" selectable>{sheet.text || t('slices.side.noOutput')}</Text>
    case 'remove': return (
      <ConfirmBox
        title={t('slices.edit.removeSure')}
        message={sheet.text}
        keepLabel={t('common.actions.cancel')}
        actionLabel={t('slices.edit.remove')}
        onKeep={() => v.setSheet({ kind: 'line', of: sheet.of, id: sheet.id })}
        onConfirm={() => { void v.act({ kind: 'edit', edit: { what: sheet.of === 'check' ? 'remove-check' : 'remove-slice', id: sheet.id } }) }}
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

function Choice({ v, button: b }: { v: SliceView; button: Button }) {
  return <ListRow title={v.words.button(b)} destructive={b.label === 'drop' || b.label === 'undo'} accessory="none" disabled={v.sending && b.does.do === 'act'} onPress={() => v.go(b.does)} />
}

/** What there is to do with the whole run, beside its next step. */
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
  return (
    <>
      {goes
        ? (
            <ListSection>
              {run.status === 'running' && !v.busy ? <ListRow title={t('slices.pause')} subtitle={t('slices.pauseHint')} subtitleLines={3} accessory="none" disabled={v.sending} onPress={() => { void v.tell({ kind: 'pause', team: v.team }) }} /> : null}
              {/* It says what it does, and Resume takes it back: no question on top of that. */}
              <ListRow title={t('slices.stop')} subtitle={t('slices.stopHint')} subtitleLines={3} accessory="none" disabled={v.sending} onPress={() => { void v.tell({ kind: 'stop', team: v.team }) }} />
            </ListSection>
          )
        : null}
      <ListSection>
        {run.archived && v.next === 'pull' ? <ListRow title={t('slices.pull')} accessory="none" disabled={v.sending} onPress={() => { void v.pull() }} /> : null}
        <ListRow title={t('slices.side.run')} accessory="none" onPress={then(() => v.open('run'))} />
        {chat ? <ListRow title={t('slices.plannerChat')} accessory="none" onPress={then(chat)} /> : null}
        {others || old ? <ListRow title={t('slices.earlier')} accessory="none" onPress={then(nav.earlier)} /> : null}
      </ListSection>
      {!v.team.held && !run.archived && v.next !== 'new'
        ? <ListSection><ListRow title={t('slices.newGoal')} accessory="none" disabled={v.sending} onPress={() => v.newGoal()} /></ListSection>
        : null}
    </>
  )
}

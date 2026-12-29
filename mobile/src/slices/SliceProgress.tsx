import { useState } from 'react'
import { plain } from '~/slices/words'
import { checkRows, eventRows, rowsOf, sliceButtons } from '~/slices/view'
import { ListRow, ListSection, RipenessDot } from '@/ui'
import { SliceRowView, TONES } from './parts'
import type { SliceView } from './useSliceView'

/** The slices while they are built and after, in the plan's order whatever they are at. */
export function SliceList({ v }: { v: SliceView }) {
  const { run } = v
  const { t } = v.words
  const rows = rowsOf(run)
  if (!rows.length) return null
  return (
    <ListSection title={t('slices.slices')}>
      {rows.map((row) => {
        const buttons = sliceButtons(run, run.slices.find(s => s.id === row.id)!).filter(b => b.does.do !== 'chat' || v.chat(b.does.who))
        return <SliceRowView key={row.id} v={v} row={row} onMore={buttons.length ? () => v.setSheet({ kind: 'more', title: row.title, buttons }) : undefined} />
      })}
    </ListSection>
  )
}

/** What must be true, with what stands behind it. `long`: with the command that proves it, once the run is about it. */
export function SliceChecks({ v, long = false }: { v: SliceView; long?: boolean }) {
  const { t, proof } = v.words
  const rows = checkRows(v.run)
  if (!rows.length) return null
  return (
    <ListSection title={t('slices.mustBeTrue')}>
      {rows.map(c => (
        <ListRow
          key={c.id}
          title={c.text}
          titleLines={0}
          // Not proven yet is what the empty mark says, while everything is still being built.
          subtitle={long || c.proof.code !== 'open' ? plain(proof(c, v.now, long)) : undefined}
          subtitleLines={3}
          subtitleTone={c.proof.code === 'accepted' ? 'waiting' : TONES[c.dot]}
          leading={<RipenessDot status={c.dot} />}
          accessory="none"
          accessibilityHint={t('m.slices.opens')}
          onPress={() => v.open(`check:${c.id}`)}
        />
      ))}
    </ListSection>
  )
}

const MOST = 100
/** What happened, newest first. Folded, its heading is all: most people never need more. */
export function SliceEvents({ v }: { v: SliceView }) {
  const [open, setOpen] = useState(false)
  const { t, event, ago } = v.words
  const rows = eventRows(v.run)
  if (!rows.length) return null
  return (
    <ListSection title={t('slices.happened')} folded={!open} onToggleFold={() => setOpen(!open)}>
      {open ? rows.slice(0, MOST).map((e, i) => <ListRow key={i} title={event(e)} titleTone="muted" titleLines={2} detail={ago(e.at, v.now)} />) : null}
    </ListSection>
  )
}

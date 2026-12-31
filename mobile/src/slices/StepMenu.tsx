import { sliceDetail } from '~/slices/detail'
import { isReworking, stageOf, type Button } from '~/slices/view'
import { ListRow, ListSection } from '@/ui'
import type { SliceView } from './useSliceView'

const checkOn = (step: string | null) => (step?.startsWith('check:') ? step.slice(6) : null)

/** What can be done with the slice or the check a page is about, beside what its box asks. Null: nothing now. */
export function stepOffers({ run, step }: SliceView): { buttons: Button[]; remove: boolean } | null {
  const check = checkOn(step)
  const d = check === null ? sliceDetail(run, step ?? undefined) : null
  if (!d && !run.checks.some(c => c.id === check)) return null
  // A plan that waits is only a plan: a line of it is taken out, nothing is left out.
  const plan = stageOf(run) === 'plan'
  const remove = plan && !run.archived && !isReworking(run)
  // Its chats have rows of their own on the page.
  const buttons = plan || !d ? [] : d.buttons.filter(b => b.does.do === 'act')
  return remove || buttons.length ? { buttons, remove } : null
}

export function StepMenu({ v }: { v: SliceView }) {
  const { step, run, words } = v
  const offers = stepOffers(v)
  if (!offers || step === null) return null
  const check = checkOn(step)
  const text = check === null ? run.slices.find(x => x.id === step)?.title : run.checks.find(c => c.id === check)?.text
  return (
    <ListSection>
      {offers.buttons.map(b => (
        <ListRow key={b.label} title={words.button(b)} destructive={b.label === 'drop' || b.label === 'undo'} accessory="none" disabled={v.sending} onPress={() => v.go(b.does)} />
      ))}
      {offers.remove
        ? (
            <ListRow
              title={words.t('slices.edit.remove')}
              subtitle={words.t('m.slices.leaveOutHint')}
              destructive
              accessory="none"
              disabled={v.sending}
              onPress={() => v.setSheet({ kind: 'remove', of: check === null ? 'slice' : 'check', id: check ?? step, text: text ?? '' })}
            />
          )
        : null}
    </ListSection>
  )
}

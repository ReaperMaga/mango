import { View } from 'react-native'
import { isLoud, isReworking, rowsOf, stageOf, underOf, workOf } from '~/slices/view'
import { plain } from '~/slices/words'
import { ListRow, ListSection, RipenessDot } from '@/ui'
import { SliceRowView } from './parts'
import type { SliceView } from './useSliceView'

/** The slices in the plan's order, whatever they are at, and what goes on that is no slice's at their end. */
export function SliceList({ v }: { v: SliceView }) {
  const { run, words, now } = v
  const rows = rowsOf(run)
  const work = workOf(run)
  if (!rows.length && !work) return null
  const plan = stageOf(run) === 'plan'
  const says = work && words.work(work, now)
  const chat = work && v.chat(work.code === 'last' ? 'last' : 'plan')
  return (
    <ListSection>
      {/* A plan that is being changed is read quieter until the next one is there. */}
      <View style={{ opacity: plan && isReworking(run) ? 0.6 : 1 }}>
        {rows.map(row => <SliceRowView key={row.id} v={v} row={row} under={underOf(run, row)} loud={isLoud(run, row)} isNew={plan && !!run.plan?.changed?.slices.includes(row.id)} />)}
      </View>
      {says
        ? (
            <ListRow
              title={says.title}
              titleLines={0}
              subtitle={plain(says.said) || undefined}
              subtitleLines={2}
              leading={<RipenessDot status="running" />}
              accessory="none"
              accessibilityHint={chat ? words.t('slices.planning.open') : undefined}
              onPress={chat || undefined}
            />
          )
        : null}
    </ListSection>
  )
}

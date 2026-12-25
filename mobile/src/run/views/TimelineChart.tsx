import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { coveredMs, type RunTimeline } from '~/utils/runTimeline'
import { formatDuration } from '@/chat/time'
import { makeStyles, space } from '@/theme'
import { DRAWN, edge, height, Text } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import type { PhoneRunWords } from '../words'
import { axisTicks, drawn, memberRows, phaseMark, share } from './time'

/** A phase as the chart marks it; `n` is its number in the run. */
export interface MarkedPhase { id: string; n: number; title: string; from: number; ms: number }

/**
 * The run's time from left to right, a line for each member with its name over it. Bars are too narrow for a finger, so
 * the whole line is one button that lists its steps. What decided the length is brighter and taller; what runs now has
 * the status color, and the list says both in words.
 */
export function TimelineChart({ line, phases, words, onPerson, onUnfit }: {
  line: RunTimeline
  phases: readonly MarkedPhase[]
  words: PhoneRunWords
  onPerson: (id: string) => void
  /** Some phase had no room for its name. */
  onUnfit: (unfit: boolean) => void
}) {
  const { t } = words
  const s = useStyles()
  const growth = useTextGrowth()
  const [width, setWidth] = useState(0)
  const { from, total } = line.range
  const measure = (w: number) => {
    setWidth(w)
    onUnfit(phases.some(p => phaseMark(p, total, w, growth) !== p.title))
  }
  // The axis is as wide as the marks, but there in a run without phases too.
  const [axis, setAxis] = useState(0)
  const time = (part: number) => (part ? formatDuration(total * part) : t('teamUI.time.start'))
  return (
    <View>
      {phases.length
        ? (
            <View style={[s.marks, { height: MARK * growth }]} onLayout={e => measure(e.nativeEvent.layout.width)} {...DRAWN}>
              {phases.map(p => (
                <View key={p.id} style={[s.mark, { left: share(p.from, total), width: share(Math.min(p.ms, total - p.from), total) }]}>
                  <Text variant="caption" tone="subtle" numberOfLines={1}>{phaseMark(p, total, width, growth)}</Text>
                </View>
              ))}
            </View>
          )
        : null}
      {line.people.map((id) => {
        const bars = line.bars.filter(b => b.who === id)
        const steps = memberRows(bars)
        const counted = steps.filter(x => x.step && line.critical.has(x.step.id)).length
        const worked = formatDuration(coveredMs(bars))
        const name = words.who(id)
        return (
          <Pressable
            key={id}
            onPress={() => onPerson(id)}
            accessibilityRole="button"
            accessibilityLabel={[
              t('m.runViews.worked', { name, n: steps.length, time: worked }, steps.length),
              !counted ? '' : line.basis === 'durations' ? t('m.runViews.workedCounted', { n: counted }, counted) : t('m.runViews.workedLikely', { n: counted }, counted),
              steps.some(x => x.step?.state === 'run') ? t('graphUI.times.running') : '',
            ].filter(Boolean).join(', ')}
            accessibilityHint={t('m.runViews.showsSteps')}
            style={s.person}
          >
            {({ pressed }) => (
              <>
                {pressed ? <View style={s.fill} /> : null}
                <View style={s.head}>
                  <Text variant="bodySm" numberOfLines={growth > 1.15 ? 2 : 1} style={s.name}>{name}</Text>
                  <Text variant="caption" tone="subtle" tabular>{worked}</Text>
                </View>
                <View style={s.track}>
                  {phases.map(p => <View key={p.id} style={[s.edge, { left: share(p.from, total) }]} />)}
                  {drawn(bars, line.critical).map(b => (
                    <View
                      key={b.key}
                      style={[
                        s.bar,
                        b.step && line.critical.has(b.step.id) && s.counted,
                        b.step?.state === 'run' && s.running,
                        { left: share(b.from - from, total), width: share(b.ms, total) },
                      ]}
                    />
                  ))}
                </View>
              </>
            )}
          </Pressable>
        )
      })}
      <View style={[s.axis, { height: MARK * growth }]} onLayout={e => setAxis(e.nativeEvent.layout.width)} {...DRAWN}>
        {axisTicks(time, axis, growth).map(f => (
          <Text
            key={f}
            variant="caption"
            tone="subtle"
            tabular
            numberOfLines={1}
            style={[s.tick, { width: TICK * growth }, f === 0 ? s.first : f === 1 ? s.last : { left: `${f * 100}%`, marginLeft: -TICK * growth / 2 }]}
          >
            {time(f)}
          </Text>
        ))}
      </View>
    </View>
  )
}

const MARK = 20
const TRACK = 20
const TALL = 16
const SHORT = 8
const TICK = 88
const useStyles = makeStyles(t => ({
  marks: { flexDirection: 'row' },
  mark: { position: 'absolute', overflow: 'hidden' },
  person: { minHeight: height.row2, justifyContent: 'center', gap: 2, marginHorizontal: -edge.start, paddingHorizontal: edge.start, paddingVertical: space[1] },
  fill: { position: 'absolute', top: 0, bottom: 0, left: edge.fill, right: edge.fill, borderRadius: t.radius.sm, borderCurve: 'continuous', backgroundColor: t.colors.bgHover },
  head: { flexDirection: 'row', alignItems: 'baseline', gap: space[2] },
  name: { flex: 1, minWidth: 0 },
  track: { height: TRACK },
  edge: { position: 'absolute', top: 0, bottom: 0, width: 1, backgroundColor: t.colors.line },
  bar: {
    position: 'absolute',
    top: (TRACK - SHORT) / 2,
    height: SHORT,
    minWidth: 3,
    borderRadius: 2,
    borderRightWidth: 1,
    borderRightColor: t.colors.bgCanvas,
    backgroundColor: t.colors.lineStrong,
  },
  counted: { top: (TRACK - TALL) / 2, height: TALL, backgroundColor: t.colors.fgSubtle },
  running: { backgroundColor: t.colors.ripeRunning },
  axis: { marginTop: space[1] },
  tick: { position: 'absolute', textAlign: 'center' },
  first: { left: 0, textAlign: 'left' },
  last: { right: 0, textAlign: 'right' },
}))

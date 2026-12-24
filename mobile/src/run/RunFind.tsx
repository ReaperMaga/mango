import { useEffect, useMemo, useRef, useState } from 'react'
import { Keyboard, ScrollView, View, type ScrollViewInstance } from 'react-native'
import { ChevronDown, ChevronUp, X } from 'lucide-react-native'
import { phaseStepId } from '~/utils/runSteps'
import { makeStyles, space } from '@/theme'
import { edge, height, IconButton, line, ListRow, ListSection, RipenessDot, SearchField, Text } from '@/ui'
import type { RunPartProps } from './nav'
import { revealStep, setRunView, useRunView } from './view'
import { useFocusBack } from './views/focusBack'
import { hitsOf } from './views/hits'
import { stepDot, useRunWords } from './words'

/** Typing goes on: the steps move once it rests for a moment, not with every letter. */
const REST = 250

/**
 * Find in a run (the desktop's `OrchestratorFind.vue`): steps, phases, people, findings and questions in the words shown,
 * so nothing masked can be found. The hits are listed under the field; the one it is at is marked in the steps below.
 */
export function RunFind({ data }: RunPartProps) {
  const s = useStyles()
  const { run, steps } = data
  const words = useRunWords(data)
  const { t } = words
  const query = useRunView(run.id).find ?? ''
  const [now, setNow] = useState<string>()
  const hits = useMemo(() => hitsOf(data, query, words.textOf), [data, query, t]) // eslint-disable-line react-hooks/exhaustive-deps
  const at = Math.max(0, hits.findIndex(h => h.id === now))
  useFocusBack()

  const list = useRef<ScrollViewInstance>(null)
  const tall = useRef(new Map<string, number>())
  const show = (id: string | undefined) => {
    setNow(id)
    if (!id) return
    revealStep(run.id, id)
    // From the rows' heights: a browser does not tell when a row only moves.
    const over = hits.slice(0, hits.findIndex(h => h.id === id)).reduce((y, h) => y + (tall.current.get(h.id) ?? height.row2), 0)
    list.current?.scrollTo({ y: Math.max(0, over - space[4]), animated: false })
  }
  // New words go to the first hit; a run that goes on meanwhile leaves the view where it is.
  const asked = useRef(query)
  useEffect(() => {
    if (asked.current === query) return
    const timer = setTimeout(() => {
      asked.current = query
      show(hits[0]?.id)
    }, REST)
    return () => clearTimeout(timer)
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps
  const step = (by: number) => show(hits[(at + by + hits.length) % hits.length]?.id)
  const count = !query.trim() ? '' : hits.length ? t('chat.pane.matchOf', { at: at + 1, total: hits.length }) : t('chat.pane.noMatches')

  return (
    <View accessibilityRole="search">
      <View style={s.bar}>
        <SearchField autoFocus label={t('teamUI.find')} value={query} onChangeText={find => setRunView(run.id, { find })} style={s.field} />
        <IconButton icon={ChevronUp} label={t('m.runViews.prevHit')} disabled={!hits.length} onPress={() => step(-1)} />
        <IconButton icon={ChevronDown} label={t('m.runViews.nextHit')} disabled={!hits.length} onPress={() => step(1)} />
        <IconButton icon={X} label={t('m.runViews.closeFind')} onPress={() => setRunView(run.id, { find: null })} />
      </View>
      {count ? <Text variant="caption" tone="subtle" tabular accessibilityLiveRegion="polite" style={s.count}>{count}</Text> : null}
      {hits.length
        ? (
            <ScrollView ref={list} style={s.list} keyboardShouldPersistTaps="handled" accessibilityLabel={t('m.runViews.hits')}>
              <ListSection line={false}>
                {hits.map((h, i) => {
                  const found = steps.all.get(h.id)
                  const phase = steps.phases.find(p => phaseStepId(p.id) === h.id)
                  if (!found && !phase) return null
                  const where = words.phaseName(steps.phases.find(p => p.id === found?.phase))
                  return (
                    <View key={h.id} onLayout={(e) => { tall.current.set(h.id, e.nativeEvent.layout.height) }}>
                      <ListRow
                        title={found ? words.fullTitle(found) : words.phaseName(phase)}
                        titleLines={2}
                        subtitle={(found ? [h.inside, where, h.inside ? '' : words.who(words.doer(found))] : [t('runUI.phase'), words.phaseSays(phase!).text]).filter(Boolean).join(' · ') || undefined}
                        subtitleLines={2}
                        leading={<RipenessDot status={stepDot((found ?? phase!).state)} />}
                        accessory="none"
                        selected={i === at}
                        onPress={() => { Keyboard.dismiss(); show(h.id) }}
                      />
                    </View>
                  )
                })}
              </ListSection>
            </ScrollView>
          )
        : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  bar: { flexDirection: 'row', alignItems: 'center', paddingLeft: edge.start, paddingRight: space[1], paddingVertical: space[1] },
  field: { flex: 1, minWidth: 0 },
  count: { paddingHorizontal: edge.start, paddingBottom: space[1] },
  // Two hits and a half: that there are more is seen, and the steps keep their room over the keyboard.
  list: { flexGrow: 0, maxHeight: 2.5 * height.row2, borderBottomWidth: line.hair, borderBottomColor: t.colors.line },
}))

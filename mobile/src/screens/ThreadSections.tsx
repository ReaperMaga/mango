import { useStrings } from '@/state/strings'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated, View } from 'react-native'
import { Archive, Check, ChevronDown, ChevronUp, Undo2 } from 'lucide-react-native'
import type { Thread } from '~/types/chat'
import type { ElsewhereRun } from '@/state/threadModel'
import { usePrefs } from '@/state/prefs'
import { useThreads } from '@/state/threads'
import { markOf, stillMarked } from '@/state/threadModel'
import { useUndo } from '@/state/undo'
import type { SectionKey } from '@/state/prefsModel'
import { easeOut, makeStyles, motion, space, useReducedMotion, useTheme } from '@/theme'
import { Badge, ListRow, ListSection, RipenessDot, SwipeRow, dotStatus, haptic, type BadgeTone, type DotStatus, type SwipeAction } from '@/ui'
import { ThreadRow } from '@/chat'
import { SETTLED_PREVIEW, chatSections, movedChats, sectionOfEach } from './homeGroups'
import { projectName } from './names'
import { swipeActions, undoMessage, type SwipeActionId } from './swipeActions'

export interface ThreadSectionsProps {
  /** Not archived chats, any order. */
  chats: readonly Thread[]
  /** Runs other computers have going, by chat id. */
  elsewhere: Record<string, ElsewhereRun | null | undefined>
  now: number
  /** Name the project on each row (Home mixes projects; a project does not need to). */
  withProject?: boolean
  onOpen: (id: string) => void
  /** A long press: the chat's own sheet. Also where an archive swipe goes when Settings asks before archiving. */
  onLongPress?: (id: string) => void
  /** A qualifier at the right of the first section's title (the preview's "Simulated" tag). */
  firstAside?: ReactNode
  /** The list is a search result: every group open, none folded or cut short, so no match is hidden. */
  searching?: boolean
}

/** Folded, a section's header still says what is in it: one small mark per chat, as many as fit. */
const MARKS_FOLDED = 8

const ICONS: Record<SwipeActionId, SwipeAction['icon']> = { settle: Check, unsettle: Undo2, archive: Archive }

/** A row that has just changed group comes in with a short slide and fade, so the move can be followed. */
function Arrives({ on, children }: { on: boolean; children: ReactNode }) {
  const reduced = useReducedMotion()
  const v = useRef(new Animated.Value(on && !reduced ? 0 : 1)).current
  useEffect(() => {
    if (on && !reduced) Animated.timing(v, { toValue: 1, duration: motion.med, easing: easeOut, useNativeDriver: true }).start()
    // Only the first render of a row is an arrival.
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  return <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [-10, 0] }) }] }}>{children}</Animated.View>
}

/**
 * Chats by what is going on: Needs you (an answer, or a run that failed), Working (an agent is
 * running, or just was), Unsettled (nothing running, not marked done), Settled (marked done). A
 * section with nothing in it is not drawn, so a quiet list is short; a header folds its section
 * (kept in Settings, Settled starts folded) and leaves a mark per chat behind. Each row leaves its
 * status to the header above it and shows the last thing said. A row slides to settle or archive
 * its chat, and a chat that changes group arrives in its new one with a short motion.
 */
export function ThreadSections({ chats, elsewhere, now, withProject, onOpen, onLongPress, firstAside, searching = false }: ThreadSectionsProps) {
  const t = useTheme()
  const tr = useStrings()
  const s = useStyles()
  const foldedSections = usePrefs(st => st.foldedSections)
  const [allSettled, setAllSettled] = useState(false)
  const sections = chatSections(chats, id => elsewhere[id], now)
  const everyShown = searching || allSettled
  const settledShown = everyShown ? sections.settled : sections.settled.slice(0, SETTLED_PREVIEW)
  const hidden = searching ? 0 : sections.settled.length - SETTLED_PREVIEW

  // Which chats moved to another group since the last render: they arrive, the rest stay put.
  const placed = sectionOfEach(sections)
  const before = useRef<Record<string, SectionKey>>(placed)
  const moved = movedChats(before.current, placed)
  useEffect(() => { before.current = placed })

  const run = (id: SwipeActionId, th: Thread) => {
    const store = useThreads.getState()
    // Settings > Confirmations asks first: the chat's sheet does the asking.
    if (id === 'archive' && usePrefs.getState().confirmArchive && onLongPress) { haptic('warning'); onLongPress(th.id); return }
    const was = store.byId(th.id)
    if (!was) return
    const before = markOf(was)
    if (id === 'archive') store.archive(th.id)
    else store.setStatus(th.id, id === 'settle' ? 'done' : 'working')
    const now = useThreads.getState().byId(th.id)
    // A chat that would not move (a run started meanwhile) has nothing to take back.
    if (!now || stillMarked(now, before)) return
    haptic('success')
    const after = markOf(now)
    useUndo.getState().offer(undoMessage(id, th.title), () => useThreads.getState().restoreMark(th.id, before, after))
  }

  const row = (th: Thread, key: SectionKey) => {
    const acts = swipeActions(th, !!elsewhere[th.id])
    const actions: SwipeAction[] = acts.map(a => ({ key: a.id, label: a.label, icon: ICONS[a.id], tone: a.id === 'settle' ? 'done' : 'neutral', onPress: () => run(a.id, th) }))
    return (
      <Arrives key={th.id} on={moved.has(th.id)}>
        <SwipeRow actions={actions} background={key === 'needs' ? t.colors.waitingWash : undefined}>
          <ThreadRow
            thread={th}
            elsewhere={elsewhere[th.id]}
            projectName={withProject ? projectName(th.projectPath) : undefined}
            now={now}
            inSection
            preview
            deep={key === 'unsettled'}
            onPress={() => onOpen(th.id)}
            onLongPress={onLongPress ? () => onLongPress(th.id) : undefined}
            a11yActions={acts}
            onA11yAction={id => run(id as SwipeActionId, th)}
          />
        </SwipeRow>
      </Arrives>
    )
  }

  // The tag belongs to whichever section comes first.
  const first: SectionKey = sections.needs.length ? 'needs' : sections.working.length ? 'working' : sections.unsettled.length ? 'unsettled' : 'settled'

  /** One section: foldable header, the count, and when folded a mark per chat. */
  const section = (key: SectionKey, title: string, list: Thread[], tone: BadgeTone, lead: DotStatus, rows: ReactNode) => {
    if (!list.length) return null
    const folded = !searching && !!foldedSections[key]
    return (
      <ListSection
        key={key}
        title={tr(title)}
        lead={<RipenessDot status={lead} deep={key === 'unsettled'} size={12} />}
        tint={key === 'needs'}
        folded={folded}
        onToggleFold={searching ? undefined : () => usePrefs.getState().set('foldedSections', { ...foldedSections, [key]: !folded })}
        aside={(
          <View style={s.aside}>
            {key === first ? firstAside : null}
            {folded
              ? (
                  <View style={s.marks} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
                    {list.slice(0, MARKS_FOLDED).map(th => (
                      <RipenessDot
                        key={th.id}
                        status={elsewhere[th.id] ? elsewhere[th.id]!.status : dotStatus(th)}
                        deep={key === 'unsettled'}
                        size={11}
                      />
                    ))}
                    {list.length > MARKS_FOLDED ? <Badge label={`+${list.length - MARKS_FOLDED}`} /> : null}
                  </View>
                )
              : null}
            <Badge label={String(list.length)} tone={tone} />
          </View>
        )}
      >
        {rows}
      </ListSection>
    )
  }

  return (
    <>
      {section('needs', 'Needs you', sections.needs, 'waiting', 'waiting', sections.needs.map(th => row(th, 'needs')))}
      {section('working', 'Working', sections.working, 'running', 'working', sections.working.map(th => row(th, 'working')))}
      {section('unsettled', 'Unsettled', sections.unsettled, 'neutral', 'working', sections.unsettled.map(th => row(th, 'unsettled')))}
      {section('settled', 'Settled', sections.settled, 'done', 'done', [
        ...settledShown.map(th => row(th, 'settled')),
        ...(hidden > 0
          ? [(
              <ListRow
                key="more"
                title={allSettled ? 'Show fewer' : `Show ${hidden} more`}
                accessory="none"
                trailing={allSettled
                  ? <ChevronUp size={18} strokeWidth={2} color={t.colors.fgFaint} />
                  : <ChevronDown size={18} strokeWidth={2} color={t.colors.fgFaint} />}
                onPress={() => setAllSettled(v => !v)}
              />
            )]
          : []),
      ])}
    </>
  )
}

const useStyles = makeStyles(() => ({
  aside: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
  marks: { flexDirection: 'row', alignItems: 'center', gap: space[2] - 1 },
}))

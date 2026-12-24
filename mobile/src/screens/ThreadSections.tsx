import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Animated } from 'react-native'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import type { Thread } from '~/types/chat'
import { sidebarShown } from '~/utils/sidebar'
import { useT } from '@/i18n'
import type { ElsewhereRun } from '@/state/threadModel'
import { usePrefs } from '@/state/prefs'
import { easeOut, motion, useReducedMotion, useTheme } from '@/theme'
import { Badge, ListRow, ListSection, icon } from '@/ui'
import { FamilyRowView, MoreRow, inTree } from './ChatListRows'
import { chatSections, movedChats, sectionOfEach, type SectionKey } from './homeGroups'
import { projectName } from './names'
import { PAST_CHATS, familyRows, lively, livelyUnder, type Kids } from './projectRows'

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

/** "Settled" and "Archived": a row that shows and hides what is put away under it, with how many there are. */
function PastRow({ title, count, open, onPress }: { title: string; count: number; open: boolean; onPress?: () => void }) {
  const t = useTheme()
  const Fold = open ? ChevronDown : ChevronRight
  return (
    <ListRow
      title={title}
      titleTone="muted"
      detail={String(count)}
      leading={<Fold size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
      accessory="none"
      expanded={open}
      opens={false}
      onPress={onPress}
    />
  )
}

export interface ThreadSectionsProps {
  /** Not archived chats, any order. */
  chats: readonly Thread[]
  /** The archived ones, where they are listed too (a project's page): folded away under Settled. */
  archived?: readonly Thread[]
  /** What is under each chat (`kidsOf`), where forks, called chats and sub-agents hang under theirs. Without it every chat is on its own. */
  kids?: Kids
  /** Runs other computers have going, by chat id. */
  elsewhere: Record<string, ElsewhereRun | null | undefined>
  now: number
  /** Name the project on each row (Home mixes projects; a project does not need to). */
  withProject?: boolean
  onOpen: (id: string) => void
  /** A long press: the chat's own sheet. Also where an archive swipe goes when Settings asks before archiving. */
  onLongPress?: (id: string) => void
  /** The list is a search result: every match shows, none folded or cut short. */
  searching?: boolean
  /** Rows that need the person too and are no chats (Orchestrator runs): first under Needs you. */
  needsToo?: readonly ReactNode[]
}

const ALONE: Kids = new Map()

/**
 * Chats by status, under the desktop's headings: Needs you, Open (the first five, and every one with something going
 * on), and Settled and Archived behind one row each. A group with nothing in it is not drawn. A row slides to settle or archive its chat,
 * and a chat that changes group arrives in its new one with a short motion.
 */
export function ThreadSections({ chats, archived = [], kids = ALONE, elsewhere, now, withProject, onOpen, onLongPress, searching = false, needsToo = [] }: ThreadSectionsProps) {
  const tr = useT()
  const [archivedOpen, setArchivedOpen] = useState(false)
  const settledFolded = usePrefs(st => st.foldedSections.settled) && !searching
  const [all, setAll] = useState<Partial<Record<SectionKey, boolean>>>({})
  const [subs, setSubs] = useState<ReadonlyMap<string, boolean>>(new Map())
  const under = (c: Thread) => livelyUnder(c, kids, elsewhere)
  const sections = chatSections(chats, id => elsewhere[id], withProject, under)

  // Which chats moved to another group since the last render: they arrive, the rest stay put.
  const placed = sectionOfEach(sections)
  const before = useRef<Record<string, SectionKey>>(placed)
  const moved = movedChats(before.current, placed)
  useEffect(() => { before.current = placed })

  const rows = (list: readonly Thread[]) => list.map(th => (
    <Arrives key={th.id} on={moved.has(th.id)}>
      {inTree(familyRows(th, 0, kids, elsewhere, subs)).map(({ row, place }) => (
        <FamilyRowView
          key={row.key}
          row={row}
          elsewhere={elsewhere}
          projectName={withProject ? projectName(th.projectPath) : undefined}
          now={now}
          {...place}
          onOpen={onOpen}
          onLongPress={onLongPress}
          onSubs={(id, open) => setSubs(new Map(subs).set(id, open))}
        />
      ))}
    </Arrives>
  ))
  /** The first of a long list, then how many more. */
  const some = (key: SectionKey, alive: (c: Thread) => boolean, limit?: number) => {
    const few = searching ? { shown: sections[key], rest: 0 } : sidebarShown(sections[key], alive, limit)
    return (
      <>
        {rows(all[key] ? sections[key] : few.shown)}
        {few.rest ? <MoreRow rest={all[key] ? undefined : few.rest} onPress={() => setAll({ ...all, [key]: !all[key] })} /> : null}
      </>
    )
  }
  const needs = needsToo.length + sections.needs.length

  return (
    <>
      {needs
        ? (
            <ListSection title={tr('shell.status.waiting')} tint aside={<Badge label={String(needs)} />}>
              {needsToo}
              {rows(sections.needs)}
            </ListSection>
          )
        : null}
      {sections.open.length
        ? <ListSection title={tr('shell.status.working')} aside={<Badge label={String(sections.open.length)} />}>{some('open', c => lively(c, elsewhere) || under(c))}</ListSection>
        : null}
      {sections.settled.length || archived.length
        ? (
            <ListSection>
              {sections.settled.length
                ? (
                    <PastRow
                      title={tr('shell.status.done')}
                      count={sections.settled.length}
                      open={!settledFolded}
                      onPress={searching ? undefined : () => usePrefs.getState().set('foldedSections', { settled: !settledFolded })}
                    />
                  )
                : null}
              {settledFolded || !sections.settled.length ? null : some('settled', () => false, PAST_CHATS)}
              {archived.length ? <PastRow title={tr('shell.status.archived')} count={archived.length} open={archivedOpen} onPress={() => setArchivedOpen(!archivedOpen)} /> : null}
              {archivedOpen ? rows(archived) : null}
            </ListSection>
          )
        : null}
    </>
  )
}

import { memo, useMemo, useState } from 'react'
import { View } from 'react-native'
import { Check, Ellipsis, Network, Undo2 } from 'lucide-react-native'
import type { Orchestration } from '~/types/orchestration'
import type { SliceRun } from '~/types/slices'
import { useT, type Translate } from '@/i18n'
import { shortAgo } from '@/chat/time'
import { saidNote } from '@/run/saidRun'
import { runTitle } from '@/screens/ProjectTree'
import { isSlices, runText, type AnyRun } from '@/screens/projectRows'
import { sliceFacts, sliceLine } from '@/slices/line'
import { busyOf, useAsked } from '@/slices/sync'
import { useThreads } from '@/state/threads'
import { makeStyles, space, useTheme } from '@/theme'
import { IconButton, ListRow, ListSection, RipenessDot, Sheet, Text, haptic, icon, type DotStatus } from '@/ui'
import type { Filter } from './BoardHead'
import { countsText, type RunCounts } from './board'

const DOTS: Record<ReturnType<typeof runText>['tone'], DotStatus> = { waiting: 'waiting', running: 'running', done: 'done', error: 'error', subtle: 'working' }

/** What a row and its sheet say of a run, of either kind. */
interface About {
  dot: DotStatus
  tone: ReturnType<typeof runText>['tone']
  /** Its state in a word, for the row. */
  word: string
  /** Decisions that wait, when there are several. */
  asks: string
  /** How many phases are done. */
  phases: string
  /** The lines of its sheet, under the project. */
  facts: string[]
  branch?: string
  refs: string
}

function aboutSlices(run: SliceRun, now: number, tr: Translate, busy?: string): About {
  const { text, tone, dot } = sliceLine(run, now, tr, busy)
  const facts = run.slices.length ? sliceFacts(run, now, tr) : ''
  return { dot, tone, word: text, asks: '', phases: '', facts: [text, facts], branch: run.target?.branch, refs: '' }
}

function aboutTeam(run: Orchestration, { text, tone }: ReturnType<typeof runText>, said: () => string, tr: Translate): About {
  const word = tone === 'running' ? tr('shell.status.running') : text
  const total = run.phases.length
  const phases = total ? tr('orchestrator.brief.phases', { n: run.phases.filter(p => p.status === 'done' || p.skipped).length, total }) : ''
  const asked = run.decisions?.filter(d => d.status === 'pending').length ?? 0
  const phase = run.phases.find(p => p.status !== 'done' && !p.skipped) ?? run.phases.at(-1)
  const delivery = phase?.delivery
  const size = run.personas.length || Object.keys(run.chats).length
  return {
    dot: DOTS[tone], tone, word,
    asks: asked > 1 ? tr('shell.activity.decisions', {}, asked) : '', phases,
    facts: [
      [tone === 'running' ? text : word, phases, size ? tr('m.mission.members', {}, size) : ''].filter(Boolean).join(' · '),
      phase?.title ?? '',
      said(),
    ],
    branch: delivery?.branch,
    refs: [phase?.issue && `#${phase.issue.number}`, delivery?.pull && `PR #${delivery.pull.number}`].filter(Boolean).join(' · '),
  }
}

/** An Orchestrator run on the board: its state as a dot and a word, its project, and how far it is. The rest is in its sheet. */
export const RunRow = memo(function RunRow({ run, counts, filter, project, place, now, byProject, settled = false, onOpen, onSettle }: {
  run: AnyRun
  counts: RunCounts
  filter: Filter | null
  project: string
  /** Where the project runs, when the board has more than one place. */
  place: string
  now: number
  /** Put away on this phone: the row offers to bring it back. */
  settled?: boolean
  byProject?: boolean
  onOpen: (run: AnyRun) => void
  onSettle: (run: AnyRun, settled: boolean) => void
}) {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const [menu, setMenu] = useState(false)
  const threads = useThreads(st => st.threads)
  const elsewhere = useThreads(st => st.elsewhere)
  const asked = useAsked(st => st[run.id])
  const said = useMemo(() => (isSlices(run) ? null : runText(run, Object.values(threads), elsewhere, tr)), [run, threads, elsewhere, tr])
  // What was said is read only while the details are open.
  const about = isSlices(run)
    ? aboutSlices(run, now, tr, busyOf(run, asked))
    : aboutTeam(run, said!, () => (menu ? saidNote(run, tr) : ''), tr)
  const { dot, tone, word } = about

  const title = runTitle(run, tr)
  // Listed for what its team holds, not for its own state: the row says what that is.
  const why = filter && filter !== 'running' && counts[filter] && dot !== { waiting: 'waiting', finished: 'done', error: 'error' }[filter]
    ? countsText({ waiting: 0, finished: 0, running: 0, error: 0, [filter]: counts[filter] }, tr)
    : ''
  const location = [project, place].filter(Boolean).join(' · ')
  const activity = counts.running ? tr('m.mission.activeChats', {}, counts.running) : ''
  const team = byProject && !isSlices(run) ? tr('orchestrator.setup.team') : ''
  const line = [team, activity && tone === 'running' ? '' : word, about.asks, why, activity, about.phases].filter(Boolean).join(' · ')
  // A run of slices says itself when it was done.
  const age = isSlices(run) || run.status === 'running' || !run.updatedAt ? '' : shortAgo(run.updatedAt, now)
  const facts = [location, about.facts[0], isSlices(run) ? '' : countsText(counts, tr), ...about.facts.slice(1)].filter(Boolean)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const close = () => setMenu(false)
  const more = () => { haptic('select'); setMenu(true) }

  return (
    <>
      <ListRow
        title={title}
        titleLines={2}
        contextLine={byProject ? undefined : location}
        titleTone={settled ? 'subtle' : 'fg'}
        strong={tone === 'waiting' && !settled}
        subtitle={line}
        subtitleLines={2}
        subtitleTone={settled ? 'subtle' : tone}
        leading={byProject ? <Network {...gray} /> : <RipenessDot status={dot} label={word} />}
        accessory="none"
        accessibilityLabel={[title, location, line, age].filter(Boolean).join(', ')}
        trailing={settled
          ? <IconButton icon={Undo2} label={`${tr('settings.archive.restore')}: ${title}`} edge="end" onPress={() => onSettle(run, false)} />
          : (
              <>
                {age ? <Text variant="caption" tone="subtle" tabular>{age}</Text> : null}
                <IconButton icon={Ellipsis} label={tr('m.mission.moreFor', { name: title })} edge="end" onPress={more} />
              </>
            )}
        onPress={() => onOpen(run)}
        onLongPress={more}
      />
      <Sheet visible={menu} onClose={close} title={title}>
        <View style={s.facts}>
          {facts.map((fact, i) => <Text key={i} variant="caption" tone="subtle" selectable>{fact}</Text>)}
          {about.branch ? <Text variant="mono" tone="subtle" selectable>{about.branch}</Text> : null}
          {about.refs ? <Text variant="caption" tone="subtle" selectable>{about.refs}</Text> : null}
        </View>
        <ListSection line>
          <ListRow title={tr(isSlices(run) ? 'm.slices.toRun' : 'm.run.progress')} leading={<Network {...gray} />} onPress={() => { close(); onOpen(run) }} />
          <ListRow
            title={tr(settled ? 'settings.archive.restore' : 'shell.chat.markSettled')}
            leading={settled ? <Undo2 {...gray} /> : <Check {...gray} />}
            accessory="none"
            onPress={() => { close(); onSettle(run, !settled) }}
          />
        </ListSection>
      </Sheet>
    </>
  )
})

const useStyles = makeStyles(() => ({
  facts: { gap: space[1], paddingBottom: space[3] },
}))

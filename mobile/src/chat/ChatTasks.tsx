import { useEffect, useRef, useState, type ComponentType } from 'react'
import { Pressable, ScrollView, View, type ScrollViewInstance } from 'react-native'
import { Activity, Bot, ChevronDown, ChevronRight, CircleStop, SquareTerminal, type LucideProps } from 'lucide-react-native'
import type { BackgroundTask } from '~/types/chat'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Button, DRAWN, edge, height, icon, IconButton, line, ListSection, Sheet, Status, Text } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import { taskTitle } from './texts'
import { useNow } from './time'
import { plainOutput, taskDetail, taskElapsed, tasksLabel, taskState } from './tasks'

const KIND_ICONS: Record<BackgroundTask['kind'], ComponentType<LucideProps>> = { command: SquareTerminal, agent: Bot, other: Activity }

export interface ChatTasksProps {
  tasks: BackgroundTask[]
  onPress: () => void
}

/**
 * What the run keeps going in the background, as one quiet button for the end of a 44pt row, Stop beside it: "2 in
 * background". It opens the list (`ChatTasksSheet`).
 */
export function ChatTasks({ tasks, onPress }: ChatTasksProps) {
  useT()
  if (!tasks.length) return null
  return (
    <View accessibilityLiveRegion="polite">
      <Button label={tasksLabel(tasks)} variant="ghost" size="sm" haptic="select" onPress={onPress} />
    </View>
  )
}

export interface ChatTasksSheetProps {
  visible: boolean
  onClose: () => void
  tasks: BackgroundTask[]
  onStop: (taskId: string) => void
  /** The end of a command's output; null when it has none to show. */
  readOutput: (taskId: string) => Promise<string | null>
  /** The chat a background sub-agent writes, when it has one. */
  childOf: (task: BackgroundTask) => string | null
  onOpenChild: (childId: string) => void
}

/**
 * What the chat's run keeps going in the background (the desktop's `ChatTasks.vue`): commands started with "run in
 * background", commands that outlived their timeout, sub-agents nobody waits for. A row each: a press shows a command's
 * output under it or opens the sub-agent's chat, and what still runs can be stopped. Finished ones stay (with how they
 * ended) until the run ends.
 */
export function ChatTasksSheet({ visible, onClose, tasks, onStop, readOutput, childOf, onOpenChild }: ChatTasksSheetProps) {
  const tr = useT()
  const now = useNow(1000)
  const [peeking, setPeeking] = useState<string | null>(null)
  // A task gone with its run takes its output with it.
  useEffect(() => { if (peeking && !tasks.some(x => x.id === peeking)) setPeeking(null) }, [tasks, peeking])
  useEffect(() => { if (!visible) setPeeking(null) }, [visible])

  return (
    <Sheet visible={visible} onClose={onClose} title={tr('chat.tasks.label')}>
      {tasks.length
        ? (
            <ListSection>
              {tasks.map(task => (
                <TaskRow
                  key={task.id}
                  task={task}
                  now={now}
                  peeking={peeking === task.id}
                  onPeek={() => setPeeking(p => (p === task.id ? null : task.id))}
                  onStop={() => onStop(task.id)}
                  readOutput={readOutput}
                  child={childOf(task)}
                  onOpenChild={(id) => { onClose(); onOpenChild(id) }}
                />
              ))}
            </ListSection>
          )
        : <Text variant="bodySm" tone="muted">{tr('chat.tasks.backgroundDone')}</Text>}
    </Sheet>
  )
}

function TaskRow({ task, now, peeking, onPeek, onStop, readOutput, child, onOpenChild }: {
  task: BackgroundTask
  now: number
  peeking: boolean
  onPeek: () => void
  onStop: () => void
  readOutput: (taskId: string) => Promise<string | null>
  child: string | null
  onOpenChild: (id: string) => void
}) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const grow = useTextGrowth()
  const running = task.status === 'running'
  const Kind = KIND_ICONS[task.kind]
  const state = taskState(task)
  const detail = taskDetail(task)
  const elapsed = taskElapsed(task, now)
  const title = taskTitle(task.title)
  const hasOutput = task.kind !== 'agent'
  const open = hasOutput ? onPeek : child ? () => onOpenChild(child) : undefined
  const Mark = hasOutput && peeking ? ChevronDown : ChevronRight
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  return (
    <View>
      <View style={s.row}>
        <Pressable
          onPress={open}
          disabled={!open}
          accessibilityRole={open ? 'button' : undefined}
          accessibilityLabel={[title, state.word, elapsed, detail].filter(Boolean).join(', ')}
          accessibilityHint={open ? tr(hasOutput ? (peeking ? 'chat.tasks.hideOutput' : 'chat.tasks.showOutput') : 'chat.tasks.openSub') : undefined}
          accessibilityState={hasOutput ? { expanded: peeking } : undefined}
          style={s.press}
        >
          {({ pressed }) => (
            <>
              {pressed ? <View style={s.fill} /> : null}
              <View style={[s.mark, { height: t.type.bodySm.lineHeight * grow }]}><Kind {...gray} /></View>
              <View style={s.text} {...DRAWN}>
                <Text variant="bodySm" tone={running ? 'fg' : 'muted'} numberOfLines={2}>{title}</Text>
                <View style={s.second}>
                  <Status label={state.word} tone={state.tone} />
                  <Text variant="caption" tone="subtle" tabular>{elapsed}</Text>
                </View>
                {detail ? <Text variant="caption" tone="subtle" numberOfLines={2}>{detail}</Text> : null}
              </View>
              {open ? <View style={s.end}><Mark {...gray} /></View> : null}
            </>
          )}
        </Pressable>
        {running ? <IconButton icon={CircleStop} label={tr('m.usage.stopTask', { title })} haptic="warning" edge="end" onPress={onStop} style={s.stop} /> : null}
      </View>
      {peeking ? <TaskOutput taskId={task.id} running={running} readOutput={readOutput} /> : null}
    </View>
  )
}

/** The end of a command's output, read again every 1.5 s while it runs. It follows the end unless the person scrolled up. */
function TaskOutput({ taskId, running, readOutput }: { taskId: string; running: boolean; readOutput: (id: string) => Promise<string | null> }) {
  const tr = useT()
  const s = useStyles()
  const [state, setState] = useState<'loading' | 'ready' | 'none'>('loading')
  const [output, setOutput] = useState('')
  const scroller = useRef<ScrollViewInstance>(null)
  const atEnd = useRef(true)

  useEffect(() => {
    let alive = true
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = async () => {
      const text = await readOutput(taskId).catch(() => null)
      if (!alive) return
      if (text === null) setState(st => (st === 'loading' ? 'none' : st))
      else { setOutput(plainOutput(text)); setState('ready') }
      if (running) timer = setTimeout(read, 1500)
    }
    void read()
    return () => { alive = false; clearTimeout(timer) }
  }, [taskId, running, readOutput])

  return (
    <View style={s.out}>
      {state === 'ready' && output
        ? (
            <ScrollView
              ref={scroller}
              style={s.outScroll}
              contentContainerStyle={s.outBody}
              nestedScrollEnabled
              scrollEventThrottle={64}
              onScroll={({ nativeEvent: e }) => { atEnd.current = e.contentSize.height - e.contentOffset.y - e.layoutMeasurement.height < 24 }}
              onContentSizeChange={() => { if (atEnd.current) scroller.current?.scrollToEnd({ animated: false }) }}
            >
              <Text variant="mono" tone="muted" selectable>{output}</Text>
            </ScrollView>
          )
        : (
            <Text variant="caption" tone="subtle" style={s.outBody}>
              {tr(state === 'loading' ? 'chat.tasks.reading' : state === 'none' ? 'chat.tasks.nothing' : 'chat.tasks.noOutput')}
            </Text>
          )}
    </View>
  )
}

const gap = edge.text - edge.start - icon.size
const useStyles = makeStyles(t => ({
  row: { flexDirection: 'row', alignItems: 'center', paddingRight: edge.start },
  press: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'flex-start', gap, minHeight: height.row2, paddingVertical: Math.max(space[1], (height.row2 - t.type.bodySm.lineHeight - t.type.caption.lineHeight) / 2), paddingLeft: edge.start },
  fill: { position: 'absolute', top: 0, bottom: 0, left: edge.fill, right: -edge.fill, borderRadius: t.radius.sm, borderCurve: 'continuous', backgroundColor: t.colors.bgHover },
  mark: { width: icon.size, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, minWidth: 0 },
  second: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[2] },
  end: { alignSelf: 'center' },
  stop: { marginLeft: space[1] },
  // The one inset box: machine text under the task it belongs to.
  out: {
    marginLeft: edge.text,
    marginRight: edge.start,
    marginBottom: space[2],
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
    overflow: 'hidden',
  },
  outScroll: { maxHeight: 200 },
  outBody: { paddingVertical: space[2], paddingHorizontal: space[3] },
}))

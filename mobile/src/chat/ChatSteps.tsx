import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { ChevronRight } from 'lucide-react-native'
import { t as translate, useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Text, edge, height, icon } from '@/ui'
import { ChatTool, StepRow } from './ChatTool'
import { endedSteps, failedSteps, summaryOf, type Step } from './segments'

export type { Step } from './segments'

/** "Thought for 7s, ran 3 commands, read 2 files", in the phone's language. */
export const stepsSummary = (steps: Step[]): string => summaryOf(steps, translate)

/**
 * Thinking and tool steps behind one line that says them all (the desktop's `ChatSteps.vue`); it opens to a row for
 * each. While the reply is `live` the step under way is not among them: the composer names it.
 */
export function ChatSteps({ steps, live = false, onOpenChild }: { steps: Step[]; live?: boolean; onOpenChild?: (childId: string) => void }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const [open, setOpen] = useState(false)
  const ended = endedSteps(steps, live)
  if (!ended.length) return null
  const failed = failedSteps(ended)
  const summary = summaryOf(ended, tr)
  const failures = failed ? tr('chat.steps.failed', { n: failed }) : ''
  return (
    <View>
      <View style={s.line}>
        <Pressable
          onPress={() => setOpen(o => !o)}
          accessibilityRole="button"
          accessibilityLabel={failures ? `${summary}, ${failures}` : summary}
          accessibilityState={{ expanded: open }}
          style={({ pressed }) => [s.head, pressed && s.pressed]}
        >
          <Text variant="bodySm" tone="muted" numberOfLines={1} style={s.sum}>{summary}</Text>
          {failures ? <Text variant="bodySm" tone="error" style={s.failed}>· {failures}</Text> : null}
          <ChevronRight size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} style={[s.chevron, open && s.turned]} />
        </Pressable>
      </View>
      {open
        ? ended.map((step, i) => step.type === 'thinking'
            ? <ChatThinking key={step.id ?? i} text={step.text} seconds={step.seconds} />
            : <ChatTool key={step.id ?? i} part={step} onOpenChild={onOpenChild} />)
        : null}
    </View>
  )
}

/** A thought among the steps: how it starts and for how long; the row opens the whole of it. */
export function ChatThinking({ text, seconds, live = false }: { text: string; seconds: number; live?: boolean }) {
  const tr = useT()
  const s = useStyles()
  const [open, setOpen] = useState(false)
  return (
    <View>
      <StepRow
        verb={tr(live ? 'chat.working.thinking' : 'chat.thinking.verb')}
        // The start of it only: a long thought is not laid out to be cut off.
        target={open ? '' : text.slice(0, 160).replace(/\s+/g, ' ')}
        end={seconds ? tr('chat.thinking.seconds', { n: seconds }) : ''}
        quiet
        open={open}
        onPress={text ? () => setOpen(o => !o) : undefined}
      />
      {text && open ? <Text variant="bodySm" tone="muted" selectable style={s.thought}>{text}</Text> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  // Its words on the text edge, the pressed fill 8 around them.
  line: { flexDirection: 'row', marginHorizontal: -edge.fill },
  head: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    minHeight: height.row,
    paddingHorizontal: edge.fill,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  pressed: { backgroundColor: t.colors.bgHover },
  chevron: { flexShrink: 0 },
  turned: { transform: [{ rotate: '90deg' }] },
  sum: { flexShrink: 1 },
  failed: { flexShrink: 0 },
  thought: { paddingBottom: space[3] },
}))

import { useEffect, useState } from 'react'
import type { RunTimeline } from '~/utils/runTimeline'
import { formatDuration } from '@/chat/time'
import { ListRow, ListSection, RipenessDot, Sheet } from '@/ui'
import type { RunData } from '../data'
import { stepDot, type PhoneRunWords } from '../words'
import { beganAt, memberRows, type MemberRow } from './time'

/** What one member did, in the order it began, each with its time: the timeline's bars as rows a finger can open. */
export function PersonSteps({ who, line, data, words, onClose, onStep }: {
  /** Whose; null while the sheet is closed. */
  who: string | null
  line: RunTimeline
  data: RunData
  words: PhoneRunWords
  onClose: () => void
  onStep: (id: string) => void
}) {
  const { t } = words
  // Its rows stay while the sheet goes.
  const [last, setLast] = useState(who)
  useEffect(() => { if (who) setLast(who) }, [who])
  const shown = who ?? last
  const phaseOf = (id: string | null | undefined) => words.phaseName(data.steps.phases.find(p => p.id === id))
  const row = ({ key, step, from, ms, kind, node }: MemberRow) => {
    const began = beganAt(from, line.range)
    // Handing out tasks and the like: no step stands for it, so there is nothing to open.
    if (!step) {
      const phase = phaseOf(data.projection.graph.nodes.find(n => n.id === node)?.phaseId)
      return <ListRow key={key} title={t(`graphUI.stage.${kind!}`)} titleLines={2} subtitle={[phase, began].filter(Boolean).join(' · ')} subtitleLines={2} leading={<RipenessDot status="idle" />} detail={formatDuration(ms)} />
    }
    return (
      <ListRow
        key={key}
        title={words.fullTitle(step)}
        titleLines={2}
        subtitle={[
          phaseOf(step.phase),
          began,
          step.state === 'run' && !line.stale ? t('graphUI.times.running') : '',
          line.critical.has(step.id) ? t(line.basis === 'durations' ? 'm.runViews.counted' : 'm.runViews.likely') : '',
        ].filter(Boolean).join(' · ')}
        subtitleLines={2}
        leading={<RipenessDot status={stepDot(step.state)} />}
        detail={formatDuration(ms)}
        accessory="none"
        onPress={() => onStep(step.id)}
      />
    )
  }
  return (
    <Sheet visible={!!who} onClose={onClose} title={words.who(shown)}>
      <ListSection>{memberRows(line.bars.filter(b => b.who === shown)).map(row)}</ListSection>
    </Sheet>
  )
}

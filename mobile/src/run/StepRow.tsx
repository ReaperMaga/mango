import type { ReactNode } from 'react'
import type { Step } from '~/utils/runSteps'
import type { TreeLine } from '~/utils/treeLines'
import { ListRow, RipenessDot } from '@/ui'
import { SAID, stepDot, type PhoneRunWords } from './words'

/** One step of a run: its dot, its name and what it says about itself (the desktop's `OrchestratorStep.vue` as a row). */
export function StepRow({ step, words, onPress, full = false, detail, trailing, selected, level, lines }: {
  step: Step
  words: Pick<PhoneRunWords, 'title' | 'fullTitle' | 'says'>
  onPress?: () => void
  /** Apart from its phase: "Review: Security", not only "Security". */
  full?: boolean
  detail?: string
  trailing?: ReactNode
  selected?: boolean
  level?: number
  lines?: readonly TreeLine[]
}) {
  const said = words.says(step)
  const tone = said.find(x => x.tone)?.tone
  return (
    <ListRow
      title={full ? words.fullTitle(step) : words.title(step)}
      titleTone={['plan', 'hold', 'skip'].includes(step.state) ? 'muted' : 'fg'}
      titleLines={2}
      subtitle={said.map(x => x.text).filter(Boolean).join(' · ') || undefined}
      subtitleTone={tone ? SAID[tone] : 'subtle'}
      subtitleLines={2}
      leading={<RipenessDot status={stepDot(step.state)} />}
      detail={detail}
      trailing={trailing}
      accessory="none"
      selected={selected}
      level={level}
      lines={lines}
      onPress={onPress}
    />
  )
}

import type { ResultCheck } from '~/utils/runResults'
import { useT, type Key } from '@/i18n'
import { ListRow, RipenessDot, type DotStatus } from '@/ui'

export const MARK: Partial<Record<string, DotStatus>> = { passed: 'done', failed: 'error', pending: 'idle' }

/** One thing a phase has to prove, and how far it is (`~/utils/runResults`). */
export function CheckRow({ check, where, onPress }: { check: ResultCheck; where?: string; onPress?: () => void }) {
  const t = useT()
  return (
    <ListRow
      title={check.text}
      titleLines={0}
      subtitle={[t(`teamUI.check.${check.state}` as Key), where].filter(Boolean).join(' · ')}
      subtitleTone={check.state === 'failed' ? 'error' : check.state === 'unverified' ? 'waiting' : 'subtle'}
      leading={<RipenessDot status={MARK[check.state] ?? 'waiting'} />}
      accessory="none"
      onPress={onPress}
    />
  )
}

import type { LoreState } from '@/api/types'

export const LORE_TONE = { absent: 'idle', installing: 'busy', stopped: 'warn', starting: 'busy', running: 'good', failed: 'bad' } as const satisfies Record<LoreState, string>

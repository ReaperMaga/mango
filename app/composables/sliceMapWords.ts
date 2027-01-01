import { Box, GitBranch, GitMerge, ListChecks, MessageSquare, Wrench } from 'lucide-vue-next'
import type { SliceRun } from '~/types/slices'
import type { SliceRow } from '~/slices/view'

/** Short names shared by a slice in the map and its details. */
export function useSliceMapWords(source: () => SliceRun) {
  const { t } = useI18n()
  const slices = computed(() => new Map(source().slices.map(s => [s.id, s])))
  const parents = computed(() => new Set(source().slices.flatMap(s => s.after)))

  function icon(row: SliceRow) {
    const s = slices.value.get(row.id)
    if (s?.mends?.length) return Wrench
    if (s?.from === 'person') return MessageSquare
    if (s && s.after.length > 1) return GitMerge
    if (parents.value.has(row.id)) return GitBranch
    if (s?.checks.length) return ListChecks
    return Box
  }

  function status(row: SliceRow) {
    if (row.group === 'needs') return t('shell.status.waiting')
    if (row.group === 'next') return t('shell.status.queued')
    switch (row.does.code) {
      case 'landed': return t('slices.map.landed')
      case 'review': return t('slices.map.review')
      case 'fixChecks': case 'fixFindings': case 'join': return t('slices.map.fixing')
      case 'command': return t('slices.doing.check')
      case 'open': return t('slices.doing.setup')
      case 'words': return t('slices.doing.build')
      case 'merge': return t('slices.doing.land')
      case 'undone': return t('slices.doing.dropped')
      case 'turn': case 'full': case 'behind': case 'after': case 'held': return t('shell.status.queued')
      default: return t(`slices.doing.${row.does.code}`)
    }
  }

  return { icon, status }
}

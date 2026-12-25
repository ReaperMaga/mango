import { useCallback, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { GitBranch } from 'lucide-react-native'
import type { GitBranchList } from '~/types/ipc'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Banner, Button, haptic, ListRow, ListSection, SearchField, Sheet, Status, Text } from '@/ui'
import { backend } from '@/remote'
import { listBranches } from '@/remote/gitBatch/branches'
import { messageOf } from '@/screens/names'
import { branchesToShow, CURRENT_BRANCH } from './menu'

/** Rows of each group drawn at first: a repository may have hundreds of branches. */
const FIRST = 60

/** The filter as its button says it, by the desktop's `filterName`. */
export function useFilterName(value: string | null, branch: string | null): string {
  const tr = useT()
  if (value !== CURRENT_BRANCH) return value ?? tr('git.log.allBranches')
  return branch ?? tr('git.refs.head')
}

/** All branches, the current one, or one local or remote branch: a button that opens them in a sheet, read each time it opens. */
export function BranchFilter({ path, value, branch, known, onChange }: {
  path: string
  value: string | null
  /** The branch that is checked out. */
  branch: string | null
  /** The history was read, so no branch means a detached HEAD. */
  known: boolean
  onChange: (value: string | null) => void
}) {
  const tr = useT()
  const s = useStyles()
  const name = useFilterName(value, branch)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [list, setList] = useState<GitBranchList | null>(null)
  const [error, setError] = useState('')
  const [reading, setReading] = useState(false)
  const [all, setAll] = useState(false)
  const token = useRef(0)

  const read = useCallback(async () => {
    const mine = ++token.current
    setReading(true)
    setError('')
    try {
      const next = await listBranches(backend, path)
      if (mine === token.current) setList(next)
    } catch (e) {
      if (mine === token.current) setError(messageOf(e))
    } finally {
      if (mine === token.current) setReading(false)
    }
  }, [path])
  useEffect(() => () => { token.current++ }, [])

  const pick = (next: string | null) => {
    haptic('select')
    setOpen(false)
    onChange(next)
  }
  const row = (key: string, title: string, to: string | null, detail?: string, mono = false) => (
    <ListRow
      key={key}
      title={title}
      mono={mono}
      detail={detail}
      role="radio"
      checked={value === to}
      accessory={value === to ? 'check' : 'none'}
      onPress={() => pick(to)}
    />
  )
  const current = list?.current ?? branch
  const found = branchesToShow(list, query)
  const searching = !!query.trim()
  const groups = [
    { key: 'local', title: tr('git.log.localBranches'), names: found.local },
    { key: 'remote', title: tr('git.log.remoteBranches'), names: found.remote },
  ].filter(g => g.names.length)
  // The current branch is found by its name as well.
  const currentFits = !searching || !!current?.toLowerCase().includes(query.trim().toLowerCase())

  return (
    <>
      <Button
        label={name}
        icon={GitBranch}
        size="sm"
        accessibilityHint={tr(value === null ? 'git.log.showingAll' : 'm.tools.pickBranch')}
        onPress={() => { haptic('select'); setQuery(''); setAll(false); setOpen(true); void read() }}
      />
      <Sheet visible={open} onClose={() => setOpen(false)} title={tr('git.branches.title')} size="large">
        <SearchField label={tr('m.tools.searchBranches')} value={query} onChangeText={setQuery} mono style={s.search} />
        <View accessibilityRole="radiogroup" accessibilityLabel={tr('git.branches.title')}>
          {searching && !currentFits
            ? null
            : (
                <ListSection line={false}>
                  {searching ? null : row('all', tr('git.log.allBranches'), null)}
                  {row('current', tr('git.branches.current'), CURRENT_BRANCH, current ?? (known || list ? tr('git.log.detached') : undefined))}
                </ListSection>
              )}
          {groups.map((g, i) => {
            const shown = all ? g.names : g.names.slice(0, FIRST)
            return (
              <ListSection key={g.key} title={g.title} line={i > 0 || currentFits}>
                {shown.map(n => row(n, n, n, undefined, true))}
                {shown.length < g.names.length
                  ? <ListRow title={tr('m.tools.showMore', { n: g.names.length - shown.length })} titleTone="muted" accessory="none" onPress={() => setAll(true)} />
                  : null}
              </ListSection>
            )
          })}
        </View>
        {error
          ? <Banner tone="error" title={tr('m.git.couldNotReadBranches')} message={error} action={<Button label={tr('common.actions.retry')} size="sm" loading={reading} onPress={() => void read()} />} style={s.box} />
          : reading && !list
            ? <Status label={tr('git.branches.reading')} tone="busy" style={s.box} />
            : searching && !currentFits && !groups.length
              ? <Text variant="bodySm" tone="subtle" accessibilityLiveRegion="polite" style={s.box}>{tr('shell.menu.noMatches')}</Text>
              : null}
      </Sheet>
    </>
  )
}

const useStyles = makeStyles(() => ({
  search: { marginBottom: space[2] },
  box: { marginVertical: space[3] },
}))

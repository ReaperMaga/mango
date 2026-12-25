import { useCallback, useEffect, useRef, useState } from 'react'
import { useRouter } from 'expo-router'
import { File, FileCode, FileImage, FileText } from 'lucide-react-native'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { messageOf, projectName } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { useTheme } from '@/theme'
import { Banner, Button, EmptyState, FolderIcon, icon, ListRow, ListSection, SearchField, Status, Text } from '@/ui'
import { createLatest, extensionOf, isMarkdown, joinPath, kindOf, matching, problemOf, sorted, toParam, type Entry } from './files'

/** Rows drawn at first: a folder may hold thousands, and the search goes through all of them. */
const PAGE = 200

/** One folder of a project, as the desktop's Files panel lists it: folders first, one line per entry. Each opens a screen of its own. */
export function FilesTool({ path, folder }: { path: string; folder: string }) {
  const tr = useT()
  const t = useTheme()
  const router = useRouter()
  const [entries, setEntries] = useState<Entry[]>()
  const [error, setError] = useState('')
  const [reading, setReading] = useState(true)
  const [pulled, setPulled] = useState(false)
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(PAGE)
  const latest = useRef(createLatest()).current

  const read = useCallback(async () => {
    const mine = latest.next()
    setReading(true)
    try {
      const result = await backend.projectFile(path, { kind: 'list', file: folder })
      if (mine()) { setEntries(sorted(result.entries ?? [])); setError('') }
    } catch (e) {
      if (mine()) setError(messageOf(e))
    } finally {
      if (mine()) setReading(false)
    }
  }, [path, folder, latest])
  useEffect(() => { void read(); return latest.drop }, [read, latest])

  const refresh = async () => {
    setPulled(true)
    try { await read() } finally { setPulled(false) }
  }

  const problem = error ? problemOf(error) : null
  const found = matching(entries ?? [], query)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const mark = (e: Entry) => {
    if (e.folder) return <FolderIcon />
    if (kindOf(e.name) === 'picture') return <FileImage {...gray} />
    if (isMarkdown(e.name) || extensionOf(e.name) === 'txt') return <FileText {...gray} />
    return extensionOf(e.name) ? <FileCode {...gray} /> : <File {...gray} />
  }
  const open = (e: Entry) => router.push({
    pathname: '/workspace',
    params: { path, tool: 'files', [e.folder ? 'folder' : 'file']: toParam(joinPath(folder, e.name)) },
  })

  return (
    <ScreenScroll refreshing={pulled} onRefresh={() => { void refresh() }}>
      {folder ? <Text variant="mono" tone="subtle" numberOfLines={2} ellipsizeMode="head" selectable>{joinPath(projectName(path), folder)}</Text> : null}
      {problem
        ? (
            <Banner
              tone="error"
              title={tr('files.tree.unreadable')}
              message={problem.kind === 'gone' ? tr('m.tools.gone') : problem.kind === 'denied' ? tr('m.tools.denied') : problem.reason}
              action={<Button label={tr('common.actions.retry')} size="sm" loading={reading && !pulled} onPress={() => { void read() }} />}
            />
          )
        : null}
      {!entries
        ? problem ? null : <Status label={tr('files.tree.reading')} tone="busy" />
        : !entries.length
            ? <EmptyState title={tr('files.tree.emptyProject')} />
            : (
                <>
                  <SearchField label={tr('m.tools.filterFolder')} value={query} onChangeText={(v) => { setQuery(v); setShown(PAGE) }} />
                  {found.length
                    ? (
                        <ListSection line={false}>
                          {found.slice(0, shown).map(e => <ListRow key={e.name} title={e.name} leading={mark(e)} onPress={() => open(e)} />)}
                          {found.length > shown
                            ? <ListRow title={tr('m.tools.showMore', { n: Math.min(PAGE, found.length - shown) })} titleTone="muted" accessory="none" onPress={() => setShown(shown + PAGE)} />
                            : null}
                        </ListSection>
                      )
                    : <EmptyState title={tr('files.find.none')} />}
                </>
              )}
    </ScreenScroll>
  )
}

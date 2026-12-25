import { useMemo, useState } from 'react'
import { Pressable, View } from 'react-native'
import { useRouter } from 'expo-router'
import { ChevronRight, ChevronsDownUp, ChevronsUpDown, FileText } from 'lucide-react-native'
import type { Message, Thread } from '~/types/chat'
import { baseName } from '~/utils/paths'
import { treeLines } from '~/utils/treeLines'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, FolderIcon, IconButton, ListRow, Sheet, Spinner, Text, edge, height, icon } from '@/ui'
import { backend } from '@/remote'
import { useThreads } from '@/state/threads'
import { messageOf } from '@/screens/names'
import { ChatDiff } from './ChatDiff'
import {
  changedFilesLabel, changeTree, editsOf, folderPaths, gitChangeFor, initiallyClosed, totals, turnChanges,
  visibleRows, type ChangedFile,
} from './changes'

export interface ChatChangesProps {
  /** Before a file's diff is pushed: a sheet that shows the changes closes itself here. It shows them opened. */
  onNavigate?: () => void
  message: Message
  thread: Thread
}

/** A file git has no change left for: what the reply's own edits recorded instead, and why. */
interface Recorded { file: ChangedFile; why: 'committed' | 'untracked-folder' | 'error'; error?: string }

/**
 * The files an agent reply changed, as the desktop's `ChatChanges.vue`: one line under the reply that opens to a small
 * tree with counts per file and folder. A tap opens the file's diff on the Diff screen while git still has a change for
 * it; once it is committed (or changed back) a sheet shows what the reply's own edits recorded, where the desktop opens
 * the file. "Review" opens Changes for the chat's folder.
 */
export function ChatChanges({ message, thread, onNavigate }: ChatChangesProps) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const router = useRouter()

  // Sub-agents' replies count too. Read once per message: a finished turn does not change.
  const childMessages = (id: string) => useThreads.getState().byId(id)?.messages ?? []
  const files = useMemo(() => turnChanges(message.parts, childMessages), [message])
  const tree = useMemo(() => changeTree(files), [files])
  const folders = useMemo(() => folderPaths(tree), [tree])
  const total = useMemo(() => totals(files), [files])

  const [open, setOpen] = useState(!!onNavigate)
  const [closed, setClosed] = useState(() => initiallyClosed(files, tree))
  const [opening, setOpening] = useState<string | null>(null)
  const [recorded, setRecorded] = useState<Recorded | null>(null)

  if (!files.length) return null

  const workdir = useThreads.getState().workdirFor(thread.id) ?? thread.worktree ?? thread.projectPath
  const rows = open ? visibleRows(tree, closed) : []
  const lines = treeLines(rows.map(r => r.depth))
  const allOpen = closed.size === 0
  const label = changedFilesLabel(files.length)

  const toggle = (path: string) => setClosed((now) => {
    const next = new Set(now)
    if (!next.delete(path)) next.add(path)
    return next
  })

  const openFile = async (f: ChangedFile) => {
    if (opening) return
    setOpening(f.path)
    try {
      const git = await backend.gitState(workdir)
      const change = git.repo ? gitChangeFor(git.changes, f.path) : null
      if (change) {
        const go = () => router.push({ pathname: '/diff', params: { path: workdir, file: change.path } })
        if (onNavigate) { onNavigate(); setTimeout(go, 350) }
        else go()
      }
      else setRecorded({ file: f, why: git.repo ? 'committed' : 'untracked-folder' })
    } catch (e) {
      setRecorded({ file: f, why: 'error', error: messageOf(e) })
    } finally {
      setOpening(null)
    }
  }

  return (
    <View role="group" accessibilityLabel={label}>
      <View style={s.head}>
        <Pressable
          onPress={() => setOpen(o => !o)}
          accessibilityRole="button"
          accessibilityLabel={`${label}, +${total.add} −${total.del}`}
          accessibilityState={{ expanded: open }}
          style={({ pressed }) => [s.sum, pressed && s.pressed]}
        >
          <Text variant="bodySm" tone="muted" numberOfLines={2} style={s.label}>{label}</Text>
          <Text variant="bodySm" tone="subtle" tabular numberOfLines={1} style={s.counts}>+{total.add} −{total.del}</Text>
          <ChevronRight size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} style={[s.chevron, open && s.turned]} />
        </Pressable>
        {open && folders.length
          ? (
              <IconButton
                icon={allOpen ? ChevronsDownUp : ChevronsUpDown}
                label={tr(allOpen ? 'chat.changes.collapse' : 'chat.changes.expand')}
                style={s.last}
                onPress={() => setClosed(allOpen ? new Set(folders) : new Set())}
              />
            )
          : null}
        <Button
          label={tr('chat.changes.review')}
          variant="ghost"
          size="sm"
          edge="end"
          style={[s.middle, !(open && folders.length) && s.last]}
          onPress={() => router.push({ pathname: '/changes', params: { path: workdir, chat: thread.id } })}
        />
      </View>

      <View style={s.list}>
        {rows.map(({ node, depth, open: isOpen }, i) => {
          const f = node.file
          const outside = !!f && !f.inside
          return (
            <ListRow
              key={node.path}
              title={node.name}
              titleTone={outside ? 'subtle' : 'fg'}
              level={depth}
              lines={lines[i]}
              leading={f ? <FileText size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} /> : <FolderIcon />}
              detail={`+${node.add} −${node.del}`}
              trailing={f && opening === f.path ? <Spinner size={14} label={tr('git.diff.reading')} /> : undefined}
              accessory="none"
              expanded={f ? undefined : isOpen}
              accessibilityHint={f ? tr('chat.changes.open', { path: node.path }) : undefined}
              onPress={outside ? undefined : () => (f ? void openFile(f) : toggle(node.path))}
            />
          )
        })}
      </View>

      <Sheet visible={!!recorded} onClose={() => setRecorded(null)} title={recorded ? baseName(recorded.file.path) : ''}>
        {recorded ? <RecordedEdits recorded={recorded} parts={message.parts} childMessages={childMessages} /> : null}
      </Sheet>
    </View>
  )
}

function RecordedEdits({ recorded, parts, childMessages }: { recorded: Recorded; parts: Message['parts']; childMessages: (id: string) => Message[] }) {
  const tr = useT()
  const s = useStyles()
  const lines = useMemo(() => editsOf(parts, recorded.file.path, childMessages), [parts, recorded.file.path])
  const why = recorded.why === 'committed' ? tr('m.chat.noChangeLeft') : recorded.why === 'untracked-folder' ? tr('m.chat.noRepository') : ''
  const then = tr(lines.length ? 'm.chat.recorded' : 'm.chat.notRecorded')
  return (
    <View style={s.sheet}>
      {recorded.error ? <Banner tone="error" title={tr('m.chat.gitFailed')} message={recorded.error} /> : null}
      <Text variant="mono" tone="subtle" selectable>{recorded.file.path}</Text>
      <Text variant="bodySm" tone="muted">{why ? `${why} ${then}` : then}</Text>
      {lines.length ? <ChatDiff lines={lines} style={s.diff} /> : null}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  // Where both do not fit on one line, Review goes under what changed.
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[1] },
  /** The first of the buttons at the end. */
  last: { marginLeft: 'auto' },
  sum: {
    flexShrink: 1,
    maxWidth: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space[1],
    minHeight: height.row,
    marginLeft: -edge.fill,
    paddingHorizontal: edge.fill,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  pressed: { backgroundColor: t.colors.bgHover },
  counts: { flexShrink: 0 },
  chevron: { flexShrink: 0 },
  turned: { transform: [{ rotate: '90deg' }] },
  label: { flexShrink: 1 },
  middle: { alignSelf: 'center' },
  // The kit's rows keep the edges themselves.
  list: { marginHorizontal: -edge.start },
  sheet: { gap: space[3] },
  diff: { marginHorizontal: -edge.fill },
}))

import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import { Ellipsis } from 'lucide-react-native'
import { ChatDiff } from '@/chat'
import { splitPath } from '@/chat/ChangeRow'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { diffOf } from '@/remote/gitBatch/changes'
import { changes, useFolder } from '@/screens/changes'
import { FileMenu } from '@/screens/changes/FileMenu'
import { reasonOf } from '@/screens/changes/folder'
import { sections } from '@/screens/changes/rows'
import { makeStyles, space } from '@/theme'
import { Banner, Button, edge, IconButton, Status, Text } from '@/ui'

/**
 * One changed file's diff, the whole screen, scrolling both ways (lines never wrap). `staged` picks the side ('1' what
 * is staged, '0' what is not) and brings the file's menu; without it both are shown together, as a chat opens it.
 */
export default function DiffScreen() {
  const s = useStyles()
  const tr = useT()
  const router = useRouter()
  const { path = '', file = '', staged } = useLocalSearchParams<{ path: string; file: string; staged?: string }>()
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [menu, setMenu] = useState(false)
  const side = staged === '1' ? 'staged' : staged === '0' ? 'changes' : null
  const { known, notice } = useFolder(path)
  // What a conflict needs is asked where its file is listed.
  const row = side && known ? sections(known)[side].find(r => r.path === file) ?? null : null

  useFocusEffect(useCallback(() => {
    let alive = true
    const read = side ? diffOf(backend, path, file, side === 'staged') : backend.gitDiff(path, file)
    read.then(
      (d) => { if (alive) { setText(d); setError(null) } },
      (e) => { if (alive) setError(reasonOf(e)) },
    )
    // Opened by itself: what can be done with the file is in the folder's status.
    if (side && changes.store.getState().folders[path]?.known === undefined) void changes.refresh(path)
    return () => { alive = false }
  }, [path, file, side, attempt]))

  const { name, dir } = splitPath(file)
  return (
    <View style={s.screen}>
      <Stack.Screen
        options={{
          title: name,
          headerTitle: () => (
            <View style={s.title} accessibilityRole="header">
              <Text variant="label" numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.2}>{name}</Text>
              {dir ? <Text variant="caption" tone="subtle" numberOfLines={1} ellipsizeMode="head" maxFontSizeMultiplier={1.2}>{dir}</Text> : null}
            </View>
          ),
          headerRight: row ? () => <IconButton icon={Ellipsis} label={tr('git.diff.actions')} onPress={() => setMenu(true)} /> : undefined,
        }}
      />
      {side && notice?.tone === 'error' ? <Banner tone="error" title={notice.title?.()} message={notice.text()} onDismiss={() => changes.say(path, null)} style={s.banner} /> : null}
      {error
        ? (
            <Banner
              tone="error"
              title={tr('m.tools.noDiffHere')}
              message={error}
              action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => { setError(null); setAttempt(n => n + 1) }} />}
              style={s.banner}
            />
          )
        : text === null ? <Status label={tr('git.diff.reading')} tone="busy" style={s.wait} /> : null}
      {text === null ? null : <ChatDiff text={text} fill />}
      {/* Done with this side of the file, there is nothing left to show here. */}
      <FileMenu path={path} row={row} visible={menu} onClose={() => setMenu(false)} onDone={() => { if (router.canGoBack()) router.back() }} />
    </View>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgInset },
  title: { alignItems: 'center', maxWidth: 240 },
  banner: { marginHorizontal: edge.start, marginVertical: space[3] },
  wait: { paddingHorizontal: edge.start, paddingVertical: space[3] },
}))

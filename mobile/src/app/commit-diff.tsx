import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { baseName } from '~/utils/paths'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Banner, Button, edge, Status, Text } from '@/ui'
import { ChatDiff } from '@/chat'
import { backend } from '@/remote'
import { readCommitDiff } from '@/remote/gitBatch/graph'
import { messageOf } from '@/screens/names'

/** What a commit changed in one file, the whole screen, scrolling both ways (the desktop's `GitCommitDiffPane.vue`). */
export default function CommitDiffScreen() {
  const tr = useT()
  const s = useStyles()
  const { path = '', hash = '', file = '' } = useLocalSearchParams<{ path: string; hash: string; file: string }>()
  const [text, setText] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    setText(null)
    setError('')
    readCommitDiff(backend, path, hash, file).then(
      (d) => { if (alive) setText(d) },
      (e) => { if (alive) setError(messageOf(e)) },
    )
    return () => { alive = false }
  }, [path, hash, file, attempt])

  const where = [hash.slice(0, 7), file.slice(0, Math.max(0, file.lastIndexOf('/')))].filter(Boolean).join(' · ')
  return (
    <View style={s.screen}>
      <Stack.Screen
        options={{
          title: baseName(file),
          headerTitle: () => (
            <View style={s.title} accessible accessibilityRole="header" accessibilityLabel={`${baseName(file)}, ${where}`}>
              <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2}>{baseName(file)}</Text>
              <Text variant="mono" tone="subtle" numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.2}>{where}</Text>
            </View>
          ),
        }}
      />
      {error
        ? (
            <Banner
              tone="error"
              title={tr('m.tools.noDiffHere')}
              message={error}
              action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => setAttempt(n => n + 1)} />}
              style={s.box}
            />
          )
        : text === null ? <Status label={tr('git.diff.reading')} tone="busy" style={s.wait} /> : <ChatDiff text={text} fill />}
    </View>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgInset },
  title: { alignItems: 'center', maxWidth: 240 },
  wait: { paddingHorizontal: edge.start, paddingVertical: space[3] },
  box: { marginHorizontal: edge.start, marginVertical: space[3] },
}))

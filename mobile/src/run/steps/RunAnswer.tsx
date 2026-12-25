import { useEffect, useState } from 'react'
import { Linking, View } from 'react-native'
import * as Clipboard from 'expo-clipboard'
import { Check, Copy, GitPullRequest } from 'lucide-react-native'
import { formatCost } from '~/utils/orchestratorView'
import { redactCredentials } from '~/utils/runRedaction'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import { formatDuration } from '@/chat/time'
import { teamLink } from '@/remote/teamWorkflow'
import { makeStyles, space } from '@/theme'
import { Button, haptic, height, IconButton, Text } from '@/ui'
import type { RunData } from '../data'
import { RunPicture } from '../RunPicture'
import { setRunView } from '../view'
import type { PhoneRunWords } from '../words'

/** The team's last word as the answer to the goal: the summary, its latest pictures, what it took, and what can be done with it. */
export function RunAnswer({ data, words: { t } }: { data: RunData; words: PhoneRunWords }) {
  const { run, stats, path } = data
  const s = useStyles()
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 1500)
    return () => clearTimeout(timer)
  }, [copied])
  if (run.status !== 'done' || !run.summary) return null
  const summary = redactCredentials(run.summary)
  const shots = data.groups.map(g => g.at(-1)!).filter(x => x.file).slice(-4).reverse()
  const number = run.phases.findLast(p => p.delivery?.pull)?.delivery?.pull?.number
  const pull = number ? teamLink(run, 'pull', number) : null
  const took = [stats.activeMs >= 1000 ? formatDuration(stats.activeMs) : '', formatCost(stats.costUsd) ?? ''].filter(Boolean).join(' · ')
  return (
    <View style={s.answer}>
      <ChatMarkdown text={summary} base={path} />
      {shots.length ? <View style={s.shots}>{shots.map(x => <View key={x.id} style={s.shot}><RunPicture path={path} shot={x} /></View>)}</View> : null}
      <Button
        label={data.shots.length ? t('teamUI.allMade', undefined, data.shots.length) : t('teamUI.allReports')}
        variant="ghost"
        edge="start"
        onPress={() => setRunView(run.id, { look: 'made', only: '' })}
      />
      <View style={s.foot}>
        <Text variant="caption" tone="subtle" tabular style={s.took}>{took}</Text>
        <IconButton
          icon={copied ? Check : Copy}
          label={copied ? t('common.actions.copied') : t('teamUI.copySummary')}
          edge={pull ? undefined : 'end'}
          onPress={() => { void Clipboard.setStringAsync(summary).then(() => { haptic('success'); setCopied(true) }, () => {}) }}
        />
        {pull ? <IconButton icon={GitPullRequest} label={t('teamUI.openPull', { n: number! })} edge="end" onPress={() => { Linking.openURL(pull).catch(() => {}) }} /> : null}
      </View>
    </View>
  )
}

const useStyles = makeStyles(() => ({
  answer: { gap: space[2] },
  shots: { flexDirection: 'row', flexWrap: 'wrap', gap: space[2] },
  shot: { flexBasis: '47%', flexGrow: 1, maxWidth: '48.8%' },
  foot: { flexDirection: 'row', alignItems: 'center', minHeight: height.row },
  took: { flex: 1 },
}))

import { View } from 'react-native'
import type { Capture } from '~/utils/runWorkspace'
import { makeStyles, space } from '@/theme'
import { edge, Text } from '@/ui'
import { RunPicture } from '../RunPicture'
import type { PhoneRunWords } from '../words'

/** The pictures a run took, two beside each other; pictures of the same thing stand together, before and after. A tap shows one full screen. */
export function ResultPictures({ groups, path, words, phaseOf }: {
  groups: readonly Capture[][]
  path: string
  words: PhoneRunWords
  phaseOf: (id: string) => string
}) {
  const { t } = words
  const s = useStyles()
  return (
    <View style={s.all}>
      {groups.map((g) => {
        const last = g.at(-1)!
        const pair = g.length > 1
        const under = [phaseOf(last.phase), last.stale ? t('runUI.outdated') : ''].filter(Boolean).join(' · ')
        return (
          <View key={last.id} style={pair ? s.group : s.one}>
            {pair
              ? (
                  <View style={s.row}>
                    {g.map((shot, i) => (
                      <View key={shot.id} style={s.one}>
                        <RunPicture path={path} shot={shot} />
                        <Text variant="caption" tone="subtle" tabular>
                          {g.length === 2 ? t(i ? 'm.runViews.after' : 'm.runViews.before') : t('teamUI.view.of', { n: i + 1, total: g.length })}
                        </Text>
                      </View>
                    ))}
                  </View>
                )
              : <RunPicture path={path} shot={last} />}
            <View>
              <Text variant="bodySm" numberOfLines={2}>{last.title}</Text>
              <Text variant="caption" tone={last.stale ? 'waiting' : 'subtle'} numberOfLines={2}>{under}</Text>
            </View>
          </View>
        )
      })}
    </View>
  )
}

const useStyles = makeStyles(() => ({
  all: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[3], rowGap: space[4], paddingHorizontal: edge.start, paddingTop: space[1], paddingBottom: space[4] },
  one: { flexBasis: '45%', flexGrow: 1, minWidth: 0, gap: space[1] },
  group: { width: '100%', gap: space[1] },
  row: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[3], rowGap: space[2] },
}))

import { useState } from 'react'
import { View } from 'react-native'
import { Users } from 'lucide-react-native'
import { runBrief } from '~/utils/runBrief'
import { runBriefText } from '~/utils/runBriefText'
import { makeStyles, space, useTheme } from '@/theme'
import { icon, Level, ListRow, ListSection, Text } from '@/ui'
import type { RunData } from '../data'
import { useRunNav } from '../nav'
import type { PhoneRunWords } from '../words'
import { lookupOf } from './lookup'

/** How far the run is and what goes on now (the desktop's `OrchestratorBrief.vue`), and who is at it. A run that is done says so with its result. */
export function RunProgress({ data, words }: { data: RunData; words: PhoneRunWords }) {
  const { run, stats } = data
  const { t } = words
  const s = useStyles()
  const [folded, setFolded] = useState(false)
  if (run.status === 'draft') return null
  const brief = runBrief(run, stats)
  const text = runBriefText(run, stats, brief, { ...words, t: lookupOf(t) })
  const { tasks, findings, phasesDone, phasesTotal } = stats
  // Two sentences at most: what goes on now, and the last thing finished while there is room for it.
  const says = (text.now.length < 2 ? [text.finished, ...text.now] : text.now.slice(0, 2)).filter(Boolean).join(' ')
  return (
    <View style={s.all}>
      {brief.percent === 100
        ? null
        : (
            <View style={s.progress}>
              <ListSection
                title={t('orchestrator.brief.title')}
                line={false}
                folded={folded}
                onToggleFold={() => setFolded(!folded)}
                aside={brief.percent !== null ? <Text variant="caption" tone="subtle" tabular>{brief.percent}%</Text> : undefined}
              >
                {null}
              </ListSection>
              {brief.percent !== null ? <Level label={t('orchestrator.brief.title')} percent={brief.percent} tone="progress" /> : null}
              {folded
                ? null
                : (
                    <View style={s.says}>
                      {says ? <Text variant="bodySm" selectable>{says}</Text> : null}
                      {phasesTotal
                        ? (
                            <Text variant="caption" tone="subtle" tabular>
                              {[
                                t('orchestrator.brief.phases', { n: phasesDone, total: phasesTotal }),
                                tasks.total ? t('orchestrator.brief.tasks', { n: tasks.done, total: tasks.total }) : '',
                              ].filter(Boolean).join(' · ')}
                              {tasks.failed ? <Text variant="caption" tone="error" tabular>{` · ${t('orchestrator.brief.failed', { n: tasks.failed })}`}</Text> : null}
                              {findings.open ? <Text variant="caption" tone="waiting" tabular>{` · ${t('orchestrator.brief.findings', { n: findings.open }, findings.open)}`}</Text> : null}
                            </Text>
                          )
                        : null}
                    </View>
                  )}
            </View>
          )}
      <TeamRow data={data} words={words} />
    </View>
  )
}

/** Who works or waits for the person now. Opens the team. */
function TeamRow({ data: { run, stats, steps, path }, words }: { data: RunData; words: PhoneRunWords }) {
  const { t } = words
  const theme = useTheme()
  const s = useStyles()
  const nav = useRunNav(path, run.id)
  const all = [...steps.all.values()]
  const busy = (id: string, state: 'run' | 'wait') => all.some(x => x.state === state && words.doer(x) === id)
  const live = run.status === 'running'
  const waiting = stats.personas.filter(p => live && (p.state === 'waiting' || busy(p.id, 'wait')) || run.decisions?.some(d => d.status === 'pending' && d.persona === p.id))
  const working = live ? stats.personas.filter(p => !waiting.includes(p) && (p.state === 'working' || busy(p.id, 'run'))) : []
  const names = (list: typeof waiting) => list.map(p => words.who(p.id)).join(', ')
  return (
    <View style={s.team}>
      <ListRow
        title={t('orchestrator.overview.team')}
        subtitle={[
          waiting.length ? t('m.run.waitingForYou', { names: names(waiting) }) : '',
          working.length ? t('m.run.working', { names: names(working) }) : '',
        ].filter(Boolean).join(' · ') || undefined}
        subtitleTone={waiting.length ? 'waiting' : 'subtle'}
        subtitleLines={2}
        leading={<Users size={icon.size} strokeWidth={icon.stroke} color={theme.colors.fgSubtle} />}
        detail={String(run.personas.length)}
        onPress={nav.people}
      />
    </View>
  )
}

const useStyles = makeStyles(() => ({
  all: { gap: space[2] },
  progress: { gap: space[1] },
  says: { gap: space[1], paddingTop: space[1] },
  team: { marginHorizontal: -space[4] },
}))

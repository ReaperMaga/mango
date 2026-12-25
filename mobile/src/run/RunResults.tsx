import { useState } from 'react'
import { View } from 'react-native'
import type { Evidence, Phase } from '~/types/orchestration'
import { graphTitle } from '~/utils/runGraph'
import { redactCredentials } from '~/utils/runRedaction'
import { evidenceTitle, runResults } from '~/utils/runResults'
import { closeId, phaseStepId } from '~/utils/runSteps'
import { ChatMarkdown } from '@/chat/ChatMarkdown'
import type { Key } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { edge, ListRow, ListSection, Select, Text } from '@/ui'
import { CheckRow } from './CheckRows'
import { RunBody } from './RunBody'
import { useRunNav, type RunPartProps } from './nav'
import { PullRow } from './step/Delivery'
import { filePatches } from './step/facts'
import { DiffSheet } from './step/Files'
import { setRunView, useRunView } from './view'
import { EvidenceDetail } from './views/EvidenceDetail'
import { ResultPictures } from './views/ResultPictures'
import { UnfoldRow } from './views/UnfoldRow'
import { useRunWords } from './words'

/** So many paths are listed; a longer list is read in Changes. */
const MAX_FILES = 100

/** What a run made (the desktop's `OrchestratorMade.vue`): its last word, pictures, checks, test runs, reports, files with their diffs, pull requests. One phase or all, newest first. */
export function RunResults({ data, team }: RunPartProps) {
  const { run, steps, path } = data
  const s = useStyles()
  const words = useRunWords(data)
  const { t } = words
  const nav = useRunNav(path, run.id)
  const made = runResults(run, data.groups, useRunView(run.id).only)
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [file, setFile] = useState<string | null>(null)
  const toggle = (id: string) => setOpened((old) => {
    const next = new Set(old)
    if (!next.delete(id)) next.add(id)
    return next
  })
  const fold = (id: string) => ({ open: opened.has(id), onToggle: () => toggle(id) })
  const phaseOf = (id: string) => words.phaseName(run.phases.find(p => p.id === id))
  const taskStep = (task: string) => [...steps.all.values()].find(x => x.task === task)?.id
  /** Where a phase's checks are read: its end, or the phase while it has none. */
  const checksAt = (p: Phase) => (steps.all.has(closeId(p.id)) ? closeId(p.id) : phaseStepId(p.id))
  const titleOf = (p: Phase, e: Evidence) => redactCredentials(evidenceTitle(p, e) || t(`runUI.${e.source}`))
  const detail = (p: Phase, e: Evidence) => <EvidenceDetail data={data} phase={p} evidence={e} words={words} named onStep={nav.step} />
  const count = (text: string | number) => <Text variant="caption" tone="subtle" tabular>{text}</Text>
  const none = (key: Key) => <Text variant="bodySm" tone="muted" style={s.none}>{t(key)}</Text>
  const reported = made.reports.length + made.documents.length
  const files = made.files.slice(0, MAX_FILES)
  const more = made.files.length - files.length

  return (
    <RunBody onRefresh={team.reload}>
      <View style={s.head}>
        <Text variant="headline" accessibilityRole="header">{t('teamUI.made.title')}</Text>
        {made.begun.length > 1
          ? (
              <View style={s.filter}>
                <Select
                  label={t('runUI.phase')}
                  labelHidden
                  value={made.only?.id ?? ''}
                  options={[{ value: '', label: t('teamUI.made.all') }, ...made.begun.map(p => ({ value: p.id, label: words.phaseName(p) }))]}
                  onChange={only => setRunView(run.id, { only })}
                />
              </View>
            )
          : null}
      </View>
      {made.summary ? <ChatMarkdown text={redactCredentials(made.summary)} base={path} /> : null}

      <ListSection title={t('teamUI.made.pictures')} aside={made.count ? count(made.count) : undefined}>
        {made.pictures.length
          ? <ResultPictures groups={made.pictures} path={path} words={words} phaseOf={phaseOf} />
          : none(made.only ? 'teamUI.made.noneHere' : 'teamUI.made.noPictures')}
      </ListSection>

      <ListSection title={t('teamUI.made.checks')} aside={made.checks.length ? count(t('teamUI.proven', { n: made.proven, total: made.checks.length })) : undefined}>
        {made.checks.length
          ? made.checks.map(c => <CheckRow key={c.key} check={c} where={words.phaseName(c.phase)} onPress={() => nav.step(checksAt(c.phase))} />)
          : none('teamUI.made.noChecks')}
      </ListSection>

      {made.tests.length
        ? (
            <ListSection title={t('teamUI.made.tests')} aside={count(made.tests.length)}>
              {made.tests.map(({ p, e }) => (
                <UnfoldRow
                  key={p.id + e.id}
                  title={e.command ? redactCredentials(e.command) : titleOf(p, e)}
                  mono
                  titleLines={3}
                  subtitle={[e.stale ? t('runUI.outdated') : e.exit != null ? t('runUI.exit', { n: e.exit }) : t('runUI.unverified'), phaseOf(p.id)].join(' · ')}
                  subtitleTone={e.stale || e.exit == null ? 'waiting' : e.exit ? 'error' : 'subtle'}
                  subtitleLines={2}
                  {...fold(p.id + e.id)}
                >
                  {detail(p, e)}
                </UnfoldRow>
              ))}
            </ListSection>
          )
        : null}

      <ListSection title={t('teamUI.made.reports')} aside={reported ? count(reported) : undefined}>
        {made.reports.map(({ p, task }) => {
          const step = taskStep(task.id)
          return (
            <ListRow
              key={p.id + task.id}
              title={graphTitle(task.title)}
              titleLines={2}
              subtitle={[words.who(task.persona), phaseOf(p.id)].filter(Boolean).join(' · ')}
              subtitleLines={2}
              onPress={step ? () => nav.step(step) : undefined}
            />
          )
        })}
        {made.documents.map(({ p, e }) => (
          <UnfoldRow
            key={p.id + e.id}
            title={titleOf(p, e)}
            titleLines={2}
            subtitle={[words.who(e.actor), phaseOf(p.id)].filter(Boolean).join(' · ')}
            subtitleLines={2}
            {...fold(p.id + e.id)}
          >
            {detail(p, e)}
          </UnfoldRow>
        ))}
        {reported ? null : none('teamUI.made.none')}
      </ListSection>

      <ListSection title={t('teamUI.made.files')}>
        {files.length
          ? (
              <UnfoldRow title={t('teamUI.made.changed')} value={String(made.files.length)} {...fold('files')} rows>
                {files.map(f => <ListRow key={f} title={redactCredentials(f)} mono titleLines={2} level={1} accessibilityHint={t('m.runStep.openDiff')} onPress={() => setFile(f)} />)}
                {more > 0 ? <Text variant="caption" tone="subtle" style={s.none}>{t('m.runViews.moreFiles', { n: more }, more)}</Text> : null}
              </UnfoldRow>
            )
          : <ListRow title={t('teamUI.made.changed')} detail="0" />}
        {made.commits.length
          ? (
              <UnfoldRow title={t('teamUI.made.commits')} value={String(made.commits.length)} {...fold('commits')} rows>
                {made.commits.map(c => (
                  <ListRow
                    key={c.phase.id}
                    title={words.phaseName(c.phase)}
                    titleLines={2}
                    level={1}
                    subtitle={c.head?.slice(0, 10)}
                    subtitleMono
                    onPress={() => nav.step(checksAt(c.phase))}
                  />
                ))}
              </UnfoldRow>
            )
          : <ListRow title={t('teamUI.made.commits')} detail="0" />}
        {made.phases.map(p => <PullRow key={p.id} run={run} phase={p} t={t} where={words.phaseName(p)} />)}
        <DiffSheet
          path={file}
          parts={file === null ? [] : filePatches(made.phases, file).map(({ phase, patch }) => ({ title: words.phaseName(phase), patch }))}
          onClose={() => setFile(null)}
        />
      </ListSection>
    </RunBody>
  )
}

const useStyles = makeStyles(() => ({
  head: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: space[4], rowGap: space[2] },
  filter: { flexGrow: 1, flexBasis: 180, maxWidth: '100%' },
  none: { paddingHorizontal: edge.start, paddingBottom: space[3] },
}))

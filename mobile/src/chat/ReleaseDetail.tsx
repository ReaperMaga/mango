import { useState, type ReactNode } from 'react'
import { Linking, View } from 'react-native'
import { Download } from 'lucide-react-native'
import type { ForgeProvider, GhRun, GhRunJob } from '~/types/ipc'
import { capital } from '~/utils/forge'
import { entryState, firstFailure, groupAssets, isActive, jobSummary, sortJobs, totalDownloads, type ReleaseEntry, type Tone } from '~/utils/releaseRuns'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, ListRow, ListSection, Status, Text, edge, icon, type StatusTone, type TextTone } from '@/ui'
import { useTextGrowth } from '@/ui/metrics'
import type { Release } from '@/remote/releases'
import type { RunRead } from '@/state/releases'
import { Fact, StateEnd } from '@/screens/EnvActions'
import { ChatMarkdown } from './ChatMarkdown'
import {
  agoWords, byline, downloadsText, entryTitle, eventWord, githubLink, jobTook, jobsLine, platformText, releaseMarks, runEta, runTitle, runTook, sizeText,
} from './releases'
import { releaseState, runState } from './runState'
import { useNow } from './time'

type OpenJob = (job: GhRunJob, workflow: string) => void

const SUMMARY_TONE: Record<Tone, TextTone> = { running: 'running', done: 'subtle', error: 'error', idle: 'subtle' }

/**
 * One workflow run or pipeline (the desktop's `ActionsRun.vue`): its state, branch and commit, what started it and how
 * long it took, then its jobs.
 */
export function RunDetail({ run, read, runs, provider, onOpenJob }: {
  run: GhRun
  /** Its jobs, as last read. */
  read: RunRead | undefined
  /** The runs listed, to tell how long a run of this workflow usually takes. */
  runs: GhRun[]
  provider: ForgeProvider
  onOpenJob: OpenJob
}) {
  const s = useStyles()
  const tr = useT()
  const now = useNow(1000)
  const jobs = sortJobs(read?.detail?.jobs ?? [])
  const active = isActive(run.state)
  const took = runTook(run, now)
  const state = runState(run.state)
  return (
    <>
      <Head
        title={runTitle(run, provider)}
        state={state}
        more={run.attempt > 1 ? tr('actions.attempt', { n: run.attempt }) : undefined}
      />
      <ListSection line={false}>
        {run.headBranch ? <Fact label={tr('releases.fact.branch')} value={run.headBranch} mono /> : null}
        {run.headSha ? <Fact label={tr('releases.fact.commit')} value={run.headSha.slice(0, 7)} mono /> : null}
        <Fact label={tr('actions.fact.started')} value={[agoWords(run.createdAt, now), eventWord(run.event)].filter(Boolean).join(', ')} />
        {took ? <Fact label={tr(active ? 'actions.fact.running' : 'actions.fact.took')} value={took} /> : null}
      </ListSection>
      <Outlook run={run} runs={runs} jobs={jobs} now={now} provider={provider} failed={run.state === 'failure'} />
      {read?.error ? <Banner tone="error" message={tr('releases.runError', { error: sayText(read.error, tr) })} /> : null}
      <ListSection title={tr('actions.jobs')} aside={jobs.length ? <Text variant="caption" tone="subtle" tabular>{jobs.length}</Text> : undefined}>
        {jobs.map(j => <JobRow key={j.id} job={j} now={now} onPress={() => onOpenJob(j, run.workflow)} />)}
        {!read?.detail && !read?.error
          ? <View style={s.line}><Status label={tr('actions.reading')} tone="busy" /></View>
          : !jobs.length && !read?.error ? <Text variant="bodySm" tone="subtle" style={s.line}>{tr('actions.noJobs')}</Text> : null}
      </ListSection>
    </>
  )
}

export interface ReleaseDetailProps {
  entry: ReleaseEntry
  /** Its run with jobs, as last read. */
  read: RunRead | undefined
  /** The repository's recent runs, to tell how long a build usually takes. */
  runs: GhRun[]
  latest: boolean
  onOpenJob: OpenJob
  /** The project's server: files open only from it. */
  host?: string
  provider: ForgeProvider
}

/**
 * One release, or a release build that has no release yet (the desktop's `ReleasesItem.vue`): its
 * state, tag and commit, the workflow run that builds it with its jobs (a job opens its log), then
 * its files by platform and its notes. The notes are GitHub's or GitLab's Markdown drawn by
 * `ChatMarkdown`: no HTML, http(s) links only, no pictures fetched from the web. Files open only from
 * the project's own server (github.com, or its GitLab server).
 */
export function ReleaseDetail({ entry, read, runs, latest, onOpenJob, host, provider }: ReleaseDetailProps) {
  const t = useTheme()
  const s = useStyles()
  const tr = useT()
  const now = useNow(1000)
  const release: Release | null = entry.kind === 'release' ? entry.release as Release : null
  const run = read?.detail?.run ?? entry.run
  const jobs = sortJobs(read?.detail?.jobs ?? [])
  const shown = { ...entry, run } as ReleaseEntry
  const state = releaseState(shown)
  const active = !!run && isActive(run.state)
  const took = run ? runTook(run, now) : null
  const downloads = release ? totalDownloads(release.assets) : 0
  const assets = release ? groupAssets(release.assets) : null
  const flow = tr(provider === 'gitlab' ? 'releases.fact.pipeline' : 'releases.fact.workflow')

  const tone = jobs.length ? jobSummary(jobs).tone : null
  // GitLab's pipelines have no name of their own; the heading says "Pipeline" already.
  const summary = tone ? (run && !(provider === 'gitlab' && run.workflow === 'Pipeline') ? `${run.workflow} · ${jobsLine(jobs)}` : capital(jobsLine(jobs))) : null
  // The jobs open by themselves while anything is not green; the person's own choice sticks.
  const [choice, setChoice] = useState<boolean | null>(null)
  const open = choice ?? (tone !== null && tone !== 'done')

  return (
    <>
      <Head
        title={entryTitle(entry)}
        state={state}
        more={release ? releaseMarks(release, latest).filter(w => w !== state.word).join(' · ') : undefined}
        by={byline(shown, now)}
      />
      <ListSection line={false}>
        {release
          ? <Fact label={tr('releases.fact.tag')} value={release.tag} mono />
          : run?.headBranch ? <Fact label={tr(entry.kind === 'run' && entry.why === 'trial' ? 'releases.fact.branch' : 'releases.fact.tag')} value={run.headBranch} mono /> : null}
        {release?.target ? <Fact label={tr('m.builds.from')} value={release.target} mono /> : null}
        {run?.headSha
          ? (
              <ListRow
                title={tr('releases.fact.commit')}
                subtitle={run.title || undefined}
                subtitleLines={2}
                trailing={<Text variant="mono" tone="muted" selectable>{run.headSha.slice(0, 7)}</Text>}
              />
            )
          : null}
      </ListSection>
      {read?.error ? <Banner tone="error" message={tr('releases.runError', { error: sayText(read.error, tr) })} /> : null}
      {run ? <Outlook run={run} runs={runs} jobs={jobs} now={now} provider={provider} failed={entryState(shown).tone === 'error'} draft={release?.draft} /> : null}

      {run
        ? (
            <ListSection
              title={flow}
              aside={(
                <Text variant="caption" tone={tone ? SUMMARY_TONE[tone] : 'subtle'} numberOfLines={1} tabular style={s.summary}>
                  {summary
                    ? took && !active ? tr('releases.summary.took', { summary, took }) : summary
                    : read?.loading ? tr('releases.reading', { workflow: run.workflow }) : run.workflow}
                </Text>
              )}
              folded={!!summary && !open}
              onToggleFold={summary ? () => setChoice(!open) : undefined}
            >
              {jobs.map(j => <JobRow key={j.id} job={j} now={now} onPress={() => onOpenJob(j, run.workflow || tr('releases.workflow'))} />)}
            </ListSection>
          )
        : read?.none
          ? <Text variant="bodySm" tone="subtle">{tr(provider === 'gitlab' ? 'm.builds.noRunGitlab' : 'm.builds.noRunGithub')}</Text>
          : null}

      {release && assets
        ? (
            <>
              <ListSection
                title={tr('releases.filesTitle')}
                aside={assets.files ? <Text variant="caption" tone="subtle" tabular>{[assets.files, downloads ? downloadsText(downloads) : null].filter(Boolean).join(' · ')}</Text> : undefined}
              >
                {assets.groups.flatMap(g => g.rows.map(({ asset }) => {
                  const link = asset.state === 'uploaded' ? githubLink(asset.url, host) : null
                  // GitLab does not say how big a file is.
                  const size = asset.state !== 'uploaded' ? tr('releases.uploading') : asset.size ? sizeText(asset.size) : null
                  const facts = [platformText(g.platform), size].filter(Boolean).join(' · ')
                  return (
                    <ListRow
                      key={asset.name}
                      title={asset.name}
                      mono
                      subtitle={facts}
                      leading={<Download size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
                      accessory="none"
                      accessibilityLabel={[asset.name, facts, asset.downloads ? downloadsText(asset.downloads) : null].filter(Boolean).join(', ')}
                      accessibilityHint={link ? tr('m.builds.opensFile') : undefined}
                      onPress={link ? () => { Linking.openURL(link).catch(() => {}) } : undefined}
                    />
                  )
                }))}
                {assets.groups.length ? null : <Text variant="bodySm" tone="subtle" style={s.line}>{tr(active ? 'releases.filesComing' : 'releases.noFiles')}</Text>}
              </ListSection>
              <ListSection title={tr('releases.notes')}>
                {release.body.trim()
                  ? <View style={s.notes}><ChatMarkdown text={release.body} /></View>
                  : <Text variant="bodySm" tone="subtle" style={s.line}>{tr(release.draft ? 'releases.noNotesYet' : 'releases.noNotes')}</Text>}
              </ListSection>
            </>
          )
        : <Text variant="caption" tone="subtle">{tr(entry.kind === 'run' && entry.why === 'trial' ? 'releases.trialNote' : `releases.soonNote.${provider}`)}</Text>}
    </>
  )
}

/** What it is, how it stands (a dot and a word) and what else there is to know about it in a word. */
function Head({ title, state, more, by }: { title: string; state: { word: string; tone: StatusTone }; more?: string; by?: ReactNode }) {
  const s = useStyles()
  return (
    <View style={s.head}>
      <Text variant="headline" selectable accessibilityRole="header">{title}</Text>
      <View style={s.state}>
        <Status label={state.word} tone={state.tone} />
        {more ? <Text variant="caption" tone="subtle">{more}</Text> : null}
      </View>
      {by ? <Text variant="caption" tone="subtle">{by}</Text> : null}
    </View>
  )
}

/** About when a running build ends; or which job broke a failed one, and what running it again does. */
function Outlook({ run, runs, jobs, now, provider, failed, draft }: {
  run: GhRun; runs: GhRun[]; jobs: GhRunJob[]; now: number; provider: ForgeProvider; failed: boolean; draft?: boolean
}) {
  const tr = useT()
  const eta = runEta(run, runs, now)
  if (eta) return <Text variant="caption" tone="subtle">{eta}</Text>
  const job = failed ? firstFailure(jobs) : null
  if (!job) return null
  return (
    <Text variant="bodySm" tone="muted" selectable>
      {[tr('releases.jobFailed', { job: job.name }), draft ? tr('releases.stillDraft') : null, tr(`releases.rerunHint.${provider}`)].filter(Boolean).join(' ')}
    </Text>
  )
}

/** One job: its name, state and time. With large text the time goes below, so the name keeps its room. */
function JobRow({ job, now, onPress }: { job: GhRunJob; now: number; onPress: () => void }) {
  const tr = useT()
  const large = useTextGrowth() > 1.2
  const state = runState(job.state)
  const took = jobTook(job, now) ?? undefined
  return (
    <ListRow
      title={job.name}
      titleLines={2}
      subtitle={large ? took : undefined}
      detail={large ? undefined : took}
      trailing={<StateEnd label={state.word} tone={state.tone} />}
      accessibilityLabel={[job.name, state.word, took].filter(Boolean).join(', ')}
      accessibilityHint={tr('releases.showLog')}
      onPress={onPress}
    />
  )
}

const useStyles = makeStyles(() => ({
  head: { gap: space[1] },
  state: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[3] },
  // The heading keeps its word; the line about the jobs gives way.
  summary: { flexShrink: 1, maxWidth: '72%' },
  line: { paddingHorizontal: edge.start, paddingVertical: space[2] },
  notes: { paddingHorizontal: edge.start, paddingBottom: space[2] },
}))

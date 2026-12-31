import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Stack, useRouter, type Href } from 'expo-router'
import { ChevronDown, ChevronRight, Ellipsis } from 'lucide-react-native'
import type { Note } from '~/types/slices'
import { brokenOn, checkDetail, outputOf, partsOf, ranOn, runDetail, shownPath, sliceDetail, type CommandRow, type FindingRow, type SliceChat, type SliceCheck, type SliceDetail, type SlicePart } from '~/slices/detail'
import { mendable } from '~/slices/record'
import { AGENTS } from '~/types/chat'
import { checkTrouble, stageOf, underOf, type CheckRow, type Dot } from '~/slices/view'
import { plain } from '~/slices/words'
import { baseName } from '~/utils/paths'
import type { SliceTeam } from '@/remote/slices'
import { questionText } from '@/run/problem'
import { RunBody } from '@/run/RunBody'
import { Attached, Head } from '@/run/step/parts'
import type { TeamState } from '@/run/useTeam'
import { makeStyles, space, useTheme } from '@/theme'
import { AgentIcon, Banner, Button, edge, EmptyState, icon, IconButton, ListRow, ListSection, RipenessDot, Text } from '@/ui'
import { Folded, Inset, SaidText, SliceRowView, TONES } from './parts'
import { SliceDock } from './SliceDock'
import { SliceScreen } from './SlicePage'
import { SliceSheets } from './SliceSheets'
import { stepOffers } from './StepMenu'
import { useSliceView, type SliceView } from './useSliceView'

/**
 * What stands behind a slice (`<id>`), something that must be true (`check:<id>`), the whole run (`run`), and what happened
 * (`events`), from `~/slices/detail`. A slice has the run's box at its foot, about itself; a check only while it is asked about.
 */
export function SliceStepPage({ state, team, step }: { state: TeamState; team: SliceTeam; step: string }) {
  const v = useSliceView(state, team, step)
  const { run } = v
  const { t } = v.words
  const check = step.startsWith('check:') ? step.slice(6) : null
  const slice = run.slices.find(x => x.id === step)
  const dock = !run.archived && (slice || v.question || v.begun) ? <SliceDock v={v} /> : null
  return (
    <SliceScreen dock={dock}>
      <Stack.Screen
        options={{
          title: t(step === 'run' ? 'slices.side.run' : step === 'events' ? 'slices.menu.happened' : check === null ? 'm.slices.detail' : 'slices.mustBeTrue'),
          headerRight: stepOffers(v) ? () => <IconButton icon={Ellipsis} label={t('slices.more')} onPress={() => v.setSheet({ kind: 'more' })} /> : undefined,
        }}
      />
      <RunBody foot={!dock} onRefresh={state.reload}>
        {v.error && !dock ? <Banner tone="error" message={questionText(v.error, t)} onDismiss={v.dismiss} /> : null}
        {step === 'run' ? <Whole v={v} /> : step === 'events' ? <Events v={v} /> : check === null ? <Slice v={v} id={step} /> : <Check v={v} id={check} />}
      </RunBody>
      <SliceSheets v={v} />
    </SliceScreen>
  )
}

const Gone = ({ v }: { v: SliceView }) => <EmptyState title={v.words.t('m.slices.unknownPart')} />

/* ---------- a slice ---------- */

function Slice({ v, id }: { v: SliceView; id: string }) {
  const { run, words, now } = v
  const { t } = words
  const d = sliceDetail(run, id)
  if (!d) return <Gone v={v} />
  const chats = d.chats.filter(c => v.chat(c.who))
  const parts = partsOf(d, chats.length)
  const under = underOf(run, d.row)
  return (
    <>
      <Head title={d.title} under={under?.code === 'brings' ? under.text : plain(words.row(d.row, now))} status={d.row.dot} />
      {d.problems.length ? <ListSection title={t('slices.side.problems')}><Findings v={v} d={d} rows={d.problems} /></ListSection> : null}
      {d.checks.length ? <ListSection title={t('slices.mustBeTrue')}>{d.checks.map(c => <Proof key={c.id} v={v} check={c} />)}</ListSection> : null}
      {parts.front.length || parts.rest.length
        ? (
            <ListSection title={t('slices.side.more')}>
              {parts.front.map(p => <PartRow key={p} v={v} d={d} part={p} chats={chats} />)}
              {parts.rest.length ? <More title={t('slices.side.details')} flat>{parts.rest.map(p => <PartRow key={p} v={v} d={d} part={p} chats={chats} level={1} />)}</More> : null}
            </ListSection>
          )
        : null}
    </>
  )
}

/** One row of what else there is about a slice (`partsOf`), with what is behind it. */
function PartRow({ v, d, part, chats, level = 0 }: { v: SliceView; d: SliceDetail; part: SlicePart; chats: readonly SliceChat[]; level?: number }) {
  const { t } = v.words
  switch (part) {
    case 'commands': {
      const rows = ranOn(d)
      const failed = brokenOn(d).length
      return <More title={t('slices.side.commands')} count={rows.length} says={failed ? t('slices.side.someFailed', { n: failed }, failed) : undefined} level={level} flat><Commands v={v} rows={rows} level={level} /></More>
    }
    case 'fixed': return <More title={t('slices.side.fixedBefore')} count={d.over.length} level={level} flat><Findings v={v} d={d} rows={d.over} /></More>
    case 'files': return <More title={t('slices.side.files')} count={d.counts.files} level={level} flat><Files v={v} change={d.change} /></More>
    case 'pictures': return <More title={t('slices.side.pictures')} count={d.pictures.length} level={level}><Attached files={d.pictures} path={v.path} /></More>
    case 'chats': return <More title={t('slices.side.chats')} count={chats.length} level={level} flat>{chats.map(c => <ListRow key={c.who} title={t(`slices.side.${c.role}`)} level={level + 1} onPress={v.chat(c.who)} />)}</More>
    case 'said': return <More title={t('slices.side.yours')} count={d.words.length} level={level}>{d.words.map(n => <Words key={n.id} v={v} note={n} />)}</More>
    case 'did': return <More title={t('slices.side.did')} level={level}><Folded path={v.path} text={d.did} markdown /></More>
    case 'told': return <More title={t('slices.side.told')} level={level}><Folded path={v.path} text={d.brief} markdown /></More>
  }
}

/** What the reviews found, a row for each. The file of one opens as the slice changed it. */
function Findings({ v, d, rows }: { v: SliceView; d: SliceDetail; rows: readonly FindingRow[] }) {
  const { files = [], commit } = d.change ?? {}
  return rows.map(r => <Finding key={`${r.round} ${r.finding.id}`} v={v} slice={d.id} row={r} commit={files.some(f => f.path === r.finding.file) ? commit : undefined} />)
}

/** A row that opens in place, with how much there is behind it. */
function More({ title, count, says, flat = false, level = 0, children }: { title: string; count?: number; /** Instead of the count. */ says?: string; /** Its content are rows. */ flat?: boolean; level?: number; children: ReactNode }) {
  const [on, setOn] = useState(false)
  return (
    <View>
      <FoldRow title={title} detail={says ?? (count === undefined ? undefined : String(count))} detailTone={says ? 'error' : 'subtle'} level={level} on={on} onPress={() => setOn(!on)} />
      {on ? flat ? children : <Inset level={level}>{children}</Inset> : null}
    </View>
  )
}

function FoldRow({ title, tone, subtitle, detail, detailTone, level, on, onPress }: { title: string; tone?: 'fg' | 'muted'; subtitle?: string; detail?: string; detailTone?: 'subtle' | 'error'; level?: number; on: boolean; onPress: () => void }) {
  const theme = useTheme()
  const s = useStyles()
  const Fold = on ? ChevronDown : ChevronRight
  return (
    <ListRow
      title={title}
      titleLines={0}
      titleTone={tone}
      subtitle={subtitle}
      subtitleLines={2}
      accessibilityLabel={[title, subtitle, detail].filter(Boolean).join(', ')}
      level={level}
      accessory="none"
      expanded={on}
      opens={false}
      // A press on it is one on the row, which lies under it.
      trailing={(
        <View pointerEvents="none" style={s.fold}>
          {detail ? <Text variant="caption" tone={detailTone ?? 'subtle'} numberOfLines={1} tabular>{detail}</Text> : null}
          <Fold size={icon.small} strokeWidth={icon.stroke} color={theme.colors.fgSubtle} />
        </View>
      )}
      onPress={onPress}
    />
  )
}

/** A group with something of its own in it, left out when that is nothing. */
function Shown({ title, children }: { title: string; children: ReactNode }) {
  return children ? <ListSection title={title}><Inset>{children}</Inset></ListSection> : null
}

/** Something that must be true, how it stands for this slice, and what its command printed. */
function Proof({ v, check: c }: { v: SliceView; check: SliceCheck }) {
  return (
    <ListRow
      title={c.text}
      titleLines={0}
      subtitle={v.words.checked(c, v.now)}
      subtitleLines={3}
      subtitleTone={TONES[c.dot]}
      leading={<RipenessDot status={c.dot} />}
      accessory="none"
      accessibilityHint={v.words.t('m.slices.opens')}
      onPress={() => v.open(`check:${c.id}`)}
    />
  )
}

const dotOf = (r: CommandRow): Dot => (!r.run || r.old || r.broken ? 'idle' : r.run.code === 0 && !r.run.stopped ? 'done' : 'error')

function Commands({ v, rows, level }: { v: SliceView; rows: readonly CommandRow[]; level?: number }) {
  const { t, result } = v.words
  return (
    <>
      {rows.map((r) => {
        const why = r.kind === 'setup' ? t('slices.edit.setup') : r.text ? t('slices.side.kept', { text: r.text }) : ''
        const dot = dotOf(r)
        const { run } = r
        return (
          <ListRow
            key={`${r.kind} ${r.command}`}
            title={r.command}
            mono
            titleLines={2}
            subtitle={[result(r, v.now), r.on ? t('slices.side.onSlice', { title: r.on.title }) : '', why].filter(Boolean).join(' · ')}
            subtitleLines={3}
            subtitleTone={TONES[dot]}
            leading={<RipenessDot status={dot} />}
            level={level}
            accessory="none"
            accessibilityHint={run ? t('m.slices.output') : undefined}
            onPress={run ? () => v.setSheet({ kind: 'output', title: r.command, text: outputOf(run, 0).all }) : undefined}
          />
        )
      })}
    </>
  )
}

/* ---------- what the review found ---------- */

/** A problem by its name, and behind it how bad it is, how it shows, what guards it, and what its builder says. */
function Finding({ v, slice, row, commit }: { v: SliceView; slice: string; row: FindingRow; commit?: string }) {
  const { t, settled } = v.words
  const s = useStyles()
  const diff = useDiff(v)
  const [on, setOn] = useState(false)
  const f = row.finding
  const where = f.file ? shownPath(f.file) + (f.line ? `:${f.line}` : '') : ''
  const end = settled(row)
  return (
    <View>
      <FoldRow title={f.title} tone={row.open ? 'fg' : 'muted'} subtitle={end || undefined} on={on} onPress={() => setOn(!on)} />
      {on
        ? (
            <View style={s.finding}>
              <Text variant="caption" tone="subtle">{t(`slices.side.${f.severity}`)}</Text>
              {f.detail ? <Folded path={v.path} text={f.detail} markdown /> : null}
              {where
                ? commit
                  ? <Button size="sm" variant="ghost" edge="start" label={where} onPress={() => diff(commit, f.file!)} style={s.start} />
                  : <Text variant="mono" tone="muted" selectable>{where}</Text>
                : null}
              <Part title={t('slices.side.proof')} text={f.proof} />
              <Part title={t('slices.side.guard')} text={f.test} mono />
              <Part title={t('slices.side.answer')} text={f.answer} />
              {row.canDismiss
                ? <Button size="sm" label={t('slices.side.noProblem')} accessibilityLabel={`${t('slices.side.noProblem')}: ${f.title}`} disabled={v.sending} onPress={() => { void v.act({ kind: 'dismiss', slice, finding: f.id }) }} style={s.start} />
                : null}
            </View>
          )
        : null}
    </View>
  )
}

function Part({ title, text, mono = false }: { title: string; text: string | undefined; mono?: boolean }) {
  if (!text) return null
  return (
    <View>
      <Text variant="captionStrong" tone="muted">{title}</Text>
      <Text variant={mono ? 'mono' : 'bodySm'} selectable>{text}</Text>
    </View>
  )
}

/* ---------- its change ---------- */

const KIND = { added: ['A', 'done'], changed: ['M', 'running'], deleted: ['D', 'error'] } as const
const FEW = 12

/** Opens a file of a commit as a page of its own. */
function useDiff(v: SliceView) {
  const router = useRouter()
  return (hash: string, file: string) => router.push({ pathname: '/commit-diff', params: { path: v.path, hash, file } } as unknown as Href)
}

function Files({ v, change }: { v: SliceView; change: NonNullable<ReturnType<typeof sliceDetail>>['change'] }) {
  const [all, setAll] = useState(false)
  const { t } = v.words
  const diff = useDiff(v)
  if (!change) return null
  const { files, commit, left } = change
  return (
    <>
      {(all ? files : files.slice(0, FEW)).map((f) => {
        const path = shownPath(f.path)
        const name = baseName(path) || path
        const [mark, tone] = KIND[f.kind]
        return (
          <ListRow
            key={f.path}
            title={name}
            titleLines={0}
            mono
            subtitle={path.slice(0, -name.length).replace(/[\\/]$/, '') || undefined}
            subtitleMono
            subtitleLines={2}
            detail={mark}
            detailTone={tone}
            accessibilityHint={t('m.runStep.openDiff')}
            onPress={() => diff(commit, f.path)}
          />
        )
      })}
      {!all && files.length > FEW ? <ListRow title={t('slices.side.allFiles', { n: files.length }, files.length)} accessory="none" onPress={() => setAll(true)} /> : null}
      {left.length ? <Inset><Text variant="caption" tone="subtle">{t('slices.side.left', { files: left.map(shownPath).join(', ') })}</Text></Inset> : null}
    </>
  )
}

/* ---------- what was said ---------- */

function Words({ v, note }: { v: SliceView; note: Note }) {
  const { t, ago } = v.words
  return (
    <View style={{ gap: space[1] }}>
      <Text variant="caption" tone="subtle">
        <Text variant="captionStrong">{t(note.by === 'person' ? 'slices.you' : 'slices.planner')}</Text>
        {` · ${note.by === 'person' && !note.taken ? t('slices.waitsToRead') : ago(note.at, v.now)}`}
      </Text>
      {note.text ? <Folded path={v.path} text={note.text} markdown={note.by === 'planner'} /> : null}
      <Attached files={note.attachments} path={v.path} />
    </View>
  )
}

/* ---------- something that must be true ---------- */

function Check({ v, id }: { v: SliceView; id: string }) {
  const { run, words, now } = v
  const { t, proof, result, trouble, hollow } = words
  const d = checkDetail(run, id)
  if (!d) return <Gone v={v} />
  const { run: ran } = d
  const on = d.on === 'before' ? t('slices.side.before') : d.on === 'slice' && d.slice ? t('slices.side.onSlice', { title: d.slice.title }) : ''
  const printed = ran ? outputOf(ran, 0).all : ''
  // What can be said about it is asked in the box, with its pictures; who has said yes may still find something.
  const doubt = v.question || v.mute ? undefined : d.buttons.find(b => b.does.do === 'write')
  return (
    <>
      <Head title={d.text} under={plain(proof(d.row, now))} status={d.row.dot} />
      {d.already ? <Text variant="bodySm" tone="muted">{t('slices.side.already')}</Text> : null}
      {d.trouble ? <Text variant="bodySm" tone="waiting">{trouble(d.trouble)}</Text> : null}
      {d.hollow ? <SaidText said={hollow(d.hollow)} tone="muted" /> : null}
      {doubt ? <Button size="sm" label={words.button(doubt)} disabled={v.sending} onPress={() => v.go(doubt.does)} /> : null}
      <Shown title={t('slices.side.pictures')}>{d.pictures.length && !v.question?.pictures.length ? <Attached files={d.pictures} path={v.path} /> : null}</Shown>
      {d.command
        ? (
            <ListSection title={t('slices.side.command')}>
              <Inset>
                <Text variant="code" selectable>{d.command}</Text>
                {d.planned ? <Part title={t('slices.side.agreed')} text={d.planned} mono /> : null}
                <Text variant="caption" tone="subtle">{[result({ run: ran }, now), on].filter(Boolean).join(' · ')}</Text>
                {ran ? <Text variant="mono" tone="muted" selectable>{printed || t('slices.side.noOutput')}</Text> : null}
              </Inset>
            </ListSection>
          )
        : null}
      {d.slices.length ? <ListSection title={t('slices.side.makes')}>{d.slices.map(r => <SliceRowView key={r.id} v={v} row={r} under={underOf(run, r)} />)}</ListSection> : null}
    </>
  )
}

/* ---------- the run ---------- */

function Whole({ v }: { v: SliceView }) {
  const { run, now } = v
  const { t, full, found, proof, trouble } = v.words
  const theme = useTheme()
  const s = useStyles()
  const d = runDetail(run)
  const who = [['builds', d.builder], ['reviews', d.reviewer], ...(d.plannerIsBuilder ? [] : [['plans', d.planner]])] as ['builds' | 'reviews' | 'plans', typeof d.builder][]
  const says = found({ fixed: d.found.fixed, unreal: d.found.none })
  const isNew = (id: string) => (stageOf(run) === 'plan' && run.plan?.changed?.checks.includes(id) ? t('slices.isNew') : undefined)
  /** In a plan that waits: what is wrong with the command that is to prove it. */
  const wrong = (c: CheckRow) => {
    const check = stageOf(run) === 'plan' ? run.checks.find(x => x.id === c.id) : undefined
    const code = check && checkTrouble(check)
    return !check ? '' : check.state === 'left-out' ? t('slices.edit.noSlice') : code ? trouble(code) : ''
  }
  return (
    <>
      <Shown title={t('slices.side.goal')}>
        <Folded path={v.path} text={d.goal} />
        <Attached files={d.attachments} path={v.path} />
      </Shown>
      {says || d.found.left.length
        ? (
            <ListSection title={t('slices.side.found')}>
              {d.found.left.map(({ slice, row }) => <Finding key={`${slice.id} ${row.round} ${row.finding.id}`} v={v} slice={slice.id} row={row} />)}
              {mendable(run).length && !run.archived && !v.elsewhere ? <Inset><Button size="sm" label={t('slices.button.fixIt')} disabled={v.sending} onPress={() => v.go({ do: 'mend' })} style={s.start} /></Inset> : null}
              {says ? <Inset><Text variant="bodySm" tone="muted">{says}</Text></Inset> : null}
            </ListSection>
          )
        : null}
      {d.checks.length
        ? (
            <ListSection title={t('slices.mustBeTrue')}>
              {d.checks.map((c) => {
                const no = wrong(c)
                return (
                  <ListRow
                    key={c.id}
                    title={c.text}
                    titleLines={0}
                    titleMark={isNew(c.id)}
                    subtitle={no || plain(proof(c, now))}
                    subtitleLines={3}
                    subtitleTone={no || c.proof.code === 'accepted' ? 'waiting' : TONES[c.dot]}
                    leading={<RipenessDot status={c.dot} />}
                    accessory="none"
                    accessibilityHint={t('m.slices.opens')}
                    onPress={() => v.open(`check:${c.id}`)}
                  />
                )
              })}
            </ListSection>
          )
        : null}
      <ListSection title={t('slices.side.who')}>
        {who.map(([part, c]) => (
          <ListRow key={part} title={t(`slices.side.${part}`)} subtitle={full(c, AGENTS[c.agent].name)} subtitleLines={2} leading={<AgentIcon agent={c.agent} size={icon.size} color={theme.colors.fgSubtle} />} />
        ))}
        <ListRow title={t('slices.side.atOnce')} detail={String(d.atOnce)} />
        {d.target ? <ListRow title={t('slices.side.lands')} subtitle={d.target.branch} subtitleMono subtitleLines={2} /> : null}
      </ListSection>
      {d.commands.length ? <ListSection title={t('slices.side.commands')}><Commands v={v} rows={d.commands} /></ListSection> : null}
      {run.plan?.settled?.length ? <ListSection title={t('slices.decided')}>{run.plan.settled.map(q => <ListRow key={q.text} title={q.text} titleLines={0} subtitle={q.answer} subtitleLines={0} />)}</ListSection> : null}
      {d.talks.length
        ? (
            <ListSection title={t('slices.side.said')}>
              <Inset>
                {d.talks.map((talk, i) => (
                  <View key={i} style={{ gap: space[2], paddingBottom: space[3] }}>
                    {talk.slice ? <Text variant="caption" tone="subtle">{t('slices.toSlice', { title: talk.slice.title })}</Text> : null}
                    {talk.said.map(n => <Words key={n.id} v={v} note={n} />)}
                    {talk.answer ? <Words v={v} note={talk.answer} /> : null}
                  </View>
                ))}
              </Inset>
            </ListSection>
          )
        : null}
    </>
  )
}

const MOST = 100
/** What happened, newest first. */
function Events({ v }: { v: SliceView }) {
  const { event, ago } = v.words
  return <ListSection>{runDetail(v.run).events.slice(0, MOST).map((e, i) => <ListRow key={i} title={event(e)} titleTone="muted" titleLines={0} detail={ago(e.at, v.now)} />)}</ListSection>
}

const useStyles = makeStyles(() => ({
  finding: { gap: space[2], paddingHorizontal: edge.start, paddingBottom: space[3] },
  start: { alignSelf: 'flex-start' },
  fold: { flexDirection: 'row', alignItems: 'center', gap: space[2] },
}))

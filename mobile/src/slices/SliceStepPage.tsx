import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import { Stack, useRouter, type Href } from 'expo-router'
import { ChevronDown, ChevronRight } from 'lucide-react-native'
import type { Note } from '~/types/slices'
import { checkDetail, outputOf, runDetail, shownPath, sliceDetail, type CommandRow, type FindingRow, type SliceCheck } from '~/slices/detail'
import { AGENTS } from '~/types/chat'
import type { Button as SliceButton, Dot, To } from '~/slices/view'
import { plain } from '~/slices/words'
import { baseName } from '~/utils/paths'
import type { SliceTeam } from '@/remote/slices'
import { questionText } from '@/run/problem'
import { RunBody } from '@/run/RunBody'
import { Attached, Count, Head, Report } from '@/run/step/parts'
import type { TeamState } from '@/run/useTeam'
import { makeStyles, space, useTheme } from '@/theme'
import { AgentIcon, Banner, Button, ButtonRow, edge, EmptyState, icon, ListRow, ListSection, RipenessDot, Text } from '@/ui'
import { Folded, Inset, SaidText, SliceRowView, TONES } from './parts'
import { SliceNeeds } from './SliceNeeds'
import { SliceSheets } from './SliceSheets'
import { useSliceView, type SliceView } from './useSliceView'

/** What stands behind a slice (`<id>`), something that must be true (`check:<id>`) or the whole run (`run`), from `~/slices/detail`. */
export function SliceStepPage({ state, team, step }: { state: TeamState; team: SliceTeam; step: string }) {
  const v = useSliceView(state, team, true)
  const s = useStyles()
  const { t } = v.words
  const check = step.startsWith('check:') ? step.slice(6) : null
  return (
    <View style={s.page}>
      <Stack.Screen options={{ title: t(step === 'run' ? 'slices.side.run' : check === null ? 'm.slices.detail' : 'slices.mustBeTrue') }} />
      <RunBody foot onRefresh={state.reload}>
        {v.error ? <Banner tone="error" message={questionText(v.error, t)} onDismiss={v.dismiss} /> : null}
        {step === 'run' ? <Whole v={v} /> : check === null ? <Slice v={v} id={step} /> : <Check v={v} id={check} />}
      </RunBody>
      <SliceSheets v={v} />
    </View>
  )
}

const Gone = ({ v }: { v: SliceView }) => <EmptyState title={v.words.t('m.slices.unknownPart')} />

/* ---------- a slice ---------- */

function Slice({ v, id }: { v: SliceView; id: string }) {
  const { run, words, now } = v
  const { t, ago } = words
  const d = sliceDetail(run, id)
  if (!d) return <Gone v={v} />
  const needs = v.needs.filter(n => n.slice === id && n.what.code !== 'look')
  // What is said above with its own buttons is not offered twice.
  const buttons = needs.length ? [] : d.buttons.filter(b => b.does.do !== 'chat')
  const reviewed = d.reviewed && d.findings.length === 0 ? `${words.event({ at: 0, event: { at: 0, kind: 'reviewed' }, title: d.title })} · ${ago(d.reviewed.at, now)}` : ''
  return (
    <>
      <Head title={d.title} under={plain(words.row(d.row, now))} status={d.row.dot} />
      <SliceNeeds v={v} needs={needs} titled={false} />
      <Actions v={v} buttons={buttons} />

      <Report title={t('slices.side.did')} text={d.did} path={v.path} />
      <Shown title={t('slices.side.pictures')}>{d.pictures.length ? <Attached files={d.pictures} path={v.path} /> : null}</Shown>

      {d.checks.length ? <ListSection title={t('slices.mustBeTrue')}>{d.checks.map(c => <Proof key={c.id} v={v} check={c} />)}</ListSection> : null}
      <Findings v={v} slice={d.id} rows={d.findings} files={d.change?.files.map(f => f.path) ?? []} commit={d.change?.commit} />
      {reviewed ? <Text variant="caption" tone="subtle">{reviewed}</Text> : null}
      <Change v={v} change={d.change} />
      <Commands v={v} rows={d.commands} title={t('slices.side.commands')} />

      {d.words.length ? <ListSection title={t('slices.side.said')}><Inset>{d.words.map(n => <Words key={n.id} v={v} note={n} />)}</Inset></ListSection> : null}
      <Shown title={t('slices.side.told')}>{d.brief ? <Folded path={v.path} text={d.brief} markdown /> : null}</Shown>
      <Chats v={v} chats={d.chats} />
    </>
  )
}

/** What can be done with it: the first beside the others, as many as there are. */
function Actions({ v, buttons }: { v: SliceView; buttons: readonly SliceButton[] }) {
  if (!buttons.length) return null
  return (
    <ButtonRow>
      {buttons.map(b => (
        <Button key={b.label} size="sm" variant={b.label === 'drop' || b.label === 'undo' ? 'danger' : 'secondary'} label={v.words.button(b)} disabled={v.sending} onPress={() => v.go(b.does)} />
      ))}
    </ButtonRow>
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

function Commands({ v, rows, title }: { v: SliceView; rows: readonly CommandRow[]; title: string }) {
  const { t, result } = v.words
  if (!rows.length) return null
  return (
    <ListSection title={title}>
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
            accessory="none"
            accessibilityHint={run ? t('m.slices.output') : undefined}
            onPress={run ? () => v.setSheet({ kind: 'output', title: r.command, text: outputOf(run, 0).all }) : undefined}
          />
        )
      })}
    </ListSection>
  )
}

/* ---------- what the review found ---------- */

function Findings({ v, slice, rows, files, commit }: { v: SliceView; slice: string; rows: readonly FindingRow[]; files: readonly string[]; commit?: string }) {
  const { t } = v.words
  if (!rows.length) return null
  const open = rows.filter(r => r.open)
  return (
    <ListSection title={t('slices.side.findings')} aside={<Count>{open.length ? open.length : t('slices.side.settled')}</Count>}>
      {rows.map(r => <Finding key={`${r.round} ${r.finding.id}`} v={v} slice={slice} row={r} commit={r.finding.file && files.includes(r.finding.file) ? commit : undefined} />)}
    </ListSection>
  )
}

/** One of them: what and how bad, and behind it how it shows, what guards it, and what its builder says. */
function Finding({ v, slice, row, commit }: { v: SliceView; slice: string; row: FindingRow; commit?: string }) {
  const { t } = v.words
  const s = useStyles()
  const theme = useTheme()
  const diff = useDiff(v)
  const f = row.finding
  // The one that blocks is read first.
  const [on, setOn] = useState(row.canDismiss)
  const where = f.file ? shownPath(f.file) + (f.line ? `:${f.line}` : '') : ''
  // The person let it land with this: it is settled, but it is still there.
  const letPass = f.state === 'accepted'
  // Open, it has the whole path.
  const says = [row.open || letPass ? t(`slices.side.${f.severity}`) : '', f.state === 'open' ? '' : t(`slices.side.${f.state}`), where && !on ? baseName(where) : ''].filter(Boolean).join(' · ')
  const Fold = on ? ChevronDown : ChevronRight
  return (
    <View>
      <ListRow
        title={f.title}
        titleLines={0}
        titleTone={row.open ? 'fg' : 'muted'}
        subtitle={says}
        leading={<RipenessDot status={!row.open && !letPass ? 'done' : row.open && f.severity === 'serious' ? 'error' : 'idle'} />}
        accessory="none"
        expanded={on}
        opens={false}
        trailing={<Fold size={icon.small} strokeWidth={icon.stroke} color={theme.colors.fgSubtle} />}
        onPress={() => setOn(!on)}
      />
      {on
        ? (
            <View style={s.finding}>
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

function Change({ v, change }: { v: SliceView; change: NonNullable<ReturnType<typeof sliceDetail>>['change'] }) {
  const [all, setAll] = useState(false)
  const { t } = v.words
  const diff = useDiff(v)
  if (!change) return null
  const { files, commit } = change
  return (
    <ListSection
      title={t('slices.side.change')}
      aside={<Count>{`+${change.added} −${change.removed}`}</Count>}
      footer={change.left.length ? t('slices.side.left', { files: change.left.map(shownPath).join(', ') }) : undefined}
    >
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
    </ListSection>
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
      <Folded path={v.path} text={note.text} markdown={note.by === 'planner'} />
      <Attached files={note.attachments} path={v.path} />
    </View>
  )
}

function Chats({ v, chats }: { v: SliceView; chats: NonNullable<ReturnType<typeof sliceDetail>>['chats'] }) {
  const { t } = v.words
  const known = chats.filter(c => v.chat(c.who))
  if (!known.length) return null
  return (
    <ListSection title={t('slices.side.chats')}>
      {known.map(c => <ListRow key={c.who} title={t(`slices.side.${c.role}`)} onPress={v.chat(c.who)} />)}
    </ListSection>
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
  const to: To = { wrong: id }
  // While it waits for the person's look, that is what the page is about.
  const buttons = d.buttons.map(b => (b.does.do === 'write' ? { ...b, does: { do: 'write' as const, to } } : b))
  return (
    <>
      <Head title={d.text} under={plain(proof(d.row, now))} status={d.row.dot} />
      {d.already ? <Text variant="bodySm" tone="muted">{t('slices.side.already')}</Text> : null}
      {d.trouble ? <Text variant="bodySm" tone="waiting">{trouble(d.trouble)}</Text> : null}
      {d.hollow ? <SaidText said={hollow(d.hollow)} tone="muted" /> : null}
      <Shown title={t('slices.side.pictures')}>{d.pictures.length ? <Attached files={d.pictures} path={v.path} /> : null}</Shown>
      <Actions v={v} buttons={buttons} />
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
      {d.slices.length ? <ListSection title={t('slices.side.makes')}>{d.slices.map(r => <SliceRowView key={r.id} v={v} row={r} />)}</ListSection> : null}
    </>
  )
}

/* ---------- the run ---------- */

function Whole({ v }: { v: SliceView }) {
  const { t, full } = v.words
  const theme = useTheme()
  const d = runDetail(v.run)
  const who = [['builds', d.builder], ['reviews', d.reviewer], ...(d.plannerIsBuilder ? [] : [['plans', d.planner]])] as ['builds' | 'reviews' | 'plans', typeof d.builder][]
  return (
    <>
      <Shown title={t('slices.side.goal')}>
        <Folded path={v.path} text={d.goal} />
        <Attached files={d.attachments} path={v.path} />
      </Shown>
      <ListSection title={t('slices.side.who')}>
        {who.map(([part, c]) => (
          <ListRow key={part} title={t(`slices.side.${part}`)} subtitle={full(c, AGENTS[c.agent].name)} subtitleLines={2} leading={<AgentIcon agent={c.agent} size={icon.size} color={theme.colors.fgSubtle} />} />
        ))}
        <ListRow title={t('slices.side.atOnce')} detail={String(d.atOnce)} />
        {d.target ? <ListRow title={t('slices.side.lands')} subtitle={d.target.branch} subtitleMono subtitleLines={2} /> : null}
      </ListSection>
      <Commands v={v} rows={d.commands} title={t('slices.side.commands')} />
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

const useStyles = makeStyles(t => ({
  page: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  finding: { gap: space[2], paddingLeft: edge.text, paddingRight: edge.start, paddingBottom: space[3] },
  start: { alignSelf: 'flex-start' },
}))

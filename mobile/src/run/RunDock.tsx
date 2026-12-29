import { useEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Keyboard, Platform, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import type { DecisionAction } from '~/types/orchestration'
import { nextJob } from '~/utils/orchestration'
import { resumable, runState } from '~/utils/orchestratorView'
import {
  canSteerNow, dockActions, dockNote, dockPlaceholder, dockQuestion, dockRecipients, dockRetry, dockStale, dockStep, dockStrip, messageHint,
  questionRules, resumeHint, type ReplyKind,
} from '~/utils/runDock'
import { redactCredentials } from '~/utils/runRedaction'
import { phaseStepId } from '~/utils/runSteps'
import type { RunLookup } from '~/utils/runWords'
import { COMPOSER_PAD, ComposerBox, ComposerNotice, ComposerRow } from '@/chat/ComposerRow'
import { formatLocale, type Key } from '@/i18n'
import { usesProvider, type TeamAction } from '@/remote/teams'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { runTitle } from '@/screens/ProjectTree'
import { useAttachments } from '@/screens/useAttachments'
import { makeStyles, space } from '@/theme'
import { Button, edge, line, RipenessDot, Sheet, Text } from '@/ui'
import { DockField, type DockChoice } from './dock/DockField'
import { DockQuestion } from './dock/DockQuestion'
import { answerKey, answerPayload } from './dock/sending'
import { useRunNav, type RunPartProps } from './nav'
import { problemText, questionText } from './problem'
import { revealStep, runView, setRunDraft, useRunView } from './view'
import { useRunWords } from './words'

type Ask = { kind: 'stop' | 'resume' } | { kind: 'recheck'; rev: number }

/** What words in the field can be for a question, in the desktop's words. */
const REPLY: Record<ReplyKind, { label: Key; hint: Key }> = {
  answer: { label: 'runUI.answer', hint: 'm.runDock.answerHint' },
  clarify: { label: 'runUI.clarify', hint: 'm.runDock.clarifyHint' },
  changes: { label: 'runUI.changesRequest', hint: 'm.runDock.changesHint' },
  accept: { label: 'runUI.accept', hint: 'm.runDock.acceptHint' },
}

/**
 * Under every look of a run (the desktop's `OrchestratorDock.vue`): where it is and the one thing to do about it, its
 * question, and the field that answers it or writes to the team. What it says and allows is worked out in `~/utils/runDock`.
 */
export function RunDock({ data, team: state }: RunPartProps) {
  const { run, team, path, stats, steps } = data
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const typing = useKeyboard()
  const words = useRunWords(data)
  const { t, who } = words
  const lookup = t as RunLookup
  const shared = { ...words, t: lookup }
  const nav = useRunNav(path, run.id)
  const { draft } = useRunView(run.id)
  const [ask, setAsk] = useState<Ask | null>(null)
  const [reply, setReply] = useState<{ to: string; kind: ReplyKind } | null>(null)
  const [focus, setFocus] = useState(0)
  const [late, setLate] = useState(false)
  const { busy, pausing } = state

  const archived = !!run.archived
  const running = run.status === 'running'
  const driven = running && team.driver === 'environment'
  /** What is done here reaches the run. */
  const mine = data.mine && (!running || driven)
  const next = running ? stats.job : nextJob(run)
  const status = runState(run, stats, pausing)
  const strip = dockStrip({ run, steps, stats, state: status, archived, prompt: data.prompt }, shared)

  /* ---------- the question ---------- */
  const question = dockQuestion(run)
  const asked = question ? answerKey(question) : ''
  // The coordinator takes an answer when it next looks: until then the same question is still in the record.
  const sent = driven && !!asked && state.answered === asked
  const rules = questionRules(run, question)
  const replies = mine && question && !sent ? rules.replies : []
  const about = question?.phase && run.phases.some(p => p.id === question.phase) ? question.phase : null
  const others = (run.decisions?.filter(d => d.status === 'pending').length ?? 0) - 1
  const actions = new Set(dockActions({ run, next, archived, mine, sent }))

  // Words written for one question must not answer the next unseen.
  const before = useRef(asked)
  const answeredHere = useRef('')
  useEffect(() => {
    if (before.current === asked) return
    const was = before.current
    before.current = asked
    setLate(!!was && was !== answeredHere.current && !!runView(run.id).draft.text.trim())
  }, [asked, run.id])

  /* ---------- the field ---------- */
  const files = useAttachments(path)
  const people = dockRecipients(run, shared)
  // While a question waits the lead gets answers to it, not messages; the others can still be written to.
  const answering = replies.length > 0
  const open = answering ? people.filter(p => p.value) : people
  const to = open.some(p => p.value === draft.to) ? draft.to : ''
  const kind = reply?.to === asked && replies.includes(reply.kind) ? reply.kind : replies[0]
  const writes = mine && (answering || people.length > 0)
  const toName = t('teamUI.to.label', { name: people.find(p => p.value === to)?.label ?? '' })
  const answers = answering && !to
  const steers = !answers && canSteerNow(run, to)
  const choices: DockChoice[] = [
    answering
      ? {
          title: t('m.runDock.sendAs'),
          label: to || !kind ? toName : t(REPLY[kind].label),
          value: to || `reply:${kind}`,
          options: [
            ...replies.map(r => ({ value: `reply:${r}`, label: t(REPLY[r].label), hint: t(REPLY[r].hint) })),
            ...open.map(p => ({ ...p, group: t('m.runDock.toPerson') })),
          ],
          onChange: (v) => {
            const chosen = replies.find(r => `reply:${r}` === v)
            if (chosen) setReply({ to: asked, kind: chosen })
            setRunDraft(run.id, { to: chosen ? '' : v })
          },
        }
      : {
          title: t('runUI.recipient'),
          label: toName,
          value: to,
          options: open,
          onChange: v => setRunDraft(run.id, { to: v }),
        },
    ...(steers
      ? [{
          title: t('teamUI.when.label'),
          label: t(draft.now ? 'teamUI.when.now' : 'teamUI.when.after'),
          value: draft.now ? 'now' : 'after',
          options: (['after', 'now'] as const).map(w => ({ value: w, label: t(`teamUI.when.${w}`), hint: t(`teamUI.when.${w}Hint`) })),
          onChange: (v: string) => setRunDraft(run.id, { now: v === 'now' }),
        }]
      : []),
  ]
  const task = run.phases.flatMap(p => p.tasks ?? []).find(x => x.id === draft.task)

  /* ---------- acting on it ---------- */
  const act = (action: TeamAction) => { setAsk(null); setLate(false); return state.act(action) }
  /** What the field holds. `sent` takes just that out again: what was written or picked meanwhile is the next message. */
  const held = (text = runView(run.id).draft.text) => {
    const ready = files.files.filter(f => f.state === 'ready' && f.attachment)
    return {
      text: text.trim(),
      attachments: ready.map(f => f.attachment!),
      sent: () => {
        for (const f of ready) files.remove(f.key)
        files.clearError()
        setRunDraft(run.id, { task: '', ...(runView(run.id).draft.text === text ? { text: '' } : {}) })
      },
    }
  }
  /** Every answer takes along what is in the field, a button's too. Only what is addressed to a member stays there for them. */
  const respond = async (action: DecisionAction, option?: string, text?: string) => {
    if (!question) return
    const own = answers ? held(text) : null
    answeredHere.current = asked
    if (await act({ kind: 'steer', team, payload: answerPayload(question, action, { option, ...own }) })) own?.sent()
    else answeredHere.current = ''
  }
  const send = async (text: string) => {
    if (answers && kind) { await respond(kind, undefined, text); return }
    const own = held(text)
    const sent = await act({
      kind: 'steer', team, text: own.text, ...(steers && draft.now ? { now: true as const } : {}),
      payload: { kind: 'message', recipient: to || undefined, task: task?.id, ...(own.attachments.length ? { attachments: own.attachments } : {}) },
    })
    if (sent) own.sent()
  }
  /** A file for the answer is still on its way, or did not get there: as for Send, no button answers without it. */
  const waits = busy || answers && files.files.some(f => f.state !== 'ready')

  /* ---------- how it stands ---------- */
  const lead = people[0]?.label ?? ''
  const text = sent ? t('runUI.awaitSync') : !strip.wrap ? strip.text : question?.persona && who(question.persona) ? t('teamUI.asks', { name: who(question.persona) }) : t('runUI.needs')
  const more = sent ? '' : strip.wrap && others > 0 ? t('m.runDock.moreQuestions', undefined, others) : strip.more
  const announced = useRef(text)
  useEffect(() => {
    if (announced.current === text) return
    announced.current = text
    // Android reads the live region by itself.
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibility(text)
  }, [text])
  const notes = [
    archived ? '' : running && !driven ? t('orchestrator.overview.elsewhere') : usesProvider(run) ? t('m.runDock.provider') : !data.mine ? t('m.runDock.computer') : '',
    // By the names shown here, not those of the record ("Lead").
    dockNote({ ...run, personas: run.personas.map(p => ({ ...p, name: words.personaName(p) })) }, next, lookup),
    dockRetry(run, lookup, formatLocale()).join(' · '),
    archived ? '' : dockStale(data.projection.live, lookup, formatLocale()),
    actions.has('approve') ? t(driven ? 'm.runDock.approveStarts' : 'm.runDock.approveWaits') : '',
    actions.has('addPhase') ? t('m.runDock.phaseCost') : '',
    pausing ? t('orchestrator.overview.pauseHint') : '',
    !sent && state.sending.length ? t('runUI.awaitSync') : '',
  ].filter(Boolean)
  const step = dockStep(run, steps)
  const canResume = actions.has('resume') && (run.status === 'draft' || resumable(run, next))
  // Others may be at work beside a question.
  const canPause = actions.has('pause') || mine && driven && !!question && !sent && !run.waiting
  const primary = question ? 'secondary' : 'primary'
  const buttons = [
    canPause && pausing ? <Button key="stop" size="sm" variant="ghost" label={t('orchestrator.overview.stop')} disabled={busy} onPress={() => setAsk({ kind: 'stop' })} /> : null,
    canPause ? <Button key="pause" size="sm" label={t(pausing ? 'orchestrator.overview.pausing' : 'orchestrator.overview.pause')} loading={pausing} disabled={busy} onPress={() => void act({ kind: 'pause', team })} /> : null,
    actions.has('recheck') ? <Button key="recheck" size="sm" label={t('teamUI.checkAgain')} disabled={busy} onPress={() => setAsk({ kind: 'recheck', rev: team.rev })} /> : null,
    actions.has('addPhase') ? <Button key="phase" size="sm" variant="primary" label={t('teamUI.addPhase')} disabled={busy} onPress={addPhase} /> : null,
    canResume ? <Button key="resume" size="sm" variant={primary} label={t('orchestrator.overview.resume')} disabled={busy} onPress={() => setAsk({ kind: 'resume' })} /> : null,
    mine && question && !sent && about ? <Button key="show" size="sm" variant="ghost" label={t('runUI.evidence')} onPress={() => nav.step(phaseStepId(about))} /> : null,
    actions.has('sign') ? <Button key="sign" size="sm" variant="primary" label={t('runUI.sign')} disabled={waits} onPress={() => void respond('approve')} /> : null,
    actions.has('approve') ? <Button key="approve" size="sm" variant="primary" label={t(driven ? 'teamUI.approve' : 'm.run.approvePlan')} disabled={waits} onPress={() => void respond('approve')} /> : null,
    mine && actions.has('newRun') ? <Button key="new" size="sm" label={t('orchestrator.overview.newRun')} onPress={nav.setup} /> : null,
  ].filter(Boolean)
  function addPhase() {
    setRunDraft(run.id, { to: '', text: runView(run.id).draft.text || `${t('teamUI.addPhaseFor')} ` })
    setFocus(n => n + 1)
  }

  const asksHere = !!question && strip.wrap && !archived && !sent
  const top = (
    <>
      <ComposerRow
        leading={<RipenessDot status={sent ? 'running' : strip.dot} />}
        onPress={step ? () => revealStep(run.id, step) : undefined}
        label={[text, more].filter(Boolean).join(', ')}
        hint={t('m.runDock.showStep')}
        end={buttons.length ? buttons : undefined}
        last={!writes && !notes.length && !asksHere}
      >
        <Text variant="bodySm" tone={strip.tone ? 'error' : strip.dot === 'waiting' && !sent ? 'waiting' : 'fg'} accessibilityLiveRegion="polite">{text}</Text>
        {more ? <Text variant="caption" tone="subtle" tabular>{more}</Text> : null}
      </ComposerRow>
      {asksHere
        ? (
            <DockQuestion
              text={rules.cap === 'mandatoryCap' ? '' : questionText(question.question, t)}
              options={replies.includes('answer') ? question.options ?? [] : []}
              label={t('runUI.answer')}
              disabled={waits}
              typing={typing}
              onPick={(option) => { void respond('answer', option) }}
            >
              {rules.cap ? <Text variant="bodySm" tone="muted">{t(`runUI.${rules.cap}`)}</Text> : null}
            </DockQuestion>
          )
        : null}
      {notes.length
        ? (
            <View style={[s.notes, writes && s.rule]} accessibilityLiveRegion="polite">
              {notes.map(n => <Text key={n} variant="caption" tone={run.status === 'failed' ? 'error' : 'muted'} selectable>{n}</Text>)}
            </View>
          )
        : null}
      {state.actError ? <ComposerNotice error text={problemText(state.actError, t)} onDismiss={state.dismiss} /> : null}
      {!state.actError && state.error ? <ComposerRow last={!writes}><Text variant="caption" tone="error" selectable>{problemText(state.error, t)}</Text></ComposerRow> : null}
      {late && !state.actError ? <ComposerNotice text={t('runUI.stale')} onDismiss={() => setLate(false)} /> : null}
    </>
  )

  const asking = ask?.kind === 'recheck' && ask.rev !== team.rev ? null : ask
  const hint = resumeHint(run, next, shared)
  return (
    <View style={[s.dock, { paddingBottom: typing ? space[2] : Math.max(insets.bottom, space[2]) }]}>
      {writes
        ? (
            <DockField
              id={run.id}
              files={files}
              draft={draft}
              about={answers ? undefined : task && redactCredentials(task.title)}
              choices={choices}
              placeholder={sent || to ? t('teamUI.say.team') : dockPlaceholder(run, answers, lookup)}
              busy={busy}
              focus={focus}
              status={top}
              hint={() => {
                if (answers) return running ? '' : t('orchestrator.messages.hintPaused', { lead })
                // Saving a message never starts the team from here, a finished run's neither.
                return run.status === 'done' && !to ? t('orchestrator.messages.hintPaused', { lead }) : messageHint(run, { to, now: draft.now, files: held().attachments }, shared)
              }}
              onSend={(text) => { void send(text) }}
            />
          )
        : <ComposerBox>{top}</ComposerBox>}
      <Sheet visible={!!asking} title={runTitle(run, t)} onClose={() => setAsk(null)}>
        {asking
          ? (
              <ConfirmBox
                title={t(asking.kind === 'stop' ? 'orchestrator.overview.stopConfirm' : asking.kind === 'recheck' ? 'teamUI.checkAgain' : 'orchestrator.overview.resume')}
                message={asking.kind === 'stop' ? t('orchestrator.overview.stopHint')
                  : [asking.kind === 'recheck' ? t('runUI.recheckHint') : hint === t('orchestrator.overview.resume') ? '' : hint, t('m.run.resumeCost')].filter(Boolean).join(' ')}
                keepLabel={t('common.actions.cancel')}
                actionLabel={t(asking.kind === 'stop' ? 'orchestrator.overview.stop' : asking.kind === 'recheck' ? 'teamUI.checkAgain' : 'orchestrator.overview.resume')}
                danger={asking.kind === 'stop'}
                busy={busy}
                onKeep={() => setAsk(null)}
                onConfirm={() => void act(asking.kind === 'recheck' ? { kind: 'resume', recheck: true, team } : { kind: asking.kind, team })}
              />
            )
          : null}
      </Sheet>
    </View>
  )
}

/** Whether the keyboard is up: the dock sits on it then, and the home indicator's room is only for when it is down. */
export function useKeyboard(): boolean {
  const [up, setUp] = useState(false)
  useEffect(() => {
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setUp(true))
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setUp(false))
    return () => { show.remove(); hide.remove() }
  }, [])
  return up
}

const useStyles = makeStyles(t => ({
  dock: { gap: space[1], paddingHorizontal: edge.fill, paddingTop: space[1] },
  notes: { gap: space[1], paddingHorizontal: COMPOSER_PAD, paddingVertical: space[2] },
  rule: { borderBottomWidth: line.box, borderBottomColor: t.colors.lineSoft },
}))

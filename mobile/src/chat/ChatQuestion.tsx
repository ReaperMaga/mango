import { useRef, useState } from 'react'
import { View, type TextInputInstance } from 'react-native'
import type { AgentQuestion, Part, QuestionAnswers } from '~/types/chat'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, Checkbox, Radio, Text, TextField, edge, haptic, line } from '@/ui'
import { askTitle } from './texts'

export type QuestionPart = Extract<Part, { type: 'question' }>

export interface ChatQuestionProps {
  part: QuestionPart
  agentName: string
  /** One answer per question (picked labels, then any typed text); null when dismissed. */
  onAnswer: (answers: QuestionAnswers | null) => void
}

interface Picked { labels: string[]; other: boolean; text: string }

const typed = (q: AgentQuestion) => q.freeText === true || !q.options.length
const isOption = (q: AgentQuestion, v: string) => q.options.some(o => o.label === v)

/**
 * Questions for the person (the desktop's `ChatQuestion.vue`): Claude Code's AskUserQuestion,
 * Codex's request_user_input, an MCP server's form. While pending: each question with its options
 * (one, or several when it allows), an answer in one's own words where it may be typed (its field is the
 * last option, and typing picks it; without options there is only the field); then Dismiss or Answer. Secret
 * answers are hidden as typed and never kept. Settled: what was answered, in a few quiet lines.
 */
export function ChatQuestion({ part, agentName, onAnswer }: ChatQuestionProps) {
  const tr = useT()
  const s = useStyles()
  const [picked, setPicked] = useState<Picked[]>(() => part.questions.map((q) => {
    const preset = q.preset ?? []
    const text = preset.find(v => !isOption(q, v)) ?? ''
    return { labels: preset.filter(v => isOption(q, v)), other: !!text && q.options.length > 0, text }
  }))
  /** The fields for one's own answer: picking it takes the keyboard there. */
  const fields = useRef<Array<TextInputInstance | null>>([])

  const update = (qi: number, f: (p: Picked) => Picked) => setPicked(all => all.map((p, i) => (i === qi ? f(p) : p)))
  const toggle = (qi: number, label: string) => {
    const q = part.questions[qi]!
    update(qi, p => q.multiSelect
      ? { ...p, labels: p.labels.includes(label) ? p.labels.filter(l => l !== label) : [...p.labels, label] }
      : { ...p, labels: [label], other: false })
  }
  const pickOther = (qi: number, on: boolean) => {
    const q = part.questions[qi]!
    if (on) fields.current[qi]?.focus()
    update(qi, p => ({ ...p, other: on, labels: on && !q.multiSelect ? [] : p.labels }))
  }
  /** Something written picks the option it belongs to, as on the desktop. */
  const type = (qi: number, text: string) => {
    const q = part.questions[qi]!
    const own = !!text.trim() && q.options.length > 0
    update(qi, p => ({ ...p, text, other: p.other || own, labels: own && !q.multiSelect ? [] : p.labels }))
  }

  const answerOf = (qi: number): string[] => {
    const q = part.questions[qi]!
    const p = picked[qi]!
    const own = (p.other || !q.options.length) ? p.text.trim() : ''
    return [...p.labels, ...(own ? [own] : [])]
  }
  const problemOf = (qi: number): string => {
    const q = part.questions[qi]!
    if (!answerOf(qi).length) return q.optional ? '' : 'needed'
    const own = (picked[qi]!.other || !q.options.length) ? picked[qi]!.text.trim() : ''
    if (own && q.format) {
      const n = Number(own)
      if (!Number.isFinite(n)) return tr('chat.question.number')
      if (q.format === 'integer' && !Number.isInteger(n)) return tr('chat.question.integer')
    }
    return ''
  }
  const ready = part.questions.every((_, i) => !problemOf(i))
  const submit = () => {
    if (!ready) return
    haptic('success')
    onAnswer(part.questions.map((_, i) => answerOf(i)))
  }

  const title = part.title ? askTitle(part.title) : tr('chat.question.has', { agent: agentName }, part.questions.length)

  if (part.state === 'answered' && part.answers) {
    return (
      <View style={s.done} role="group" accessibilityLabel={tr('chat.question.answers')}>
        <Text variant="caption" tone="subtle">
          {part.title ? tr('chat.question.answeredWho', { name: part.title.replace(/ asks$/, '') }) : tr('chat.question.answered')}
        </Text>
        {part.questions.map((q, qi) => (
          <View key={qi} style={s.answered}>
            <Text variant="caption" tone="subtle" style={s.asked}>{q.header || q.question}</Text>
            <Text variant="caption" tone="muted" selectable style={s.answer}>{part.answers?.[qi]?.join(', ') || tr('chat.question.noAnswer')}</Text>
          </View>
        ))}
      </View>
    )
  }
  if (part.state !== 'pending') {
    return <Text variant="caption" tone="subtle" style={s.done}>{tr(part.state === 'dismissed' ? 'chat.question.dismissed' : 'chat.notAnswered')}</Text>
  }

  return (
    <View style={s.card} role="group" accessibilityLabel={title}>
      <Text variant="label">{title}</Text>
      {part.message ? <Text variant="bodySm" tone="muted" selectable>{part.message}</Text> : null}

      {part.questions.map((q, qi) => {
        const p = picked[qi]!
        const problem = p.text.trim() ? problemOf(qi) : ''
        const other = q.placeholder ?? tr('chat.question.other')
        const field = (
          <TextField
            ref={(el) => { fields.current[qi] = el }}
            style={s.answer}
            value={p.text}
            onChangeText={v => type(qi, v)}
            placeholder={q.placeholder ?? tr(q.options.length ? 'chat.question.other' : q.format ? 'chat.question.aNumber' : 'chat.question.yourAnswer')}
            accessibilityLabel={q.options.length ? tr('chat.question.ownAnswer', { question: q.question }) : q.question}
            keyboardType={q.format ? (q.format === 'integer' ? 'number-pad' : 'decimal-pad') : 'default'}
            secureTextEntry={q.secret}
            autoCapitalize="none"
            autoCorrect={!q.secret}
            returnKeyType="done"
            onSubmitEditing={submit}
            error={problem && problem !== 'needed' ? problem : null}
            hint={q.secret ? tr('chat.question.secret') : undefined}
          />
        )
        return (
          <View key={qi} style={s.question}>
            <Text variant="bodySm" selectable>
              {q.question}
              {q.multiSelect || q.optional ? <Text variant="bodySm" tone="subtle"> · {tr(q.multiSelect ? 'chat.question.pickAny' : 'chat.question.optional')}</Text> : null}
            </Text>
            {q.detail ? <Text variant="caption" tone="subtle" selectable>{q.detail}</Text> : null}
            {q.options.length
              ? (
                  <View accessibilityRole={q.multiSelect ? undefined : 'radiogroup'} accessibilityLabel={q.question}>
                    {q.options.map((o, oi) => q.multiSelect
                      ? <Checkbox key={oi} label={o.label} hint={o.description} value={p.labels.includes(o.label)} onChange={() => toggle(qi, o.label)} />
                      : <Radio key={oi} label={o.label} hint={o.description} option={o.label} value={p.labels[0] ?? null} onChange={() => toggle(qi, o.label)} />)}
                    {typed(q)
                      ? (
                          <View style={s.own}>
                            {q.multiSelect
                              ? <Checkbox bare label={other} value={p.other} onChange={on => pickOther(qi, on)} />
                              : <Radio bare label={other} option="other" value={p.other ? 'other' : null} onChange={() => pickOther(qi, true)} />}
                            {field}
                          </View>
                        )
                      : null}
                  </View>
                )
              : field}
          </View>
        )
      })}

      <View style={s.acts}>
        <Button label={tr('chat.question.dismiss')} haptic="light" onPress={() => onAnswer(null)} />
        <Button label={tr('chat.question.answer')} variant="primary" disabled={!ready} onPress={submit} />
      </View>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  // From 8 to 8, its text on the text edge.
  card: {
    gap: space[2],
    marginVertical: space[2],
    marginHorizontal: -edge.fill,
    paddingVertical: space[3],
    paddingHorizontal: edge.fill - line.box,
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
  },
  question: { gap: space[1], marginTop: space[1] },
  acts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space[2], marginTop: space[1] },
  own: { flexDirection: 'row' },
  done: { gap: space[1], paddingVertical: space[1] },
  answered: { flexDirection: 'row', gap: space[3] },
  asked: { flexShrink: 0, maxWidth: '45%' },
  answer: { flex: 1 },
}))

/**
 * Whether an agent's reply ends in a question that a plain yes or no answers ("Should I push it?"), so the
 * chat can offer No / Yes buttons above the composer. Deliberately narrow: missing a question costs the user
 * a word typed, offering buttons for something that is not yes/no costs a wrong answer sent. So only the
 * reply's last paragraph counts, only its last sentence, only when it is the paragraph's one question, and
 * only when it opens the way an offer or a confirmation does in English, German or Russian. Alternatives
 * ("A or B?") and open questions ("Which…?") never count.
 *
 * The language is the reply's own, not the interface's: the agent answers in the language it was written
 * to, and the answer goes back in that language ("Yes", "Ja", "Да").
 *
 * Plain TypeScript, no Vue (tests/yesNo.test.ts).
 */

export type AnswerLanguage = 'en' | 'de' | 'ru'

export interface YesNoQuestion {
  /** The question as the reply put it, markdown marks taken out. */
  question: string
  language: AnswerLanguage
}

/** What each button sends, in the question's language. */
export const ANSWERS: Record<AnswerLanguage, { yes: string; no: string }> = {
  en: { yes: 'Yes', no: 'No' },
  de: { yes: 'Ja', no: 'Nein' },
  ru: { yes: 'Да', no: 'Нет' },
}

const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []

/** Openings of an offer or a confirmation, word by word; `*` is any word, `a|b` one of several. */
const OPENINGS: Record<Exclude<AnswerLanguage, 'ru'>, string[]> = {
  en: [
    'should i', 'should we', 'shall i', 'shall we',
    'do you want', 'would you like', 'want me to',
    'can i', 'may i', 'could i',
    'is that ok|okay|alright|fine|right|correct', 'is this ok|okay|alright|fine|right|correct',
    'does that work|sound|look', 'does this work|sound|look',
    'ok|okay to', 'go ahead',
  ],
  de: [
    'soll ich', 'sollen wir', 'möchtest du', 'willst du', 'möchten sie', 'wollen sie',
    'darf ich', 'kann ich', 'ist das', 'passt das', 'passt es', 'einverstanden',
  ],
}

/** Words that make a question open or a choice: then yes or no is not an answer. */
const NOT_YES_NO: Record<AnswerLanguage, Set<string>> = {
  en: new Set(['or', 'which', 'what', 'where', 'when', 'how', 'why', 'who', 'whom', 'whose']),
  de: new Set(['oder', 'welche', 'welcher', 'welches', 'welchen', 'welchem', 'was', 'wo', 'wann', 'wie', 'warum', 'wieso', 'weshalb', 'wer', 'wen', 'wem', 'wohin', 'woher']),
  ru: new Set(['или', 'либо', 'что', 'чем', 'какой', 'какая', 'какое', 'какие', 'каким', 'какую', 'какого', 'который', 'которая', 'которое', 'которые', 'где', 'когда', 'как', 'почему', 'зачем', 'кто', 'кого', 'кому', 'куда', 'откуда', 'сколько', 'чей', 'чья', 'чьё', 'чьи']),
}

function opens(tokens: string[], pattern: string): boolean {
  return pattern.split(' ').every((alts, i) => alts === '*' ? i < tokens.length : alts.split('|').includes(tokens[i] ?? ''))
}

/** Common words that only look like infinitives: nouns in -ость and -ть ("скорость", "путь"), "есть", "опять", "ведь". */
const NOT_INFINITIVE = /^(.*ость|есть|путь|сеть|часть|память|область|суть|власть|опять|ведь|мать|нить)$/
/** A Russian infinitive ("сделать", "запушить", "продолжить"), as an offer opens with one. */
const infinitive = (w: string | undefined) => !!w && /(ть|ти|чь)(ся|сь)?$/.test(w) && !NOT_INFINITIVE.test(w)

function russian(tokens: string[]): boolean {
  const [first, second, third] = tokens
  // "Сделать ли …?", "Нужно ли …?", "Могу ли я …?": the question particle settles it.
  if (second === 'ли' || third === 'ли') return true
  // "Хотите, чтобы я …?", "Можно …?", "Стоит …?"
  if (['хотите', 'хочешь', 'можно', 'нужно', 'надо', 'стоит'].includes(first ?? '')) return true
  // "Мне закоммитить …?", "Нам продолжить?"
  if ((first === 'мне' || first === 'нам') && infinitive(second)) return true
  // "Закоммитить и запушить?", "Продолжить?"
  return infinitive(first)
}

/** Inline code and links stand in as one token while sentences are split, so a `ci:` inside one does not end a sentence. */
function shield(text: string): { text: string; restore: (s: string) => string } {
  const kept: string[] = []
  const keep = (s: string) => `\u0000${kept.push(s) - 1}\u0000`
  const out = text
    .replace(/`[^`\n]+`/g, m => keep(m.slice(1, -1)))
    .replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, (_, label: string) => keep(label))
  return { text: out, restore: s => s.replace(/\u0000(\d+)\u0000/g, (_, i: string) => kept[Number(i)] ?? '') }
}

/** Emphasis marks (`**`, `__`, `*`, `_` at word edges) out of a line of prose. */
const unmark = (s: string) => s.replace(/(\*\*|__)(.+?)\1/g, '$2').replace(/(^|\W)[*_](\S(?:.*?\S)?)[*_](?=\W|$)/g, '$1$2')

export function yesNoQuestion(reply: string): YesNoQuestion | null {
  const text = reply.trim()
  if (!text || text.length > 40_000) return null
  const lines = text.split('\n')
  // A reply that ends in a code block, a list, a table or a quote ends in something other than a question.
  if (/^\s*(```|~~~)/.test(lines.at(-1)!)) return null
  const paragraph: string[] = []
  for (let i = lines.length - 1; i >= 0 && lines[i]!.trim(); i--) paragraph.unshift(lines[i]!.trim())
  if (paragraph.some(l => /^([-*+]\s|\d+[.)]\s|#|>|\||```|~~~)/.test(l))) return null
  const { text: prose, restore } = shield(unmark(paragraph.join(' ')))
  const end = prose.replace(/[*_)\s]+$/, '')
  if (!end.endsWith('?')) return null
  // The last sentence, and it must be the paragraph's only question.
  const sentences = end.split(/(?<=[.!?:;])\s+/)
  const last = sentences.at(-1)!
  if (sentences.slice(0, -1).some(s => s.endsWith('?')) || (last.match(/\?/g)?.length ?? 0) > 1) return null
  const question = restore(last).replace(/\s+/g, ' ').trim()
  if (question.length < 4 || question.length > 300) return null
  // The words of the prose only: code and link texts say nothing about the question's kind.
  const tokens = words(last.replace(/\u0000\d+\u0000/g, ' '))
  if (!tokens.length) return null
  const language: AnswerLanguage | null = /\p{Script=Cyrillic}/u.test(question)
    ? (russian(tokens) ? 'ru' : null)
    : OPENINGS.en.some(p => opens(tokens, p)) ? 'en'
      : OPENINGS.de.some(p => opens(tokens, p)) ? 'de'
        : null
  if (!language || tokens.some(w => NOT_YES_NO[language].has(w))) return null
  return { question, language }
}

import { COLUMN, type Key, type Translate } from './translate'
import { formsOf, type Params } from './format'
import { phone } from './messages'
import { errors } from './messages/errors'
import { problems } from './messages/problems'
import { problemsForge } from './messages/problemsForge'
import { problemsGit } from './messages/problemsGit'
import { problemsRun } from './messages/problemsRun'
import type { Area } from './messages/area'

/**
 * Finds the message a text stands for, so that what Mango says where nobody knows the language (`src/remote`, the SSH
 * module, a script in the environment) can be shown in the person's. The code goes on throwing English: chat and run
 * files, tests and comparisons rely on it. What git, gh, a server or an agent said matches nothing and stays as it came.
 */

const LANGUAGES = [COLUMN.en, COLUMN.de, COLUMN.ru]

/** The phone's messages by their text, English first: a text a store kept in another language is found again too. The first of two alike wins. */
const exact = new Map<string, Key>()
for (const column of LANGUAGES) {
  for (const [area, rows] of Object.entries(phone) as Array<[string, Area]>) {
    for (const [name, row] of Object.entries(rows)) if (!exact.has(row[column])) exact.set(row[column], `m.${area}.${name}` as Key)
  }
}

/** The message a whole text is, word for word. */
export const keyOfText = (text: string): Key | undefined => exact.get(text)

/** What Mango says about errors and results. Only these are also found by pattern: "{a} and {b}" of a button would match anything. */
const SAID: Partial<Record<keyof typeof phone, Area>> = { problems, problemsForge, problemsGit, problemsRun, errors }

/** Values that are texts of their own: an error inside another, or several of them after one another. Every other value goes in as it is. */
const NESTED = 'error'
const LISTED: Record<string, string> = { list: ', ', holds: '; ' }
/** These may be long, with sentences and lines of their own. */
const isLong = (name: string) => name === NESTED || name === 'holds'
/** These are one word. */
const WORDS = new Set(['port', 'host'])
/** Where a sentence or its lead ends: a value that runs over it is rarely one, but part of what follows was taken for it. */
const OVER = /[.:] /

/** `part`: its longest stretch without a value, looked for first since most texts have none of it. */
interface Pattern { key: Key; names: string[]; test: RegExp; weight: number; part: string }

const escaped = (text: string) => text.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')

function pattern(key: Key, form: string): Pattern {
  const names: string[] = []
  let weight = 0
  let part = ''
  const source = form.split(/(\{\s*(?:'[^']*'|\w+)\s*\})/).map((piece, i) => {
    const [, literal, name] = i % 2 ? /^\{\s*(?:'([^']*)'|(\w+))\s*\}$/.exec(piece)! : [, piece]
    if (name === undefined) {
      if (literal!.length > part.length) part = literal!
      weight += literal!.replace(/[^\p{L}]/gu, '').length
      return escaped(literal!)
    }
    const at = names.indexOf(name)
    if (at >= 0) return `\\${at + 1}`
    names.push(name)
    return name === 'n' ? '(\\d+)' : WORDS.has(name) ? '(\\S+)' : isLong(name) ? '([\\s\\S]+?)' : '(.+?)'
  }).join('')
  return { key, names, test: new RegExp(`^${source}$`), weight, part }
}

/** Every pattern, the one with the most words of its own first. Put together the first time something went wrong. */
let patterns: readonly Pattern[] | undefined
const all = () => (patterns ??= LANGUAGES.flatMap(column =>
  Object.entries(SAID).flatMap(([area, rows]) => Object.entries(rows).flatMap(([name, row]) =>
    formsOf(row[column]).map(form => pattern(`m.${area}.${name}` as Key, form)))).sort((a, b) => b.weight - a.weight)))

/** How the programs Mango runs begin their own lines. */
const FOREIGN = /^(?:fatal|error|warning|hint|remote|gh|glab|ssh|sudo|ERROR|Error): /
/** What stands before a line Mango itself writes into a run's output. */
const SIGNED = /^Mango: /

/** No message of Mango's has more: a long reply of a server's is told by its beginning. */
const SENTENCES = 8

/** `text` as one message of Mango's, word for word in its language. `loose` also takes a value that runs over the end of a sentence or a lead. */
function message(text: string, t: Translate, leave: (text: string) => string, loose: boolean): string | null {
  for (const { key, names, test, part } of all()) {
    const found = text.includes(part) ? test.exec(text) : null
    if (!found || !loose && names.some((name, i) => !isLong(name) && OVER.test(found[i + 1]!))) continue
    const values: Record<string, string | number> = {}
    names.forEach((name, i) => {
      const value = found[i + 1]!
      values[name] = name === 'n' ? Number(value)
        : name === NESTED ? inside(value, t, leave)
        : LISTED[name] ? value.split(LISTED[name]).map(part => own(part, t, leave) ?? leave(part)).join(LISTED[name])
        : leave(value)
    })
    return t(key, values satisfies Params)
  }
  return null
}

/** One sentence or more of Mango's in the language of `t`; null when any of it is not Mango's. `leave` gets each value. */
function own(text: string, t: Translate, leave: (text: string) => string): string | null {
  if (!text || FOREIGN.test(text)) return null
  const signed = SIGNED.exec(text)?.[0]
  if (signed) {
    const rest = own(text.slice(signed.length), t, leave)
    // The scripts begin small after it.
    return rest === null ? null : signed + rest
  }
  const whole = message(text, t, leave, false)
  if (whole !== null) return whole
  // Sentences said one after another ("Your access ended … Ask whoever shared it …"): each has to be Mango's.
  for (let at = text.indexOf('. '), tries = 0; at >= 0 && tries < SENTENCES; at = text.indexOf('. ', at + 1), tries++) {
    const lead = message(text.slice(0, at + 1), t, leave, false)
    const rest = lead === null ? null : own(text.slice(at + 2), t, leave)
    if (rest !== null) return `${lead} ${rest}`
  }
  return message(text, t, leave, true)
}

/** An error inside another text, which may have lost its full stop there. Only here: git too says "Switched to branch 'main'". */
export function inside(text: string, t: Translate, leave: (text: string) => string = same => same): string {
  const whole = keyOfText(text) || text.includes('\n') || /[.!?…:]$/.test(text) || own(text, t, leave) !== null
  return (whole ? null : own(`${text}.`, t, leave)?.replace(/\.$/, '')) ?? sayText(text, t, leave)
}

/**
 * A text as the person reads it: Mango's sentences in the language of `t`, whatever stands among them as it came. `leave`
 * sees what is not Mango's: each stretch of it whole, and the values of a sentence.
 */
export function sayText(text: string, t: Translate, leave: (text: string) => string = same => same): string {
  const key = keyOfText(text)
  if (key) return t(key)
  const whole = own(text, t, leave)
  if (whole !== null) return whole
  if (!text.includes('\n')) return leave(text)
  // A lead of Mango's over git's or a server's own lines, or its sentences around a list of files.
  const out: string[] = []
  let foreign: string[] = []
  const flush = () => { if (foreign.length) out.push(leave(foreign.join('\n'))); foreign = [] }
  for (const line of text.split('\n')) {
    // "- ": one of several things after a lead ("Still missing:").
    const [, indent, words, end] = /^(\s*(?:- )?)(.*?)(\s*)$/.exec(line)!
    const said = own(words!, t, leave)
    if (said === null) foreign.push(line)
    else {
      flush()
      out.push(indent! + said + end!)
    }
  }
  flush()
  return out.join('\n')
}

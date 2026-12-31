/**
 * The project's review rules (`REVIEW.md`, `RULES_FILE`) as a box shows them: one rule on a line. A file that is only a list
 * loses its marks there and has them back when it is saved; any other file is the person's own text, shown and saved as it is.
 * Plain, for the desktop, the phone and the tests.
 */

/** What stands in the box, its lines ended by `\n`. `list`: every line is one rule, without its mark. */
export interface RulesText { text: string; list: boolean }

const HEADING = '# Review rules'
const TITLE = /^#[ \t]+\S/
/** An item of a list: how far in, its mark, the room after it, a box to tick, its text. */
const ITEM = /^([ \t]*)(?:([-*+])|(\d{1,9})([.)]))([ \t]+)(\[[ xX]\][ \t]+)?(\S.*?)[ \t]*$/
const FENCE = /^(?:`{3,}|~{3,})/
const RULER = /^[ \t]*([-*_])[ \t]*(?:\1[ \t]*){2,}$/
/** What ends a list even without an empty line before it. */
const BLOCK = /^(?:#{1,6}(?:[ \t]|$)|[>|<])/
/** The marks people paste a rule with. */
const MARKS = /^(?:(?:[-*+•–]|\d{1,3}[.)])[ \t]+(?:\[[ xX]\][ \t]+)?)+/
const ONLY_MARK = /^(?:[-*+•–]|\d{1,3}[.)])$/

/** How an item of a list begins. */
interface Mark { sign: string; number: number | null; gap: string; box: boolean }
/** A rule of a list: its line as it stands in the file, and the empty lines above it. */
interface Item { rule: string; line: string; mark: Mark; above: string[] }

const linesOf = (text: string): string[] => text.split(/\r\n?|\n/)
/** With the line ends that most lines of `file` have. */
function endedAs(file: string | null, text: string): string {
  const crlf = file?.match(/\r\n/g)?.length ?? 0
  const lf = (file?.match(/\n/g)?.length ?? 0) - crlf
  return crlf > lf ? text.replace(/\r\n?|\n/g, '\r\n') : text
}

const DASH: Mark = { sign: '-', number: null, gap: ' ', box: false }
const markOf = (m: RegExpExecArray): Mark => ({ sign: m[2] ?? m[4]!, number: m[3] ? Number(m[3]) : null, gap: m[5]!, box: !!m[6] })
const written = (m: Mark, number: number | null): string => `${number ?? ''}${m.sign}${m.gap}${m.box ? '[ ] ' : ''}`

/** A file that is only a list: what stands above its first rule, and its rules. Null: it is more than that. */
function listOf(file: string | null): { head: string[]; items: Item[] } | null {
  const head: string[] = []
  const items: Item[] = []
  let above: string[] = []
  for (const line of linesOf(file ?? '')) {
    if (!line.trim()) {
      (items.length ? above : head).push(line)
      continue
    }
    const m = ITEM.exec(line)
    if (!m) {
      // Its title may stand above the list, and nothing else.
      if (!TITLE.test(line) || items.length || head.some(l => l.trim())) return null
      head.push(line)
      continue
    }
    const mark = markOf(m)
    const first = items[0]?.mark ?? mark
    // Points within points, code, and boxes somebody ticked are more than rules.
    if (m[1] || /x/i.test(m[6] ?? '') || ITEM.test(m[7]!) || FENCE.test(m[7]!)) return null
    if (first.box !== mark.box || (first.number === null) !== (mark.number === null)) return null
    items.push({ rule: m[7]!, line, mark, above })
    above = []
  }
  return { head, items }
}

/**
 * The lines of a list with these rules in it. What is as it was keeps its line and the empty ones above it, and one that was
 * changed takes the place of the one it was: nothing changes in the file that nobody touched.
 */
function listed(items: Item[], rules: string[]): string[] {
  const stays = new Set(rules)
  const usual = items.slice(1).map(i => i.above).sort((a, b) => a.length - b.length)[0] ?? []
  const step = items[1] && items[1].mark.number === items[0]!.mark.number ? 0 : 1
  let left = items.map((item, at) => ({ ...item, at }))
  let mark = items[0]?.mark ?? DASH
  let number = mark.number
  return rules.flatMap((rule, at) => {
    const same = left.findIndex(i => i.rule === rule)
    const found = same < 0 && left[0] && !stays.has(left[0].rule) ? 0 : same
    const was = left[found]
    // What was passed over is gone, unless it comes later now.
    left = left.filter((i, n) => n > found || (n < found && stays.has(i.rule)))
    if (was) mark = was.mark
    if (was?.at === at) number = was.mark.number
    else if (number !== null && at) number += step
    const above = !at ? [] : was?.at ? was.above : usual
    return [...above, same >= 0 && number === mark.number ? was!.line : written(mark, number) + rule]
  })
}

export function readRules(file: string | null): RulesText {
  const list = listOf(file)
  return list ? { text: list.items.map(i => i.rule).join('\n'), list: true } : { text: linesOf(file!).join('\n'), list: false }
}

/** The rules in lines that somebody typed or pasted, without marks. */
export const rulesIn = (text: string): string[] =>
  linesOf(text).map(l => l.trim().replace(MARKS, '').replace(/\s+/g, ' ').trim()).filter(l => l && !ONLY_MARK.test(l))

/** A heading, code or a point within a point: from here on it is a page, and not one rule on a line. */
const isPage = (line: string): boolean => /^#{1,6}[ \t]+\S/.test(line) || FENCE.test(line) || /^[ \t]/.test(line) && ITEM.test(line)

/** A file of these lines, without the empty ones at its end. */
const fileOf = (lines: string[]): string => lines.slice(0, lines.findLastIndex(l => l.trim()) + 1).map(l => `${l}\n`).join('')

/** The file that has `text` in the box. `file`: as it was. The same text gives the same file. */
export function writeRules(file: string | null, text: string): string {
  const now = linesOf(text).join('\n')
  const list = listOf(file)
  if (!list) return now === readRules(file).text ? file! : endedAs(file, now)
  const lines = linesOf(text)
  // What was there stays word for word, whatever it starts with.
  const known = new Map(list.items.map(i => [i.rule, i.line]))
  const rulesOf = (some: string[]) => some.flatMap(l => (known.has(l.trim()) ? [l.trim()] : rulesIn(l)))
  const title = list.head.slice(0, list.head.findLastIndex(l => l.trim()) + 1)

  const from = lines.findIndex(l => isPage(l) && !known.has(l.trim()))
  if (from >= 0) {
    // A page stands as it was typed: all of it where nothing was, and otherwise below the rules above it.
    const page = list.items.length ? lines.slice(from).map(l => known.get(l.trim()) ?? l) : lines
    const above = list.items.length ? [...list.head, ...listed(list.items, rulesOf(lines.slice(0, from)))] : TITLE.test(now.trimStart()) ? [] : [...title]
    if (above.at(-1) && !/^[ \t]/.test(page[0]!)) above.push('')
    const own = fileOf([...above, ...page])
    // A title alone would show an empty box.
    if (readRules(own).text) return endedAs(file, own)
  }

  const rules = rulesOf(lines)
  if (rules.join('\n') === list.items.map(i => i.rule).join('\n')) return file ?? ''
  const head = list.items.length ? list.head : [...(title.length ? title : [HEADING]), '']
  return endedAs(file, fileOf([...head, ...listed(list.items, rules)]))
}

/** Two ways to write the same rule. */
export const ruleKey = (rule: string): string => rulesIn(rule).join(' ').toLowerCase().replace(/[.!;\s]+$/, '')

/** The lines that say something: without what is switched off in a comment, and without code. */
function saidIn(text: string): string[] {
  let fence = ''
  return linesOf(text.replace(/<!--[\s\S]*?-->/g, '')).filter((line) => {
    const bare = line.trimStart()
    const opens = FENCE.exec(bare)?.[0]
    if (!opens) return !fence
    if (!fence) fence = opens
    else if (opens.startsWith(fence) && !bare.slice(opens.length).trim()) fence = ''
    return false
  })
}

/** The file with one more rule at its end; as it is when the rule is there already. */
export function addRule(file: string | null, rule: string): string {
  const line = rulesIn(rule.replace(/\s+/g, ' ').trim().replace(/^#{1,6} /, '')).join(' ')
  const was = file ?? ''
  if (!line || saidIn(was).some(l => ruleKey(l) === ruleKey(line))) return was
  const { text, list } = readRules(file)
  return list ? writeRules(file, [text, line].filter(Boolean).join('\n')) : endedAs(file, appended(text, line))
}

/** One more point at the end of a page, in the list it ends with or in one written as its last one is. */
function appended(text: string, rule: string): string {
  let list: Mark & { indent: string; inner: number; step: number; loose: boolean } | null = null
  let last: Mark | null = null
  let fence = ''
  let blank = false
  for (const line of text.split('\n')) {
    const bare = line.trimStart()
    if (!bare) { blank = true; continue }
    const width = line.slice(0, line.length - bare.length).replace(/\t/g, '    ').length
    const inside: boolean = !!list && width >= list.inner
    const m = RULER.test(line) ? null : ITEM.exec(line)
    const opens = FENCE.exec(bare)?.[0] ?? ''
    if (fence) {
      if (opens.startsWith(fence) && !bare.slice(opens.length).trim()) fence = ''
    } else if (opens) {
      fence = opens
      if (!inside) list = null
    } else if (m && !inside && (list || width < 4)) {
      const its = markOf(m)
      const goesOn: boolean = !!list && list.sign === its.sign && (list.number === null) === (its.number === null)
      last = its
      list = {
        ...its, indent: m[1]!, inner: width + (m[3]?.length ?? 0) + 1 + its.gap.length,
        step: goesOn && its.number === list!.number ? 0 : 1, loose: goesOn && (list!.loose || blank),
      }
    } else if (!inside && (blank || BLOCK.test(bare) || RULER.test(line))) {
      list = null
    }
    blank = false
  }
  const body = text.trimEnd()
  if (list && !fence) return `${body}\n${list.loose ? '\n' : ''}${list.indent}${written(list, list.number === null ? null : list.number + list.step)}${rule}\n`
  const its = last ?? DASH
  // Code that was never closed would swallow the rule.
  return `${body}\n${fence && `${fence}\n`}\n${written(its, its.number === null ? null : 1)}${rule}\n`
}

/** The box with more rules at its end, those it does not have yet. */
export function withRules(box: RulesText, rules: readonly string[]): string {
  if (!box.list || linesOf(box.text).some(isPage)) return rules.reduce((text, rule) => addRule(text, rule), box.text)
  const has = new Set(linesOf(box.text).map(ruleKey))
  const more = rules.flatMap(rulesIn).filter(r => !has.has(ruleKey(r)) && has.add(ruleKey(r)))
  return more.length ? [box.text.trimEnd(), ...more].filter(Boolean).join('\n') : box.text
}

/**
 * The file changed while its rules were open: what it says now, and at its end every line that the person had typed.
 * `was`: what they started from.
 */
export function keepTyped(now: RulesText, was: RulesText, typed: string): string {
  const old = new Set([...linesOf(was.text), ...linesOf(now.text)].map(l => l.trim()))
  const lines = linesOf(typed).filter(l => l.trim() && !old.has(l.trim()))
  if (!lines.length) return now.text
  if (now.list) return [now.text, ...lines.flatMap(rulesIn)].filter(Boolean).join('\n')
  return was.list ? withRules(now, lines) : `${now.text.trimEnd()}\n\n${lines.join('\n')}\n`
}

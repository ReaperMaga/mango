/** About as many characters as a line of the phone holds. */
const LINE = 42
/** Not folded for this many lines more: the button would take the room they need. */
const SPARE = 2

const linesOf = (line: string) => Math.ceil(line.trimEnd().length / LINE)
const FENCE = /^\s*(```+|~~~+)/

/** Ends what a cut left open in a line of Markdown, so that its marks do not show. */
function mended(line: string): string {
  // A link that lost its end is only its words.
  let text = line.replace(/!?\[([^\]]*)\]\([^)]*$/, '$1').replace(/!?\[([^\]]*)$/, '$1').trimEnd()
  if ((text.match(/`/g)?.length ?? 0) % 2) text += '`'
  if ((text.match(/\*\*/g)?.length ?? 0) % 2) text = text.endsWith('**') ? text.slice(0, -2).trimEnd() : `${text}**`
  return text
}

/**
 * The first lines of a longer text, as it is shown until the person wants all of it. Null: it is short enough. It is cut in
 * the text and not on the screen, so no line is cut through and a screen reader hears what is seen.
 */
export function foldText(text: string, lines: number, markdown = false): string | null {
  const all = text.trim().split('\n')
  if (all.reduce((n, line) => n + linesOf(line), 0) <= lines + SPARE) return null
  const out: string[] = []
  let left = lines
  let fence = ''
  for (const line of all) {
    const needs = linesOf(line)
    if (needs > left) {
      // Half a row is no row of a table, and half a line of code says something else.
      if (!left || (markdown && (fence || /^\s*\|/.test(line)))) break
      const cut = line.slice(0, left * LINE)
      const word = cut.search(/\s\S*$/)
      const part = (word > 0 ? cut.slice(0, word) : cut).trimEnd()
      out.push(markdown ? mended(part) : part)
      break
    }
    left -= needs
    out.push(line)
    const mark = markdown ? FENCE.exec(line)?.[1] : undefined
    if (mark) fence = !fence ? mark : mark.startsWith(fence) ? '' : fence
  }
  while (out.length && !out.at(-1)!.trim()) out.pop()
  if (fence) return [...out, fence, '', '…'].join('\n')
  const last = out.pop() ?? ''
  return (markdown && (/^\s*\|/.test(last) || FENCE.test(last)) ? [...out, last, '', '…'] : [...out, `${last} …`]).join('\n')
}

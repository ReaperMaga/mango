/** ms between two letters that still spell one name. */
const WORD = 600

/**
 * Letters typed in a menu without a search field.
 *
 * Plain TypeScript (tests run in Node).
 */
export function typeAhead() {
  let word = ''
  let typedAt = -Infinity
  return {
    /** A name is being typed: a space belongs to it, where it else would choose the row. */
    typing: (now: number) => now - typedAt < WORD,
    /**
     * The row that begins with what was typed, or -1. One letter goes round the rows that begin with it; more of them in
     * quick succession spell a name. `at`: the marked row, -1 for none.
     */
    find(letter: string, now: number, names: string[], at: number): number {
      word = this.typing(now) ? word + letter.toLowerCase() : letter.toLowerCase()
      typedAt = now
      const again = [...word].every(c => c === word[0])
      const start = Math.max(0, again ? at + 1 : at)
      const text = again ? word[0]! : word
      for (let k = 0; k < names.length; k++) {
        const i = (start + k) % names.length
        if (names[i]!.toLowerCase().startsWith(text)) return i
      }
      return -1
    },
  }
}

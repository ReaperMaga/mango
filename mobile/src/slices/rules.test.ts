import { describe, expect, it } from 'vitest'
import { branchToSwitchTo } from './branch'
import { foldText } from './fold'
import { isSettled, SETTLE_MS } from './settle'

describe('folding a long text', () => {
  const long = Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')

  it('leaves a short one alone, and one that is only a little longer', () => {
    expect(foldText('', 3)).toBeNull()
    expect(foldText('One line.\n\nAnother.', 3)).toBeNull()
    expect(foldText(['a', 'b', 'c', 'd', 'e'].join('\n'), 3)).toBeNull()
    expect(foldText(['a', 'b', 'c', 'd', 'e', 'f'].join('\n'), 3)).toBe('a\nb\nc …')
  })

  it('cuts between words', () => {
    const short = foldText(long, 3)!
    expect(short.endsWith(' …')).toBe(true)
    expect(long.startsWith(`${short.slice(0, -2)} `)).toBe(true)
    expect(short.length).toBeLessThanOrEqual(3 * 42 + 2)
    expect(foldText('x'.repeat(900), 3)).toBe(`${'x'.repeat(126)} …`)
  })

  it('does not count empty lines, and ends on none', () => {
    expect(foldText('a\n\nb\n\nc\n\nd\n\ne\n\nf', 3)).toBe('a\n\nb\n\nc …')
  })

  it('closes what the cut left open in Markdown, and only there', () => {
    const text = `Say **${long}** twice`
    expect(foldText(text, 1, true)!.match(/\*\*/g)).toHaveLength(2)
    expect(foldText(text, 1)!.match(/\*\*/g)).toHaveLength(1)
    expect(foldText(`Run \`${long}\``, 1, true)!.match(/`/g)).toHaveLength(2)
    expect(foldText(`See [the page about ${long}](https://a.b)`, 1, true)).toMatch(/^See the page about word0/)
    // Its address has no space to cut at.
    expect(foldText(`[Here](https://a.b/${'c'.repeat(300)}) it is`, 1, true)).toBe('Here …')
  })

  it('ends a block of code before it goes on, and keeps rows of a table whole', () => {
    expect(foldText(`\`\`\`ts\n${'a()\n'.repeat(9)}\`\`\``, 3, true)).toBe('```ts\na()\na()\n```\n\n…')
    const row = `| ${'cell '.repeat(6)}|`
    expect(foldText([row, '| --- |', ...Array(9).fill(`${row}${row}`)].join('\n'), 3, true)).toBe(`${row}\n| --- |\n\n…`)
  })
})

describe('a press right after a button changed', () => {
  it('counts only once it has been there for a moment', () => {
    expect(isSettled(undefined, 5)).toBe(true)
    expect(isSettled(1000, 1000 + SETTLE_MS)).toBe(false)
    expect(isSettled(1000, 1001 + SETTLE_MS)).toBe(true)
  })
})

describe('the branch of a pull request', () => {
  it('is asked for only when another one is checked out', () => {
    expect(branchToSwitchTo({ branch: 'main' }, 'feat/pay')).toBe('feat/pay')
    expect(branchToSwitchTo({ branch: 'feat/pay' }, 'feat/pay')).toBeNull()
    // A commit without a branch is not it either.
    expect(branchToSwitchTo({ branch: null }, 'feat/pay')).toBe('feat/pay')
  })

  it('is left to Changes when nothing is known', () => {
    expect(branchToSwitchTo(null, 'feat/pay')).toBeNull()
    expect(branchToSwitchTo(undefined, 'feat/pay')).toBeNull()
    expect(branchToSwitchTo({ branch: 'main' }, undefined)).toBeNull()
  })
})

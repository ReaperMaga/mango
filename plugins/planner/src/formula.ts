/** A small numeric expression grammar. A stored formula can never execute as code. */
export function calculate(source: string, lookup: (field: string) => number | null): number | null {
  if (source.length > 1024) return null
  const tokens = source.match(/\[[^\]]+\]|\d+\.?\d*|\.\d+|[a-z]+|\S/gi) ?? []
  if (!tokens.length || tokens.length > 128) return null
  let at = 0
  function atom(): number {
    const t = tokens[at++] ?? ''
    if (t === '-') return -atom()
    if (t === '(') {
      const n = sum()
      return tokens[at++] === ')' ? n : NaN
    }
    if (t.startsWith('[')) return lookup(t.slice(1, -1)) ?? NaN
    if (/^\d|^\./.test(t)) return Number(t)
    if (tokens[at++] !== '(') return NaN
    const args = [sum()]
    while (tokens[at] === ',') { at++; args.push(sum()) }
    if (tokens[at++] !== ')') return NaN
    switch (t.toLowerCase()) {
      case 'min': return Math.min(...args)
      case 'max': return Math.max(...args)
      case 'round': return args.length === 1 ? Math.round(args[0]!) : NaN
      case 'abs': return args.length === 1 ? Math.abs(args[0]!) : NaN
      default: return NaN
    }
  }
  function product(): number {
    let n = atom()
    while (tokens[at] === '*' || tokens[at] === '/') {
      const op = tokens[at++]
      const b = atom()
      n = op === '*' ? n * b : n / b
    }
    return n
  }
  function sum(): number {
    let n = product()
    while (tokens[at] === '+' || tokens[at] === '-') n += tokens[at++] === '+' ? product() : -product()
    return n
  }
  const answer = sum()
  return at === tokens.length && Number.isFinite(answer) ? answer : null
}

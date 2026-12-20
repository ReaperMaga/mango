import type { RunSource } from '../types/orchestrationSource.ts'

/** Strip terminal formatting, common credentials and hidden comments from imported context. */
export function cleanExcerpt(input: string, limit = 12000) {
  return input.slice(0, 100000)
    .replace(/\x1b\[[0-9;]*[a-z]/gi, '')
    .replace(/<!--[\s\S]*?(?:-->|$)/g, '')
    .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^-]*PRIVATE KEY-----|$)/g, '[…]')
    .replace(/(?:--(?:access-)?token|--password|--secret|--api-key)\s+\S+/gi, '[…]')
    .replace(/\b(?:https?|ssh):\/\/[^/\s]+@/gi, '[…]@')
    .replace(/(?:authorization|token|key|password|passwd|secret|cookie|credential|auth|signature)["']?\s*[:=]\s*.*$/gim, '[…]')
    .replace(/\b(?:bearer\s+|gh[pousr]_|github_pat_|glpat-|sk-|AKIA|xox[baprs]-|eyJ)[\w./+=-]+/gi, '[…]')
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, '')
    .trim().slice(0, limit)
}

export function normalizeSource(value: unknown): RunSource | undefined {
  if (!value || typeof value !== 'object') return
  const s = value as RunSource
  if (!['ci', 'issue', 'planner', 'chat', 'plugin'].includes(s.kind)
    || typeof s.id !== 'string' || !/^[\w.#!:-]{1,200}$/.test(s.id)
    || typeof s.title !== 'string') return
  if (s.kind === 'issue' && !/^[1-9]\d{0,14}$/.test(s.id)) return
  const source: RunSource = { kind: s.kind, id: s.id, title: cleanExcerpt(s.title, 200) }
  if ((s.kind === 'planner' || s.kind === 'plugin') && typeof s.pluginId === 'string' && /^[a-z0-9._-]{1,100}$/i.test(s.pluginId)) source.pluginId = s.pluginId
  for (const key of ['repo', 'branch', 'revision'] as const) {
    const v = s[key]
    if (typeof v === 'string' && v && v.length <= 256 && cleanExcerpt(v) === v) source[key] = v
  }
  if ((s.kind === 'issue' || s.kind === 'ci') && typeof s.url === 'string' && s.url.length <= 2048) {
    try {
      const url = new URL(s.url)
      if (url.protocol === 'https:' && !url.username && !url.password && cleanExcerpt(url.pathname) === url.pathname) source.url = url.origin + url.pathname
    } catch { /* The saved goal still works without a link. */ }
  }
  return source
}

/** The choice shown before import. Never carry successful steps or the entire log. */
export function failureExcerpts(steps: { name: string; state: string; lines: string[] }[]) {
  return steps.filter(s => s.state === 'failure').slice(0, 3).map(step => {
    const tail = step.lines.slice(-18).map(line => line.slice(0, 2000))
    return cleanExcerpt([step.name.slice(0, 200), ...tail].join('\n'), 2000)
  }).filter(Boolean)
}

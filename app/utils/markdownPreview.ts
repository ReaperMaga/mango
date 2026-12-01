/**
 * The Markdown preview beside a file's editor (`FilesMarkdownPreview.vue`): which files have one, where
 * their links and pictures point inside the project, the anchors GitHub gives headings, and how a line
 * of the source maps to a place in the rendered page (the two scroll together). Plain TypeScript, no
 * DOM or Vue, so it is testable in plain Node.
 */

/** How a Markdown file tab shows: the editor alone, the editor with the preview beside it, or the preview alone. */
export type MarkdownView = 'code' | 'split' | 'preview'

const MARKDOWN = /\.(md|markdown|mdown|mkd|mkdn|mdwn|mdx)$/i

export const isMarkdownFile = (file: string) => MARKDOWN.test(file)

/** The folder a project file is in (`docs` for `docs/a.md`, '' at the top). */
export const folderOf = (file: string) => {
  const cut = file.lastIndexOf('/')
  return cut > 0 ? file.slice(0, cut) : ''
}

/** Where a link in the preview goes. */
export type LinkTarget =
  | { kind: 'anchor'; anchor: string }
  | { kind: 'web'; href: string }
  | { kind: 'file'; file: string; anchor: string | null; folder: boolean }
  | { kind: 'none' }

const SCHEME = /^[a-z][a-z0-9+.-]*:/i

/**
 * A relative path from a file in `dir` as a path in the project (forward slashes, no `.` or `..`).
 * A leading `/` starts at the project's top, as GitHub reads it. Null for anything that leaves the
 * project, carries a scheme, or names no file.
 */
export function projectFile(dir: string, path: string): string | null {
  let p = path.trim().replace(/\\/g, '/')
  if (!p || SCHEME.test(p) || p.startsWith('//')) return null
  try { p = decodeURIComponent(p) } catch { /* keep it as written */ }
  const parts = p.startsWith('/') ? [] : dir.split('/').filter(Boolean)
  for (const seg of p.split('/')) {
    if (!seg || seg === '.') continue
    if (seg === '..') {
      if (!parts.length) return null
      parts.pop()
      continue
    }
    parts.push(seg)
  }
  return parts.length ? parts.join('/') : null
}

/** What a link's `href`, written in a file in `dir`, points at. */
export function linkTarget(dir: string, href: string): LinkTarget {
  const h = href.trim()
  if (!h) return { kind: 'none' }
  if (h.startsWith('#')) return h.length > 1 ? { kind: 'anchor', anchor: decodeAnchor(h.slice(1)) } : { kind: 'none' }
  if (/^(https?:|mailto:)/i.test(h)) return { kind: 'web', href: h }
  const hash = h.indexOf('#')
  const path = (hash < 0 ? h : h.slice(0, hash)).replace(/\?.*$/, '')
  const anchor = hash < 0 || hash === h.length - 1 ? null : decodeAnchor(h.slice(hash + 1))
  const file = projectFile(dir, path)
  if (!file) return { kind: 'none' }
  return { kind: 'file', file, anchor, folder: /[\\/]$/.test(path) }
}

function decodeAnchor(a: string) {
  try { return decodeURIComponent(a) } catch { return a }
}

/** A line named in an anchor the way GitHub writes it (`#L12`, `#L12-L20`): the first line, or null. */
export function anchorLine(anchor: string | null): number | null {
  const m = anchor?.match(/^L(\d{1,7})(?:-L?\d{1,7})?$/)
  return m ? Number(m[1]) : null
}

/**
 * Heading anchors as GitHub makes them: lower case, punctuation dropped, spaces as hyphens, and a
 * `-1`, `-2`… on repeats. One slugger per render.
 */
export function slugger() {
  const seen = new Map<string, number>()
  return (text: string) => {
    const base = text.trim().toLowerCase().replace(/[^\p{L}\p{M}\p{N}\s_-]/gu, '').replace(/\s/g, '-')
    const n = seen.get(base)
    seen.set(base, (n ?? -1) + 1)
    return n === undefined ? base : `${base}-${n + 1}`
  }
}

/** The line (1-based) each top-level token starts on, from their `raw` text in order. */
export function tokenLines(tokens: ReadonlyArray<{ raw: string }>): number[] {
  const lines: number[] = []
  let line = 1
  for (const token of tokens) {
    lines.push(line)
    for (let i = 0; i < token.raw.length; i++) if (token.raw.charCodeAt(i) === 10) line++
  }
  return lines
}

/** A source line and where its block starts in the preview (px from the top of the page). */
export interface LineAnchor { line: number; top: number }

/**
 * Anchors in order of both line and place, the ones that would go back dropped (a folded `<details>`
 * hides its blocks at the place of its summary).
 */
export function orderedAnchors(anchors: readonly LineAnchor[]): LineAnchor[] {
  const out: LineAnchor[] = []
  for (const a of anchors) {
    const last = out[out.length - 1]
    if (!Number.isFinite(a.top) || !Number.isFinite(a.line)) continue
    if (last && (a.line <= last.line || a.top < last.top)) continue
    out.push(a)
  }
  return out
}

/** Where the page shows `line` (a fraction reads between lines), between the anchors either side of it. */
export function topForLine(anchors: readonly LineAnchor[], line: number): number {
  if (!anchors.length) return 0
  const first = anchors[0]!
  if (line <= first.line) return first.line > 1 ? first.top * Math.max(0, (line - 1) / (first.line - 1)) : first.top
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1]!
    const b = anchors[i]!
    if (line < b.line) return a.top + (b.top - a.top) * ((line - a.line) / (b.line - a.line))
  }
  return anchors[anchors.length - 1]!.top
}

/** The source line (fractional) the page shows at `top`: the inverse of `topForLine`. */
export function lineForTop(anchors: readonly LineAnchor[], top: number): number {
  if (!anchors.length) return 1
  const first = anchors[0]!
  if (top <= first.top) return first.top > 0 ? 1 + (first.line - 1) * Math.max(0, top / first.top) : first.line
  for (let i = 1; i < anchors.length; i++) {
    const a = anchors[i - 1]!
    const b = anchors[i]!
    if (top < b.top) return b.top === a.top ? a.line : a.line + (b.line - a.line) * ((top - a.top) / (b.top - a.top))
  }
  return anchors[anchors.length - 1]!.line
}

/** The Monaco language for a fenced block's info string (`ts`, `rust`, `sh`…), given the languages Monaco knows. */
export function fenceLanguage(
  info: string,
  languages: ReadonlyArray<{ id: string; aliases?: string[]; extensions?: string[] }>,
): string | null {
  const name = info.trim().split(/[\s{]/)[0]?.toLowerCase() ?? ''
  if (!name) return null
  // A language of its own wins over a stand-in (`vue`, once Monaco knows it).
  for (const l of languages) if (l.id === name) return l.id
  const alias = ALIASES[name] ?? name
  for (const l of languages) if (l.id === alias) return l.id
  for (const l of languages) if (l.aliases?.some(a => a.toLowerCase() === alias)) return l.id
  for (const l of languages) if (l.extensions?.some(e => e.toLowerCase() === `.${alias}`)) return l.id
  return null
}

const ALIASES: Record<string, string> = {
  sh: 'shell', bash: 'shell', zsh: 'shell', console: 'shell', shellscript: 'shell',
  ps: 'powershell', ps1: 'powershell', pwsh: 'powershell',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript',
  vue: 'html', svelte: 'html', xml: 'xml', svg: 'xml',
  jsonc: 'json', json5: 'json', toml: 'ini',
  yml: 'yaml', md: 'markdown', rs: 'rust', py: 'python', rb: 'ruby', kt: 'kotlin', cs: 'csharp', 'c#': 'csharp',
  'c++': 'cpp', golang: 'go', dockerfile: 'dockerfile', docker: 'dockerfile',
}

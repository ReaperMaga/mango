import { relativeTo } from '../lsp/uri.ts'
import { localImagePath } from './imagePaths.ts'
import { envPath, parseEnvPath } from './envPath.ts'

/**
 * Browsers open in the main pane as tabs next to chats, diffs and files. The id
 * carries the project and the browser's own id (the one its native webview is
 * labelled with, see `browser_open`). Not saved: a page does not survive a restart.
 */
const PREFIX = 'browser\u0001'

export const browserTabId = (projectPath: string, browserId: string) => `${PREFIX}${projectPath}\u0001${browserId}`

export const isBrowserTab = (id: string | null | undefined): id is string => !!id && id.startsWith(PREFIX)

export function parseBrowserTab(id: string | null | undefined) {
  if (!isBrowserTab(id)) return null
  const [, projectPath = '', browserId = ''] = id.split('\u0001')
  return { projectPath, browserId }
}

/** Hosts that mean "this computer": a dev server's page opens in Mango's browser, not the system's. */
const LOCAL_HOST = /^(localhost|127(?:\.\d{1,3}){3}|0\.0\.0\.0|\[::1?\]|[\w-]+(?:\.[\w-]+)*\.localhost)$/i

/** Mango's own origin on Windows (Tauri serves the UI and IPC from these, and the browser must never load them). */
const APP_HOST = /^(tauri|ipc|asset)\.localhost$/i

/** An http(s) URL of a server on this computer (localhost, 127.x, 0.0.0.0, [::1], *.localhost, not Mango itself). */
export function isLocalDevUrl(url: string): boolean {
  try {
    const u = new URL(url)
    return (u.protocol === 'http:' || u.protocol === 'https:') && !APP_HOST.test(u.hostname) && LOCAL_HOST.test(u.hostname)
  } catch {
    return false
  }
}

/**
 * What the user typed in the address bar, as a URL the browser loads, or null when it is not an
 * address (Mango does not search the web). `localhost:3000`, `127.0.0.1:8080/x`, `0.0.0.0:5173`,
 * `[::1]:3000` (and other IPv4 addresses) get `http://`; something with a dot and no spaces gets `https://`.
 */
export function normalizeAddress(input: string): string | null {
  const text = input.trim()
  if (!text) return null
  if (/^about:blank$/i.test(text)) return 'about:blank'
  if (/^https?:\/\//i.test(text)) return valid(text)
  // Another scheme (file:, javascript:, data:, mailto:): the browser does not load those.
  if (/^[a-z][a-z0-9+.-]*:(?!\d)/i.test(text)) return null
  if (/\s/.test(text)) return null
  const host = /^(\[[^\]]*\]|[^/:?#]+)/.exec(text)?.[1] ?? ''
  // This computer, or another on the network by its IP: dev servers there speak plain http.
  if (LOCAL_HOST.test(host) || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) return valid(`http://${text}`)
  if (host.includes('.')) return valid(`https://${text}`)
  return null
}

function valid(url: string): string | null {
  try {
    const u = new URL(url)
    if (APP_HOST.test(u.hostname)) return null
    return u.hostname || u.protocol === 'about:' ? u.href : null
  } catch {
    return null
  }
}

/**
 * The local file a markdown link points at: a relative or absolute path, or a `file:` URL.
 * Null for web addresses, other schemes, in-page anchors and anything that names no file.
 * Plain TypeScript so the chat's link handling is testable in plain Node.
 */
export function localFileLink(href: string): string | null {
  const h = href.trim()
  if (!h || h.startsWith('#') || h.startsWith('?')) return null
  const path = localImagePath(h)
  if (!path || path.startsWith('#') || path.startsWith('?')) return null
  return path
}

const MARKDOWN = /\.(md|markdown|mdx)$/i

/**
 * A chat link to a markdown file in the chat's folder (`root`: a local folder or an `env://`
 * project), as the path inside it the Files view uses (`/`-separated). `file` is what
 * `localFileLink` gave: relative to the folder, or absolute. A `#section` or `:line` after the
 * name is dropped. Null for other types and for anything outside the folder (or climbing out
 * of it with `..`).
 */
export function projectMarkdownFile(root: string, file: string): string | null {
  const path = file.replace(/#[^/\\]*$/, '').replace(/(?::\d+){1,2}$/, '').trim()
  return MARKDOWN.test(path) ? projectLink(root, path) : null
}

/** A short name for a page with no title yet: its host (and port), or the URL. */
export function hostOf(url: string): string {
  try {
    const u = new URL(url)
    return u.host || url
  } catch {
    return url
  }
}

export const isBlank = (url: string | null | undefined) => !url || url === 'about:blank'

/** Convert an already decoded chat link to a file-tab path. Only the backend
 * can determine where symlinks lead, so it checks the file again on every read. */
export function projectLink(root: string, path: string): string | null {
  const folder = parseEnvPath(root)?.dir ?? root
  if (!folder || /[\x00-\x1f]/.test(path)) return null
  const file = path.replace(/\\/g, '/')
  const rel = /^(?:\/|[a-z]:)/i.test(file) ? relativeTo(folder, file) : file.replace(/^(?:\.\/)+/, '')
  if (!rel || rel.includes(':') || rel.split(/\//).some(part => !part || part === '.' || part === '..')) return null
  return rel
}

/** Common source locations in links from agents, after URL decoding. */
export function chatFileLocation(path: string) {
  const match = /(?:#L(\d+)(?:C\d+)?(?:-L?\d+)?|:(\d+)(?::\d+)?)$/i.exec(path)
  const line = Number(match?.[1] ?? match?.[2])
  return match && Number.isSafeInteger(line) && line > 0
    ? { file: path.slice(0, match.index), line }
    : { file: path, line: null }
}

const TEXT_EXPORT = /\.(txt|log|md|mdx|markdown|rst|csv|tsv|json[lc]?|ndjson|ya?ml|toml|xml|ini|conf|diff|patch|sql|html?|svg|css|scss|[cm]?[jt]sx?|vue|svelte|py|rs|go|java|kt|swift|cpp|cc|c|h|hpp|cs|php|rb|sh|ps1)$/i
const PICTURE_EXPORT = /\.(png|apng|jpe?g|jfif|gif|webp|avif|bmp)$/i

/** Only after a click. Keep the read on the chat's machine and pass a single
 * file name to the reader. Never add the containing folder as a project. */
export function chatFilePreview(base: string, path: string) {
  const loc = parseEnvPath(base)
  if (!base || (base.startsWith('env://') && !loc) || /[\x00-\x1f]/.test(path)) return null
  const windows = !loc && /^[a-z]:[\\/]/i.test(base)
  const full = windows ? path.replace(/\\/g, '/') : path
  if (windows ? !/^[a-z]:\//i.test(full) : !full.startsWith('/')) return null
  const parts = full.slice(windows ? 3 : 1).split('/')
  if (parts.some(part => !part || part === '.' || part === '..' || /[\\:]/.test(part))) return null
  const file = parts.at(-1)!
  const kind = TEXT_EXPORT.test(file) ? 'text' : PICTURE_EXPORT.test(file) ? 'image' : null
  if (!kind) return null
  const dir = full.slice(0, Math.max(windows ? 3 : 1, full.lastIndexOf('/')))
  return { kind, root: loc ? envPath({ ...loc, dir }) : dir, file }
}

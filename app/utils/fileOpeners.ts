/**
 * Where project files open, by type: in a Mango tab, in the app the system has for the type (Blender
 * for `.blend`), or, for pages, pictures, PDFs, text and media, in Mango's browser. Built-in defaults send 3D, art and office files
 * to their system app; the user's own rules (Settings > Editor > File types, the only ones saved)
 * override them type by type. Any other type opens in Mango.
 *
 * Plain-Node testable. The backend refuses to hand runnable types to the system itself
 * (`file_ops::RUNNABLE_EXTENSIONS`, kept the same as `RUNNABLE` here, `tests/fileOpeners.test.ts`):
 * opened that way, a script or a program would run.
 */

export type FileOpener = 'mango' | 'system' | 'browser'
export interface FileOpenerRule { ext: string; open: FileOpener }

/** What opens in the system's own app out of the box, by kind: files Mango cannot show. */
export const DEFAULT_SYSTEM_GROUPS = {
  models: ['blend', 'fbx', 'max', 'ma', 'mb', 'c4d', '3ds', 'glb', 'usdz', 'spp', 'sbs', 'sbsar', 'ztl', 'zpr'],
  art: ['psd', 'psb', 'kra', 'xcf', 'ai', 'afphoto', 'afdesign', 'aseprite', 'clip'],
  documents: ['pdf', 'docx', 'xlsx', 'pptx', 'odt', 'ods'],
} as const satisfies Record<string, readonly string[]>
export type DefaultGroup = keyof typeof DEFAULT_SYSTEM_GROUPS

const DEFAULT_SYSTEM = new Set<string>(Object.values(DEFAULT_SYSTEM_GROUPS).flat())

/** Where a type opens without a rule of the user's. */
export const defaultOpener = (ext: string): FileOpener => (DEFAULT_SYSTEM.has(ext.toLowerCase()) ? 'system' : 'mango')

/** Types that run when the system opens them (programs, scripts, installers, shortcuts): never handed to it. */
export const RUNNABLE = [
  'app', 'appimage', 'appref-ms', 'application', 'apk', 'applescript', 'bash', 'bat', 'bin', 'cmd', 'com', 'command',
  'cpl', 'csh', 'deb', 'desktop', 'diagcab', 'exe', 'fish', 'gadget', 'hta', 'inf', 'ins', 'isp', 'jar', 'js', 'jse',
  'ksh', 'library-ms', 'lnk', 'mpkg', 'msc', 'msi', 'msix', 'msixbundle', 'msp', 'mst', 'pif', 'pkg', 'pl', 'ps1',
  'ps1xml', 'ps2', 'psc1', 'psm1', 'py', 'pyc', 'pyw', 'rb', 'reg', 'rpm', 'run', 'scf', 'scpt', 'scptd',
  'scr', 'search-ms', 'settingcontent-ms', 'sh', 'shb', 'terminal', 'tool', 'url', 'vb', 'vbe', 'vbs', 'workflow',
  'ws', 'wsc', 'wsf', 'wsh', 'xbap', 'xpi', 'zsh',
] as const

const RUNNABLE_SET = new Set<string>(RUNNABLE)
/**
 * What Mango's browser shows from a project (`local_site.rs`): pages, pictures, PDFs, text and media.
 * The same types as `isBrowserFile` in `utils/fileIcons.ts` (`tests/fileOpeners.test.ts` compares them).
 */
export const BROWSER_TYPES = [
  'html', 'htm', 'xhtml', 'svg', 'png', 'apng', 'jpg', 'jpeg', 'jfif', 'gif', 'webp', 'avif', 'bmp', 'ico', 'cur',
  'pdf', 'txt', 'md', 'mp4', 'webm', 'mp3', 'wav', 'ogg',
] as const
const BROWSER = new Set<string>(BROWSER_TYPES)
/** The same shape the backend accepts. */
const EXT = /^[a-z0-9][a-z0-9_+-]{0,23}$/

/** A file's type: its extension, lower case; '' when it has none. */
export function extOf(file: string): string {
  const name = file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1)
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
}

/** A type as typed (`.blend`, `*.FBX`, ` psd `) made plain: `blend`, `fbx`, `psd`. */
export const cleanExt = (typed: string) => typed.trim().replace(/^\*?\./, '').toLowerCase()

export const isRunnable = (ext: string) => RUNNABLE_SET.has(ext.toLowerCase())
export const canOpenInBrowser = (ext: string) => BROWSER.has(ext.toLowerCase())

export type ExtProblem = 'empty' | 'invalid' | 'runnable' | 'taken'

/** What is wrong with a type someone typed, already cleaned; null when it can have a rule. */
export function extProblem(ext: string, taken: readonly FileOpenerRule[] = []): ExtProblem | null {
  if (!ext) return 'empty'
  if (!EXT.test(ext)) return 'invalid'
  if (isRunnable(ext)) return 'runnable'
  if (taken.some(r => r.ext === ext)) return 'taken'
  return null
}

/** Whether the system's app may be asked to open this file at all (it has a type, not a runnable one). */
export function canOpenInSystem(file: string): boolean {
  const ext = extOf(file)
  return EXT.test(ext) && !isRunnable(ext)
}

/** The openers a type may have: the browser only for what it can show. */
export function openersFor(ext: string): FileOpener[] {
  return canOpenInBrowser(ext) ? ['mango', 'system', 'browser'] : ['mango', 'system']
}

/** Where a file opens: the user's rule for its type, else the built-in default. Anything runnable opens in Mango. */
export function openerFor(rules: readonly FileOpenerRule[], file: string): FileOpener {
  const ext = extOf(file)
  if (!canOpenInSystem(file)) return 'mango'
  const rule = rules.find(r => r.ext === ext)
  return rule && openersFor(ext).includes(rule.open) ? rule.open : defaultOpener(ext)
}

/** What a newly added rule starts as: away from the type's default (a default type back to Mango, any other to its system app). */
export const newRuleOpener = (ext: string): FileOpener => (defaultOpener(ext) === 'system' ? 'mango' : 'system')

/** The user's saved rules as this build reads them: anything unreadable, runnable or repeated is left out. */
export function normalizeFileOpeners(saved: unknown): FileOpenerRule[] {
  if (!Array.isArray(saved)) return []
  const out: FileOpenerRule[] = []
  for (const item of saved) {
    const r = item as Partial<FileOpenerRule> | null
    if (!r || typeof r.ext !== 'string' || typeof r.open !== 'string') continue
    const ext = cleanExt(r.ext)
    if (extProblem(ext, out) || !(openersFor(ext) as string[]).includes(r.open)) continue
    out.push({ ext, open: r.open as FileOpener })
  }
  return out
}

/** Art and model files may have a separate render next to them. */
const ARTWORK = new Set<string>([...DEFAULT_SYSTEM_GROUPS.models, ...DEFAULT_SYSTEM_GROUPS.art])
export const isArtwork = (file: string) => ARTWORK.has(extOf(file))

/** One matching render in the same folder. Prefer animation and explicit preview names. */
export function artworkPreview(file: string, siblings: readonly { path: string; isDir: boolean }[]): string | null {
  if (!isArtwork(file)) return null
  const stem = file.slice(0, file.lastIndexOf('.'))
  const names = new Map<string, string>()
  for (const { path, isDir } of siblings) {
    if (!isDir && path.startsWith(stem + '.')) names.set(path.slice(stem.length + 1).toLowerCase(), path)
  }
  for (const ext of ['gif', 'webp', 'png', 'jpg', 'jpeg']) {
    const match = names.get('preview.' + ext) ?? names.get(ext)
    if (match) return match
  }
  return null
}

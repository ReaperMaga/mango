import type { ChatImage, EnvFile, FileBytes, FileContent, FsAhead, FsDeleted, FsEntry, FsListing, WriteResult } from '~/types/ipc'
import { RULES_QUESTION } from '~/utils/reviewRulesAsk'

/**
 * In-memory project files for the browser preview (no Tauri). Implements the
 * `fs_*` commands from types/ipc.ts, plus `env_files` and `env_gitignore_add`.
 * Every project gets its own copy of one small tree, so edits stick while the
 * page is open and saving really works. What is ignored follows the project's
 * root `.gitignore` (simple names and folders only), as if it were a git repository.
 */

interface MockFile { text: string | null; modifiedMs: number; size?: number }

/** Stands in for the backend's SHA-256. */
function hashOf(text: string) {
  let h = 2166136261
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619)
  return `${text.length}-${(h >>> 0).toString(16)}`
}

const MIN = 60_000
const wait = (ms: number) => new Promise(r => setTimeout(r, ms))

const SEED: Record<string, string | null> = {
  'README.md': '# Mango\n\nA desktop workbench for coding agents: pick a project, run several\nClaude Code and Codex chats side by side, review and commit changes.\n\n## Develop\n\n```bash\npnpm install\npnpm dev\n```\n',
  'package.json': '{\n  "name": "mango",\n  "private": true,\n  "type": "module",\n  "version": "0.1.1",\n  "scripts": {\n    "dev": "nuxt dev",\n    "build": "nuxt generate",\n    "app": "tauri dev"\n  }\n}\n',
  'nuxt.config.ts': "export default defineNuxtConfig({\n  ssr: false,\n  modules: ['@pinia/nuxt'],\n  devServer: { host: '127.0.0.1', port: 1420 },\n})\n",
  'tsconfig.json': '{\n  "extends": "./.nuxt/tsconfig.json"\n}\n',
  '.gitignore': 'node_modules\n.nuxt\n.output\nsrc-tauri/target\n/.env\n',
  '.env': '# Local settings for the dev server: never commit this file\nDATABASE_URL=postgres://mango:secret@localhost:5432/mango\nAPI_KEY=sk-test-4f9a2c71e0b3\nGREETING="Hello, Mango # not a comment"\nDEBUG=true\n',
  '.env.local': '# Overrides for this machine\nDEBUG=false\nPORT=1420\n',
  '.env.example': '# Copy to .env and fill in\nDATABASE_URL=\nAPI_KEY=\nGREETING="Hello"\nDEBUG=false\n',
  'app/app.vue': '<script setup lang="ts">\nimport { useWorkspace } from \'~/stores/workspace\'\n\nconst ws = useWorkspace()\nonMounted(() => ws.init())\n</script>\n\n<template>\n  <div class="app">\n    <AppTitlebar />\n    <AppWorkspace v-if="ws.hasProject" />\n  </div>\n</template>\n',
  'app/stores/workspace.ts': "import { defineStore } from 'pinia'\n\nexport const useWorkspace = defineStore('workspace', {\n  state: () => ({\n    openProjects: [] as string[],\n    activeProjectPath: null as string | null,\n    sidebarOpen: true,\n  }),\n  actions: {\n    toggleSidebar() {\n      this.sidebarOpen = !this.sidebarOpen\n    },\n  },\n})\n",
  'app/stores/git.ts': "import { defineStore } from 'pinia'\n\n/** All git state goes through here; it refreshes after every action. */\nexport const useGit = defineStore('git', {\n  state: () => ({ repos: {} as Record<string, unknown> }),\n})\n",
  'app/utils/time.ts': "/** Relative time for lists. */\nexport function relativeTime(ts: number, now = Date.now()): string {\n  const s = Math.max(0, Math.round((now - ts) / 1000))\n  if (s < 45) return 'now'\n  const m = Math.round(s / 60)\n  if (m < 60) return `${m}m`\n  const h = Math.round(m / 60)\n  if (h < 24) return `${h}h`\n  return `${Math.round(h / 24)}d`\n}\n",
  'app/utils/paths.ts': "/** Last segment of a path, either separator. */\nexport const baseName = (p: string) => p.replace(/[\\\\/]+$/, '').split(/[\\\\/]/).pop() || p\n",
  'app/assets/css/tokens.css': ':root {\n  --font-ui: \'Inter Variable\', ui-sans-serif, system-ui, sans-serif;\n  --font-mono: \'JetBrains Mono Variable\', ui-monospace, monospace;\n  --radius-sm: 6px;\n}\n',
  'app/components/AppWorkspace.vue': '<template>\n  <div class="workspace">\n    <AppSidebar />\n    <ChatArea />\n  </div>\n</template>\n\n<style scoped>\n.workspace { display: flex; flex: 1; min-height: 0; }\n</style>\n',
  'mobile/modules/mango-ssh/index.ts': "export { default } from './src/MangoSshModule'\n",
  'public/icon.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120">\n  <path fill="#ff9d43" d="M61 30C80 23 99 37 97 59C95 84 77 104 52 106C31 108 15 98 15 83C15 69 29 63 34 49C39 37 48 32 61 30Z"/>\n  <path fill="#69b27a" d="M63 24C64 11 77 5 94 9C90 22 78 28 63 24Z"/>\n</svg>\n',
  'public/changes-panel.png': null,
  'scripts/try-agent.ts': "// Drive an agent adapter against the real CLI, outside the app.\nconst [agent, cwd, prompt] = process.argv.slice(2)\nconsole.log({ agent, cwd, prompt })\n",
  'src-tauri/Cargo.toml': '[package]\nname = "mango"\nversion = "0.1.1"\nedition = "2021"\n\n[dependencies]\ntauri = { version = "2", features = [] }\nserde = { version = "1", features = ["derive"] }\n',
  'src-tauri/src/main.rs': 'fn main() {\n    mango_lib::run()\n}\n',
  'src-tauri/src/lib.rs': 'mod files;\nmod git;\n\n#[cfg_attr(mobile, tauri::mobile_entry_point)]\npub fn run() {\n    tauri::Builder::default()\n        .run(tauri::generate_context!())\n        .expect("error while running Mango");\n}\n',
  'src-tauri/target/.rustc_info.json': '{}\n',
  'node_modules/.modules.yaml': 'layoutVersion: 5\n',
  '.nuxt/nuxt.d.ts': '/// <reference types="nuxt" />\n',
}

const metaText = (guid: number) => `fileFormatVersion: 2\nguid: ${guid.toString(16).padStart(32, '0')}\n`

/** The `fruit-stand` project: a Unity project (see mockGit.ts), with one .meta that lost its asset and one asset without. */
const UNITY_SEED: Record<string, string | null> = (() => {
  const files: Record<string, string | null> = {
    'Assets/Scenes/Farm.unity': '%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!1 &100\nGameObject:\n  m_Name: Well\n',
    'Assets/Scenes/Menu.unity': '%YAML 1.1\n--- !u!1 &100\nGameObject:\n  m_Name: Menu\n',
    'Assets/Prefabs/Crate.prefab': `%YAML 1.1\n--- !u!23 &200\nMeshRenderer:\n  m_Materials:\n  - {fileID: 2100000, guid: ${(1).toString(16).padStart(32, '0')}, type: 2}\n`,
    'Assets/Materials/Wood.mat': '%YAML 1.1\n--- !u!21 &2100000\nMaterial:\n  m_Name: Wood\n',
    'Assets/Scripts/Inventory/InventoryGrid.cs': 'using UnityEngine;\n\npublic class InventoryGrid : MonoBehaviour\n{\n}\n',
    'Assets/Scripts/FruitStand.asmdef': '{\n  "name": "FruitStand"\n}\n',
    'Assets/Editor/CropBaker.cs': 'using UnityEditor;\n',
    'Assets/Resources/Crops.asset': '%YAML 1.1\n--- !u!114 &11400000\nMonoBehaviour:\n  m_Name: Crops\n',
    'Assets/Plugins/Native.dll': null,
    'Assets/StreamingAssets/levels.json': '{}\n',
    'Assets/Art/Orchard.blend': null,
    'Assets/Art/Orchard.gif': null,
    'Assets/Art/Crate.fbx': null,
    'Assets/Art/Crate.png': null,
    'Assets/Art/Leaves.shadergraph': '{}\n',
    'Assets/Art/Water.shader': 'Shader "Fruit/Water"\n{\n}\n',
    'Assets/Art/Pickup.vfx': '%YAML 1.1\n',
    'Assets/Animation/Walk.anim': '%YAML 1.1\n',
    'Assets/Animation/Farmer.controller': '%YAML 1.1\n',
    'Assets/Audio/Birds.wav': null,
    'Assets/Audio/Main.mixer': '%YAML 1.1\n',
    'Assets/UI/Hud.uxml': '<UXML />\n',
    'Assets/UI/Hud.uss': '.hud {\n  flex-grow: 1;\n}\n',
    'Assets/UI/Controls.inputactions': '{}\n',
    'Assets/UI/Inter.ttf': null,
  }
  // Every entry and folder below Assets has its .meta; the first gets guid 1, the crate's reference.
  const entries = new Set<string>(['Assets/Materials/Wood.mat'])
  for (const path of Object.keys(files)) {
    const parts = path.split('/')
    for (let i = 2; i <= parts.length; i++) entries.add(parts.slice(0, i).join('/'))
  }
  ;[...entries].forEach((path, i) => { files[`${path}.meta`] = metaText(i + 1) })
  return {
    ...files,
    'Assets/Scripts/OldShop.cs.meta': metaText(900),
    'Assets/Scripts/NewShop.cs': 'public class NewShop {}\n',
    'Packages/manifest.json': '{\n  "dependencies": {\n    "com.unity.inputsystem": "1.20.0",\n    "com.unity.render-pipelines.universal": "17.5.0",\n    "com.cysharp.unitask": "https://github.com/Cysharp/UniTask.git"\n  }\n}\n',
    'ProjectSettings/ProjectVersion.txt': 'm_EditorVersion: 6000.5.8f1\nm_EditorVersionWithRevision: 6000.5.8f1 (5d2e9b07a3c1)\n',
    'ProjectSettings/ProjectSettings.asset': 'PlayerSettings:\n  companyName: Orchard Studio\n  productName: Fruit Stand\n  bundleVersion: 0.3.0\n  activeInputHandler: 1\n',
    'ProjectSettings/GraphicsSettings.asset': 'GraphicsSettings:\n  m_CustomRenderPipeline: {fileID: 11400000, guid: 000000000000000000000000000000aa, type: 2}\n',
    'ProjectSettings/EditorBuildSettings.asset': 'EditorBuildSettings:\n  m_Scenes:\n  - enabled: 1\n    path: Assets/Scenes/Farm.unity\n  - enabled: 0\n    path: Assets/Scenes/Menu.unity\n',
    'Library/ArtifactDB': null,
    'Temp/UnityLockfile': null,
    'Assembly-CSharp.csproj': '<Project />\n',
    'fruit-stand.sln': '\n',
    'README.md': '# Fruit Stand\n',
  }
})()

/** Review rules (`REVIEW.md`): one project has a list, one a page of its own, the others none. */
const RULES_SEED: Record<string, string> = {
  mango: '# Review rules\n\n- Every new backend command has a mock, so the preview keeps working\n- Settings saved by older versions still load\n- New text is there in English, German and Russian\n- Don’t report code style or naming\n',
  'orchard-api': `# Reviewing orchard-api

This service is called by the shop and by two partners. What they send stays valid.

## Requests

- A new field in an answer is optional for whoever reads it.
- Every list has a limit and a way to the next page.
  - The limit is checked on the server.
- Errors keep their \`code\`: partners decide by it.

\`\`\`json
{ "code": "rate_limited", "retryAfter": 30 }
\`\`\`

## Database

1. A migration can run while the old version still serves.
2. No migration takes a lock on \`orders\`.
3. What is deleted can be brought back for 30 days.

## Rate limits

- A limit counts for each key, never for each address.
- Whoever is over it is told when to come back.

## Not worth a remark

- Names, formatting and the order of imports.
- Missing comments.
`,
}

const seedOf = (root: string) => {
  const seed = /(^|\/)fruit-stand(\/|$)/.test(root) ? UNITY_SEED : SEED
  const rules = RULES_SEED[root.split('/').pop() ?? '']
  return rules ? { ...seed, 'REVIEW.md': rules } : seed
}

const IDEAS = [
  'Simulated: The dev port is the same in nuxt.config.ts and tauri.conf.json',
  'Simulated: What a component keeps open is closed when it goes',
  'Simulated: Every path is made with utils/paths.ts, also on Windows',
]

/** What a model answers when it is asked for review rules (`utils/reviewRulesAsk.ts`); null: something else was asked. */
export async function mockRuleIdeas(prompt: string): Promise<string | null> {
  if (!prompt.startsWith(RULES_QUESTION)) return null
  await wait(2200)
  const ideas = IDEAS.filter(rule => !prompt.includes(rule)).slice(0, 2)
  return ideas.length ? `Simulated. No model was contacted.\n\n${ideas.map(rule => `- ${rule}`).join('\n')}` : 'NONE'
}

const projects = new Map<string, Map<string, MockFile>>()
/** Folders that exist without a file in them: made here, or emptied here. */
const folders = new Map<string, Set<string>>()

function foldersOf(root: string) {
  let dirs = folders.get(root)
  if (!dirs) folders.set(root, (dirs = new Set()))
  return dirs
}

function filesOf(root: string) {
  let files = projects.get(root)
  if (!files) {
    files = new Map()
    let i = 0
    for (const [path, text] of Object.entries(seedOf(root))) {
      files.set(path, { text, modifiedMs: Date.now() - (++i * 7 + 3) * MIN, size: text === null ? 184_320 : undefined })
    }
    projects.set(root, files)
  }
  return files
}

function clean(rel: string) {
  if (rel.startsWith('/') || rel.split('/').some(s => s === '..')) throw new Error(`"${rel}" is not a path inside the project`)
  return rel
}

/** The root `.gitignore`'s patterns, read the simple way: a name or folder, `/` anchors ignored, `\\` escapes undone. */
function ignorePatterns(root: string) {
  const text = filesOf(root).get('.gitignore')?.text ?? ''
  return text.split(/\r?\n/)
    .map(l => l.trim())
    .filter(l => l && !l.startsWith('#') && !l.startsWith('!'))
    .map(l => l.replace(/^\//, '').replace(/\/$/, '').replace(/\\(.)/g, '$1'))
}

const isIgnored = (root: string, path: string) =>
  ignorePatterns(root).some(i => path === i || path.startsWith(`${i}/`))

function listDir(root: string, dir: string): FsListing {
  dir = clean(dir).replace(/\/+$/, '')
  const files = filesOf(root)
  const prefix = dir ? `${dir}/` : ''
  const seen = new Map<string, FsEntry>()
  for (const path of files.keys()) {
    if (!path.startsWith(prefix)) continue
    const rest = path.slice(prefix.length)
    const name = rest.split('/')[0]!
    const full = prefix + name
    if (!seen.has(name)) seen.set(name, { name, path: full, isDir: rest.includes('/'), ignored: isIgnored(root, full) })
  }
  for (const path of foldersOf(root)) {
    if (!path.startsWith(prefix) || path === prefix) continue
    const name = path.slice(prefix.length).split('/')[0]!
    if (name) seen.set(name, { name, path: prefix + name, isDir: true, ignored: isIgnored(root, prefix + name) })
  }
  if (dir && !seen.size && !foldersOf(root).has(dir)) throw new Error(`${dir} no longer exists`)
  const entries = [...seen.values()].sort((a, b) =>
    a.isDir === b.isDir ? a.name.toLowerCase().localeCompare(b.name.toLowerCase()) : a.isDir ? -1 : 1)
  return { entries, truncated: false }
}

/** `fs_list_dir` with `ahead`: whole listings of the first subfolders not ignored, within the backend's caps. */
function listAhead(root: string, listing: FsListing): FsListing {
  const ahead: FsAhead[] = []
  let left = 2000
  for (const e of listing.entries) {
    if (ahead.length === 24) break
    if (!e.isDir || e.ignored || e.name === 'node_modules') continue
    const sub = listDir(root, e.path).entries
    if (sub.length > left) continue
    left -= sub.length
    ahead.push({ dir: e.path, entries: sub })
  }
  return { ...listing, ahead }
}

function readFile(root: string, file: string, limit?: number): FileContent {
  const f = filesOf(root).get(clean(file))
  if (!f) throw new Error(`${file} no longer exists`)
  const size = f.size ?? new TextEncoder().encode(f.text ?? '').length
  if (limit !== undefined && size > limit) return { text: null, binary: false, tooLarge: true, size, bom: false, modifiedMs: f.modifiedMs }
  return { text: f.text, binary: f.text === null, tooLarge: false, size, bom: false, modifiedMs: f.modifiedMs, hash: f.text === null ? undefined : hashOf(f.text) }
}

/** A picture for a binary image in the seed tree, drawn once per file. */
const pictures = new Map<string, string>()
function picture(file: string): string {
  let data = pictures.get(file)
  if (!data) {
    const c = document.createElement('canvas')
    c.width = 640
    c.height = 400
    const g = c.getContext('2d')!
    const sky = g.createLinearGradient(0, 0, 0, 400)
    sky.addColorStop(0, '#2b3a2f')
    sky.addColorStop(1, '#f5a524')
    g.fillStyle = sky
    g.fillRect(0, 0, 640, 400)
    g.fillStyle = '#f7c948'
    g.beginPath(); g.arc(470, 150, 64, 0, Math.PI * 2); g.fill()
    g.fillStyle = '#1d2a21'
    g.beginPath(); g.moveTo(0, 400); g.lineTo(180, 230); g.lineTo(330, 330); g.lineTo(460, 250); g.lineTo(640, 400); g.fill()
    data = c.toDataURL('image/png').split(',')[1]!
    pictures.set(file, data)
  }
  return data
}

/** A short soft tone as a WAV for the demo project's sound files, made once. */
let wav: string | null = null
function toneWav(): string {
  if (wav) return wav
  const rate = 8000
  const count = Math.floor(rate * 0.5)
  const buf = new ArrayBuffer(44 + count * 2)
  const view = new DataView(buf)
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) view.setUint8(at + i, s.charCodeAt(i)) }
  text(0, 'RIFF'); view.setUint32(4, 36 + count * 2, true); text(8, 'WAVE'); text(12, 'fmt ')
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true)
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
  text(36, 'data'); view.setUint32(40, count * 2, true)
  for (let i = 0; i < count; i++) {
    const fade = Math.min(1, i / 200, (count - i) / 200)
    view.setInt16(44 + i * 2, Math.sin((2 * Math.PI * 440 * i) / rate) * 0.2 * fade * 32767, true)
  }
  let bin = ''
  for (const b of new Uint8Array(buf)) bin += String.fromCharCode(b)
  wav = btoa(bin)
  return wav
}

function readBytes(root: string, file: string): FileBytes {
  const f = filesOf(root).get(clean(file))
  if (!f) throw new Error(`${file} no longer exists`)
  if (f.text !== null) {
    const bytes = new TextEncoder().encode(f.text)
    let bin = ''
    for (const b of bytes) bin += String.fromCharCode(b)
    return { data: btoa(bin), size: bytes.length, modifiedMs: f.modifiedMs }
  }
  if (/\.wave?$/i.test(file)) {
    const data = toneWav()
    return { data, size: Math.floor(data.length * 3 / 4), modifiedMs: f.modifiedMs }
  }
  const data = picture(file)
  return { data, size: Math.floor(data.length * 3 / 4), modifiedMs: f.modifiedMs }
}

function writeFile(root: string, file: string, text: string, expected: number | null, expectedHash?: string | null): WriteResult {
  const f = filesOf(root).get(clean(file))
  if (!f) throw new Error(`Could not save ${file}: it no longer exists`)
  const changed = expectedHash ? hashOf(f.text ?? '') !== expectedHash : expected !== null && f.modifiedMs !== expected
  if (changed) return { saved: false, modifiedMs: f.modifiedMs }
  f.text = text
  f.modifiedMs = Date.now()
  return { saved: true, modifiedMs: f.modifiedMs, hash: hashOf(text) }
}

const isFolder = (root: string, rel: string) =>
  foldersOf(root).has(rel) || [...filesOf(root).keys(), ...foldersOf(root)].some(p => p.startsWith(`${rel}/`))

/** The file part of a project-relative path, refused when it is not a file name. */
function fileRel(file: string) {
  const rel = clean(file)
  const name = rel.split('/').pop() ?? ''
  if (!rel || rel.endsWith('/') || name === '.' || name === '..' || rel.split('/').some(s => !s)) {
    throw new Error(`"${file}" is not a path inside the project`)
  }
  return rel
}

function createFile(root: string, file: string, text: string): WriteResult {
  const rel = fileRel(file)
  const files = filesOf(root)
  if (files.has(rel) || isFolder(root, rel)) throw new Error(`${rel} already exists`)
  const dir = rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/')) : ''
  if (dir && files.has(dir)) throw new Error(`${dir} is not a folder`)
  if (dir && !isFolder(root, dir)) throw new Error(`${dir} no longer exists`)
  const modifiedMs = Date.now()
  files.set(rel, { text, modifiedMs })
  return { saved: true, modifiedMs }
}

function deleteFile(root: string, file: string) {
  const rel = fileRel(file)
  const files = filesOf(root)
  if (!files.has(rel)) {
    throw new Error(isFolder(root, rel) ? `${rel} is a folder; only files can be deleted here` : `${rel} no longer exists`)
  }
  files.delete(rel)
}

const beside = (rel: string, name: string) => rel.slice(0, rel.lastIndexOf('/') + 1) + plainName(name)

function createDir(root: string, dir: string) {
  const rel = fileRel(dir)
  if (filesOf(root).has(rel) || isFolder(root, rel)) throw new Error(`${rel} already exists`)
  foldersOf(root).add(rel)
}

function rename(root: string, path: string, name: string) {
  const from = fileRel(path)
  const to = beside(from, name)
  const files = filesOf(root)
  if (!files.has(from) && !isFolder(root, from)) throw new Error(`${from} no longer exists`)
  if (to === from) return
  if (files.has(to) || isFolder(root, to)) throw new Error(`${to} already exists`)
  const inside = (p: string) => p === from || p.startsWith(`${from}/`)
  for (const [p, f] of [...files]) if (inside(p)) { files.delete(p); files.set(to + p.slice(from.length), f) }
  const dirs = foldersOf(root)
  for (const p of [...dirs]) if (inside(p)) { dirs.delete(p); dirs.add(to + p.slice(from.length)) }
}

function duplicate(root: string, file: string, name: string) {
  const from = fileRel(file)
  const files = filesOf(root)
  const f = files.get(from)
  if (!f) throw new Error(`${from} is not a file`)
  const to = beside(from, name)
  if (files.has(to) || isFolder(root, to)) throw new Error(`${to} already exists`)
  files.set(to, { ...f, modifiedMs: Date.now() })
}

/** node_modules plays what a real Recycle Bin refuses: it is too deep. */
function deleteEntry(root: string, path: string, isDir: boolean, permanent: boolean): FsDeleted {
  const rel = fileRel(path)
  const files = filesOf(root)
  if (!files.has(rel) && !isFolder(root, rel)) throw new Error(`${rel} no longer exists`)
  if (files.has(rel) === isDir) throw new Error(`${rel} has changed since you were asked. Refresh and try again.`)
  if (!permanent && (root.startsWith('env://') || rel === 'node_modules')) {
    return { deleted: false, reason: 'The Recycle Bin cannot take it: the drive has none, or it is too large or its path too long.' }
  }
  const inside = (p: string) => p === rel || p.startsWith(`${rel}/`)
  for (const p of [...files.keys()]) if (inside(p)) files.delete(p)
  const dirs = foldersOf(root)
  for (const p of [...dirs]) if (inside(p)) dirs.delete(p)
  // The folder it was in stays, empty or not.
  if (rel.includes('/')) dirs.add(rel.slice(0, rel.lastIndexOf('/')))
  return { deleted: true, reason: null }
}

function plainName(name: string) {
  if (!name || name === '.' || name === '..' || /[\\/\0\r\n]/.test(name)) throw new Error(`"${name}" is not a file name`)
  return name
}

const TEMPLATES = ['.env.example', '.env.sample', '.env.template', 'example.env', 'sample.env', 'template.env']
/** `.env`, `.env.*` or `*.env`, but not the example/template files projects commit for others to copy. */
const isEnvName = (name: string) =>
  (name === '.env' || name.startsWith('.env.') || name.endsWith('.env')) && !TEMPLATES.includes(name.toLowerCase())

function envFiles(root: string, extra: string[]): EnvFile[] {
  extra.forEach(plainName)
  const out: EnvFile[] = []
  for (const [path, f] of filesOf(root)) {
    if (path.includes('/') || !(isEnvName(path) || extra.includes(path))) continue
    const size = f.size ?? new TextEncoder().encode(f.text ?? '').length
    out.push({ name: path, size, modifiedMs: f.modifiedMs, ignored: isIgnored(root, path) })
  }
  const lower = (s: string) => s.toLowerCase()
  return out.sort((a, b) =>
    Number(a.name !== '.env') - Number(b.name !== '.env')
    || (lower(a.name) < lower(b.name) ? -1 : lower(a.name) > lower(b.name) ? 1 : 0)
    || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/** The .gitignore line for a project-relative path, or `*.<ext>` as it is (env_files.rs `gitignore_line`). */
function gitignoreLine(name: string) {
  if (name.startsWith('*.')) {
    if (!/^[\p{L}\p{N}_-]+$/u.test(name.slice(2))) throw new Error(`"${name.slice(2)}" is not a file extension`)
    return name
  }
  const dir = name.endsWith('/')
  const rel = dir ? name.slice(0, -1) : name
  rel.split('/').forEach(plainName)
  const line = `/${rel.replace(/[*?[]/g, c => `\\${c}`)}`
  return dir ? `${line}/` : line.replace(/ +$/, m => '\\ '.repeat(m.length))
}

function gitignoreAdd(root: string, name: string) {
  const line = gitignoreLine(name)
  const files = filesOf(root)
  const f = files.get('.gitignore')
  if (!f) {
    files.set('.gitignore', { text: `${line}\n`, modifiedMs: Date.now() })
    return
  }
  const text = f.text ?? ''
  if (text.split('\n').some(l => l.replace(/\r$/, '') === line)) return
  const eol = text.includes('\r\n') ? '\r\n' : '\n'
  f.text = `${text}${text && !text.endsWith('\n') ? eol : ''}${line}${eol}`
  f.modifiedMs = Date.now()
}

export async function mockFiles(cmd: string, args: any): Promise<any> {
  // A remote project answers over SSH: slow enough here to see what a round trip costs.
  await wait(String(args.root ?? '').startsWith('env://') ? 350 : 40)
  switch (cmd) {
    case 'fs_list_dir': {
      const listing = listDir(args.root, args.dir)
      return args.ahead ? listAhead(args.root, listing) : listing
    }
    case 'fs_read_file': return readFile(args.root, args.file, args.limit)
    case 'fs_blend_thumbnail': return args.file === 'Assets/Art/Orchard.blend' ? picture(args.file) : null
    case 'fs_read_bytes': return readBytes(args.root, args.file)
    case 'fs_write_file': return writeFile(args.root, args.file, args.text, args.expectedModifiedMs, args.expectedHash)
    case 'fs_create_file': return createFile(args.root, args.file, args.text)
    case 'fs_delete_file': return deleteFile(args.root, args.file)
    // The preview has no links: where a path leads is where it says.
    case 'fs_inside': return (args.paths as string[]).map(p => !filesOf(args.root).has(clean(p)))
    case 'fs_create_dir': return createDir(args.root, args.dir)
    case 'fs_rename': return rename(args.root, args.path, args.name)
    case 'fs_duplicate': return duplicate(args.root, args.file, args.name)
    case 'fs_delete': return deleteEntry(args.root, args.path, args.isDir, args.permanent)
    case 'fs_reveal': throw new Error('The browser preview has no file manager to open.')
    case 'fs_open_external': throw new Error('The browser preview cannot open files in other apps.')
    case 'env_files': return envFiles(args.root, args.extra ?? [])
    case 'env_gitignore_add': return gitignoreAdd(args.root, args.name)
  }
  throw new Error(`mock: unknown command ${cmd}`)
}

/** `chat_image` in the browser preview: only the demo project's pictures, by relative or absolute path. */
export async function mockChatImage(path: string, base: string | null): Promise<ChatImage> {
  await wait(40)
  const root = base ?? ''
  const rel = root && path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path
  const f = root && !rel.startsWith('/') ? filesOf(root).get(clean(rel)) : undefined
  if (!f || f.text !== null) throw new Error(`The browser preview can only show pictures from the demo project, not ${path}`)
  const b = readBytes(root, rel)
  return { data: b.data, mime: 'image/png', size: b.size, modifiedMs: b.modifiedMs }
}

/** Browser preview only: put a file "on disk" (null text: a binary one), or take it away (undefined). The mock git's merges use it. */
export function mockSetFile(root: string, file: string, text: string | null | undefined) {
  const files = filesOf(root)
  if (text === undefined) files.delete(file)
  else files.set(file, { text, modifiedMs: Date.now(), size: text === null ? 2_048 : undefined })
}

/** Browser preview only: what a file holds "on disk" (null: binary), undefined when it isn't there. */
export function mockFileText(root: string, file: string): string | null | undefined {
  const f = filesOf(root).get(file)
  return f ? f.text : undefined
}

/** Browser preview only: change a file "on disk", the way an agent would, to try the editor's conflict handling. */
export function mockTouchFile(root: string, file: string, text: string) {
  const f = filesOf(root).get(file)
  if (f) { f.text = text; f.modifiedMs = Date.now() }
}

/**
 * Committed versions for the browser preview (`git_base`), so the editor's change markers show:
 * the files the mock repository lists as modified differ from the seed here; the rest match it.
 */
const BASE: Record<string, string> = {
  'app/stores/workspace.ts': "import { defineStore } from 'pinia'\n\n// Projects and layout.\nexport const useWorkspace = defineStore('workspace', {\n  state: () => ({\n    openProjects: [] as string[],\n    activeProject: null as string | null,\n  }),\n  actions: {\n    toggleSidebar() {\n      this.sidebarOpen = !this.sidebarOpen\n    },\n  },\n})\n",
  'README.md': '# Mango\n\nA desktop workbench for coding agents.\n\n## Develop\n\n```bash\npnpm install\npnpm dev\n```\n',
}

export async function mockBaseFile(file: string): Promise<string | null> {
  await wait(60)
  const seed = SEED[file]
  return BASE[file] ?? (typeof seed === 'string' ? seed : null)
}

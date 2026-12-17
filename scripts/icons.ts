/** Regenerate desktop, web, docs and mobile icons from assets/icon.svg. */
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const sourcePath = join(root, 'assets/icon.svg')
const source = await readFile(sourcePath, 'utf8')
const viewBox = source.match(/viewBox="([^"]+)"/)?.[1]
const artwork = source.match(/<svg\b[^>]*>([\s\S]*?)<\/svg>\s*$/)?.[1]
if (viewBox !== '0 0 120 120' || !artwork) throw new Error('Expected the 120-unit Mango mark in assets/icon.svg')

const scratch = await mkdtemp(join(tmpdir(), 'mango-icons-'))
function tauriIcon(input: string, output: string, size?: number) {
  const args = [join(root, 'node_modules/@tauri-apps/cli/tauri.js'), 'icon', input, '--output', output]
  if (size) args.push('--png', String(size))
  const run = spawnSync(process.execPath, args, { cwd: root, encoding: 'utf8', windowsHide: true })
  if (run.error) throw run.error
  if (run.status !== 0) throw new Error(`Icon generation failed: ${run.stderr || run.stdout}`)
}

// Match each platform's canvas and safe area. Launchers supply their own masks.
async function mobileIcon(name: string, size: number, scale = 1, background?: string, mono = false) {
  const pad = 60 * (1 - scale)
  const paths = mono ? artwork!.replace(/fill="#[0-9a-f]+"/gi, 'fill="#ffffff"') : artwork
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="${viewBox}">
${background ? `<rect width="120" height="120" fill="${background}"/>` : ''}
<g transform="translate(${pad} ${pad}) scale(${scale})">${paths}</g>
</svg>\n`
  const input = join(scratch, `${name}.svg`)
  const output = join(scratch, name)
  await writeFile(input, svg)
  tauriIcon(input, output, size)
  await copyFile(join(output, `${size}x${size}.png`), join(root, 'mobile/assets', name))
}

try {
  const desktop = join(scratch, 'desktop')
  tauriIcon(sourcePath, desktop)
  // Keep the desktop bundle's existing inventory; Tauri also emits unused native-mobile folders.
  for (const entry of await readdir(join(root, 'src-tauri/icons'), { withFileTypes: true })) {
    if (entry.isFile() && /\.(png|ico|icns)$/.test(entry.name)) {
      await copyFile(join(desktop, entry.name), join(root, 'src-tauri/icons', entry.name))
    }
  }
  for (const target of ['public/icon.svg', 'docs/public/icon.svg']) await copyFile(sourcePath, join(root, target))
  await mkdir(join(root, 'mobile/assets'), { recursive: true })
  await mobileIcon('icon.png', 1024, 0.78, '#16171a')
  await mobileIcon('splash-icon.png', 1024)
  await mobileIcon('favicon.png', 48)
  await mobileIcon('android-icon-foreground.png', 1024, 0.72)
  await mobileIcon('android-icon-monochrome.png', 432, 0.72, undefined, true)
  const background = join(scratch, 'background.svg')
  await writeFile(background, '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="120" viewBox="0 0 120 120"><rect width="120" height="120" fill="#16171a"/></svg>\n')
  tauriIcon(background, join(scratch, 'background'), 512)
  await copyFile(join(scratch, 'background/512x512.png'), join(root, 'mobile/assets/android-icon-background.png'))
  console.log('Regenerated desktop, web, docs and mobile icons from assets/icon.svg.')
} finally {
  // The recursive removal is confined to the uniquely-created temporary directory.
  if (dirname(resolve(scratch)) !== resolve(tmpdir()) || !basename(scratch).startsWith('mango-icons-')) {
    throw new Error('Refusing to remove an unexpected icon generation directory')
  }
  await rm(scratch, { recursive: true, force: true })
}

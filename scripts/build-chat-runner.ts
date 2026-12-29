/**
 * Builds the chat runner (`app/chatRunner/main.ts`, the program that runs a remote project's chat inside its
 * environment) into one self-contained ES module, as `build-coordinator.ts` does the coordinator:
 * `src-tauri/resources/chat-runner.mjs`, which the desktop and the phone embed and put into the environment.
 *
 *   node scripts/build-chat-runner.ts      (pnpm runner:build)
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { buildCoordinator } from './build-coordinator.ts'

export const OUT = fileURLToPath(new URL('../src-tauri/resources/chat-runner.mjs', import.meta.url))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const js = await buildCoordinator(fileURLToPath(new URL('../app/chatRunner/main.ts', import.meta.url)), 'Built from app/ by `pnpm runner:build`. Do not edit.')
  if (!existsSync(OUT) || readFileSync(OUT, 'utf8') !== js) writeFileSync(OUT, js)
  console.log(`src-tauri/resources/chat-runner.mjs: ${(js.length / 1024).toFixed(0)} KB`)
}

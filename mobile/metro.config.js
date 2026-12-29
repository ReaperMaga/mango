// Mango's mobile app shares the desktop's agent adapters and chat types (`../app/agents`,
// `../app/types`), imported as `~/…` exactly as the desktop does (see tsconfig `paths`).
const path = require('path')
const { getDefaultConfig } = require('expo/metro-config')

// Embed the same coordinator as the desktop as source for SSH upload. Never run Node code in Hermes.
const fs = require('node:fs')
const coordinator = fs.readFileSync(path.resolve(__dirname, '../src-tauri/resources/coordinator.mjs'), 'utf8')
fs.mkdirSync(path.join(__dirname, '.expo'), { recursive: true })
fs.writeFileSync(path.join(__dirname, '.expo/coordinator.js'), 'module.exports = ' + JSON.stringify(coordinator))

// The chat runner and its scripts, the same files the desktop embeds (`src-tauri/src/chat_runs.rs`).
const chatRun = { runner: fs.readFileSync(path.resolve(__dirname, '../src-tauri/resources/chat-runner.mjs'), 'utf8') }
for (const name of ['node', 'prepare', 'upload', 'install', 'launch', 'claim']) {
  chatRun[name] = fs.readFileSync(path.resolve(__dirname, `../src-tauri/resources/chat-run/${name}.sh`), 'utf8')
}
chatRun.hash = require('node:crypto').createHash('sha256').update(chatRun.runner).digest('hex').slice(0, 12)
fs.writeFileSync(path.join(__dirname, '.expo/chat-run.js'), 'module.exports = ' + JSON.stringify(chatRun))

fs.writeFileSync(path.join(__dirname, '.expo/components.js'), 'module.exports = ' + JSON.stringify(require('./scripts/components.cjs')))

const config = getDefaultConfig(__dirname)
const shared = path.resolve(__dirname, '../app')

// The preview shows the desktop's example runs (`src/remote/mockSlices.ts`).
config.watchFolders = [shared, path.resolve(__dirname, '../tests/fixtures')]
const resolve = config.resolver.resolveRequest
config.resolver.resolveRequest = (context, name, platform) => {
  const next = resolve ?? context.resolveRequest
  if (name.startsWith('~/')) return next(context, path.join(shared, name.slice(2)), platform)
  return next(context, name, platform)
}

module.exports = config

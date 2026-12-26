// Pick a closed set of standalone desktop recipes at bundle time. They require a provisioned Mango instance.
// Do not bundle the host prelude, authentication keys or recipes that need host configuration.
const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const source = readFileSync(resolve(__dirname, '../../crates/mango-envs/src/recipes.rs'), 'utf8').replaceAll('\r\n', '\n')
function recipe(name) {
  const block = source.split('const ' + name + ': &str = r##"')[1]?.split('"##;')
  if (!block || block.length < 2) throw new Error('Missing desktop component recipe ' + name)
  return block[0]
}
const header = recipe('HEADER').split('# Tell the agent,')[0]
  .replace("trap 'rm -f /run/mango-tailscale-authkey' EXIT\n", '')
const base = 'set -Eeuo pipefail\n' + recipe('BASICS') + header +
  'id -u agent >/dev/null 2>&1 || fail "Set up the base system from Mango desktop first."\n'
module.exports = Object.fromEntries(['node', 'java', 'gh', 'glab'].map(id =>
  [id, base + recipe(id.toUpperCase()) + recipe('FOOTER')]))

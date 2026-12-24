import type { CoordinatorCheck } from '~/types/ipc'

/**
 * What a run needs in its environment (the desktop's `coordinator_check`): Node, the agents' CLIs, gh's sign-in. In a login
 * shell as the agent user, so PATH is what agent runs see. The script is `CHECK` of `coordinator.rs`, byte for byte.
 */
export const COORDINATOR_CHECK = `echo "node=$(node --version 2>/dev/null | head -n 1)"
for c in claude codex opencode; do command -v "$c" >/dev/null 2>&1 && echo "cli=$c"; done
if command -v gh >/dev/null 2>&1; then
  if gh auth status >/dev/null 2>&1; then echo "gh=ready"; else echo "gh=signed-out"; fi
else
  echo "gh=missing"
fi
`

/** `parse_check`: what a login shell prints around it is passed over. */
export function parseCheck(text: string): CoordinatorCheck {
  const check: CoordinatorCheck = { node: null, nodeOk: false, clis: { claude: false, codex: false, opencode: false }, gh: 'missing' }
  for (const line of text.split('\n').map(l => l.trim())) {
    if (line.startsWith('node=')) {
      const version = line.slice(5)
      check.node = version && version.length <= 40 ? version : null
    } else if (line === 'cli=claude' || line === 'cli=codex' || line === 'cli=opencode') check.clis[line.slice(4) as 'claude'] = true
    else if (line.startsWith('gh=')) check.gh = line === 'gh=ready' ? 'ready' : line === 'gh=signed-out' ? 'signed-out' : 'missing'
  }
  const major = /^v*(\d+)(?:\.|$)/.exec(check.node ?? '')?.[1]
  check.nodeOk = !!major && Number(major) >= 20
  return check
}

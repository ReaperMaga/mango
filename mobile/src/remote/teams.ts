import { addMessage, normalizeOrchestration, requestRecheck } from '~/utils/orchestration'
import { unwrapRun, asRunningElsewhere } from '~/utils/sharedRuns'
import type { Orchestration } from '~/types/orchestration'
import type { EnvRemote } from './types'
import { parseEnvPath } from '~/utils/envPath'
import { applyInboxAction, validInboxFiles } from '~/utils/runInbox'

export interface TeamRun { run: Orchestration; driver: string | null; rev: number }
export type TeamAction = { kind: 'start'; run: Orchestration } | {
  kind: 'pause' | 'resume' | 'stop' | 'steer'
  team: TeamRun
  recheck?: true
  text?: string
  payload?: import('~/utils/runInbox').InboxPayload
}

export function teamId(id: string) {
  if (!/^[a-zA-Z0-9-]{1,48}$/.test(id)) throw new Error('Invalid run id')
  return id
}

/** Recheck consent applies to the held revision shown on this phone only. */
export function pausedRecheck(team: TeamRun, action: TeamAction) {
  const { run } = team
  if (action.kind !== 'resume' || !action.recheck || team.driver !== action.team.driver ||
    team.rev !== action.team.rev || run.id !== action.team.run.id || run.settings.where !== 'environment') return null
  const copy: Orchestration = JSON.parse(JSON.stringify(run))
  if (!requestRecheck(copy)) return null
  if (copy.format) copy.revision = (copy.revision ?? 0) + 1
  return copy
}

/** Saving a decision or a follow-up cannot launch an agent. The caller must write against team.rev. */
export function pausedAnswer(team: TeamRun, action: TeamAction, message: string) {
  const { run } = team
  if (action.kind !== 'steer' || !action.payload || run.archived || run.settings.where !== 'environment' ||
    run.status !== 'paused' || run.id !== action.team.run.id || action.team.run.status !== 'paused' || team.rev !== action.team.rev) return null
  const copy: Orchestration = JSON.parse(JSON.stringify(run))
  if (action.payload.kind === 'message') {
    const attachments = validInboxFiles(action.payload.attachments, true)
    if (!attachments || run.outcome?.kind !== 'incomplete' || action.payload.recipient || action.payload.task ||
      !addMessage(copy, action.text ?? '', { id: message, attachments })) return null
  } else if (action.payload.kind !== 'answer' || !applyInboxAction(copy, action.payload, message)) return null
  delete copy.waiting
  if (copy.format) copy.revision = (copy.revision ?? 0) + 1
  return copy
}

export function readTeam(path: string | EnvRemote, json: string, revisions: Map<string, number | null>): TeamRun | null {
  const at = typeof path === 'string' ? parseEnvPath(path) : path
  const copy = at && unwrapRun(json, at)
  if (!copy || (typeof path === 'string' && copy.raw.projectPath !== path)) return null
  const run = normalizeOrchestration(copy.raw)
  const rev = run && revisions.get(run.id)
  if (!run || !rev || !/^[A-Za-z0-9-]{1,48}$/.test(run.id)) return null
  return { run: copy.raw.status === 'running' ? asRunningElsewhere(run, copy.raw) : run, rev, driver: copy.driver }
}

export const ACTIVE_TEAMS = `
for id; do
  p="$HOME/.cache/mango/runs/coord-$id/pid"
  a="$HOME/.local/share/mango/coordinator/$id.alive"
  if { [ -f "$p" ] && kill -0 "$(cat "$p")" 2>/dev/null; } || [ -n "$(find "$a" -mmin -2 -print 2>/dev/null)" ]; then
    echo "$id"
  fi
done
`

// A live driver or a changed revision cancels the request. CLI teams need no provider handoff.
export const LAUNCH = `
set -eu
umask 077
id=$1; rev=$2; script=$3; folder=$4
base="$HOME/.local/share/mango"
d="$base/coordinator"
p="$HOME/.cache/mango/runs/coord-$id"
mkdir -p "$d"
tmp=$(mktemp "$d/.upload.XXXXXXXX")
trap 'rm -f -- "$tmp"' EXIT
cat > "$tmp"
exec 9>"$d/$id.start.lock"
flock -n 9 || { echo 'Coordinator start already in progress.' >&2; exit 1; }
[ -z "$(find "$d/$id.alive" -mmin -2 -print 2>/dev/null)" ] || { echo 'Coordinator still active.' >&2; exit 1; }
[ "$(head -n1 "$base/runs/$id.at")" = "$rev" ] || { echo 'Run changed. Refresh first.' >&2; exit 1; }
[ ! -f "$base/runs/$id.gone" ] || exit 1
if [ -f "$p/pid" ] && kill -0 "$(cat "$p/pid")" 2>/dev/null; then echo 'Coordinator is still running.' >&2; exit 1; fi
node -e 'if (+process.versions.node.split(".")[0] < 20) process.exit(1)' || { echo 'Install Node 20 or newer.' >&2; exit 1; }
mv -f "$tmp" "$d/mobile-$id.mjs"
trap - EXIT
[ "$(head -n1 "$base/runs/$id.at")" = "$rev" ] && [ ! -e "$base/runs/$id.gone" ] || { echo 'Run changed. Refresh first.' >&2; exit 1; }
if [ -d "$p" ]; then mv "$p" "$p.previous-$$"; fi
setsid sh -c "$script" mango-run start "coord-$id" node "$d/mobile-$id.mjs" --run "$id" --dir "$folder" --host env://@ </dev/null >/dev/null 2>&1 9>&- &
i=0
while [ ! -e "$p/pid" ] && [ "$i" -lt 100 ]; do sleep 0.1; i=$((i + 1)); done
[ -e "$p/pid" ] || { echo 'Coordinator failed to start.' >&2; exit 1; }
printf '%s\\n' '{"v":1,"providers":{}}' > "$p/in"
touch "$p/closed"
`

export const CONTROL_TEAM = `
set -eu
umask 077
d="$HOME/.local/share/mango/coordinator"
[ -n "$(find "$d/$1.alive" -mmin -2 -print 2>/dev/null)" ] || { echo 'Coordinator is not active.' >&2; exit 1; }
if [ "$2" = steer ]; then
  d="$d/$1.inbox"
  mkdir -p "$d"
  tmp=$(mktemp "$d/.message.XXXXXXXX")
  cat > "$tmp"
  mv "$tmp" "$d/$3.json"
else
  tmp=$(mktemp "$d/.control.XXXXXXXX")
  printf '%s\\n' "$2" > "$tmp"
  mv "$tmp" "$d/$1.control"
fi
`

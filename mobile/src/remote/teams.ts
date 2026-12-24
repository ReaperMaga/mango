import { GOAL_MAX, MESSAGE_MAX, addMessage, normalizeOrchestration, requestRecheck } from '~/utils/orchestration'
import { ENVIRONMENT, unwrapRun, asRunningElsewhere } from '~/utils/sharedRuns'
import { isProvider } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import type { EnvRemote } from './types'
import { parseEnvPath } from '~/utils/envPath'
import { observeAnswer } from '~/utils/runObservations'
import { applyInboxAction, validInboxFiles, type InboxPayload } from '~/utils/runInbox'

export interface TeamRun { run: Orchestration; driver: string | null; rev: number }

/**
 * What the phone does to a run. `team` is the copy the person looked at.
 * - `steer`: the person's message (`payload` of kind `message`, or none), their new goal (`goal`), or an answer, a review, a
 *   confirmed criterion or an edited plan (every other payload; `text` is not read then). A run its environment drives gets it
 *   through its inbox; one nobody drives is saved with it, and waits for Resume. `now`: also into the lead's turn going on.
 * - `change`: settings, the name, archiving, on a run nobody drives. `change` edits the copy it is given and returns
 *   whether it did.
 */
export type TeamAction =
  | { kind: 'start'; run: Orchestration }
  | { kind: 'pause' | 'stop'; team: TeamRun }
  | { kind: 'resume'; team: TeamRun; recheck?: true }
  | SteerAction
  | ChangeAction
export interface SteerAction { kind: 'steer'; team: TeamRun; text?: string; goal?: true; now?: true; payload?: InboxPayload }
export interface ChangeAction { kind: 'change'; team: TeamRun; change: (copy: Orchestration) => boolean }

/** Why an action was refused, in the person's words (English: the screens translate them). Nothing was written then. */
export const REFUSED = {
  workspace: 'This run belongs to another workspace.',
  elsewhere: 'This run is controlled elsewhere.',
  changed: 'The run changed. Refresh it and try again.',
  driven: 'The team is working. Pause the run first.',
  empty: 'Write something first.',
  goalLong: `The goal is too long. Shorten it to ${GOAL_MAX} characters.`,
  messageLong: `The message is too long. Shorten it to ${MESSAGE_MAX} characters.`,
  goalRecipient: 'A new goal goes to the whole run, not to one person.',
  sameGoal: 'That is the goal already.',
  message: 'This run cannot take that message.',
  answer: 'This question has changed. Refresh the run.',
  large: 'That message is too large. Send fewer or smaller files.',
  change: 'That cannot be changed now.',
  provider: 'This team uses an API provider. Its key stays on your computers, so steer the run there.',
} as const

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

const copyOf = (o: Orchestration): Orchestration => JSON.parse(JSON.stringify(o))

/** The environment's coordinator drives the run now. */
export const drivenThere = (team: TeamRun) => team.run.status === 'running' && team.driver === ENVIRONMENT

/** Somebody in its team works through an API provider. The phone has no keys, so it could never let such a run go on. */
export const usesProvider = (run: Pick<Orchestration, 'personas'>) => run.personas.some(p => isProvider(p.agent))

/** This phone may write to the run: its environment drives it, or nobody does. Any other run is only looked at, on every screen. */
export const writable = ({ run, driver }: Pick<TeamRun, 'run' | 'driver'>) =>
  !run.archived && run.settings.where === 'environment' && (driver === ENVIRONMENT || driver === null) && !usesProvider(run)

/** What a steer says, checked as `sendMessage` and `_submit` in the desktop's store do. Too long is refused, never cut. */
function said(action: SteerAction) {
  const { payload } = action
  if (payload && payload.kind !== 'message') {
    if (payload.kind === 'answer' && payload.answer.length > MESSAGE_MAX) throw new Error(REFUSED.messageLong)
    return { text: payload.kind as string, goal: false, steer: false, payload }
  }
  const text = action.text?.trim() ?? ''
  if (!text) throw new Error(REFUSED.empty)
  const goal = !!action.goal
  if (text.length > (goal ? GOAL_MAX : MESSAGE_MAX)) throw new Error(goal ? REFUSED.goalLong : REFUSED.messageLong)
  const { recipient, task, attachments } = payload ?? {}
  if (goal && recipient) throw new Error(REFUSED.goalRecipient)
  return {
    text, goal, steer: !!action.now && !recipient && !attachments?.length,
    payload: { kind: 'message' as const, recipient, task, attachments },
  }
}

/** Applies a steer to `copy` with the desktop's reducers, or says why not. */
export function applySteer(copy: Orchestration, action: SteerAction, id: string, now: number) {
  const { text, goal, payload } = said(action)
  if (payload.kind !== 'message') {
    if (!applyInboxAction(copy, payload, id)) throw new Error(REFUSED.answer)
    if (payload.kind === 'answer') observeAnswer(copy, payload.id)
    return
  }
  const { recipient, task } = payload
  const attachments = payload.attachments && validInboxFiles(payload.attachments, true)
  if (attachments === null) throw new Error(REFUSED.message)
  if (!addMessage(copy, text, { id, goal, recipient, task, ...(attachments ? { attachments } : {}) }, now)) {
    throw new Error(goal ? REFUSED.sameGoal : REFUSED.message)
  }
}

/** The inbox file for the coordinator driving `latest`: what `message_json` in the desktop's `coordinator.rs` writes. */
export function inboxFile(latest: TeamRun, action: SteerAction, id: string) {
  if (!drivenThere(latest) || latest.run.settings.where !== 'environment') throw new Error(REFUSED.elsewhere)
  if (usesProvider(latest.run)) throw new Error(REFUSED.provider)
  // The coordinator drops what its reducers refuse without a word, so they are asked here first.
  applySteer(copyOf(latest.run), action, id, Date.now())
  const { text, goal, steer, payload } = said(action)
  if (JSON.stringify(payload).length > 2_000_000) throw new Error(REFUSED.large)
  return { v: 1, id, text, goal, steer, payload }
}

/** A copy to write over `latest`, which nobody drives and is still the one the person looked at. */
function held(latest: TeamRun, seen: TeamRun) {
  const { run } = latest
  if (run.id !== seen.run.id || run.projectPath !== seen.run.projectPath) throw new Error(REFUSED.workspace)
  if (run.settings.where !== 'environment') throw new Error(REFUSED.elsewhere)
  if (usesProvider(run)) throw new Error(REFUSED.provider)
  if (run.status === 'running') throw new Error(latest.driver === ENVIRONMENT ? REFUSED.driven : REFUSED.elsewhere)
  if (latest.rev !== seen.rev) throw new Error(REFUSED.changed)
  return copyOf(run)
}

function saved(copy: Orchestration, now: number) {
  copy.updatedAt = Math.max(copy.updatedAt, now)
  if (copy.format) copy.revision = (copy.revision ?? 0) + 1
  return copy
}

/**
 * The record of a paused, failed or finished run with the person's message, goal, answer or review in it. Saving it never
 * launches an agent: the run waits for Resume (a finished one becomes paused, as the reducer has it).
 */
export function heldSteer(latest: TeamRun, action: SteerAction, id: string, now = Date.now()): Orchestration {
  const copy = held(latest, action.team)
  if (copy.archived || copy.status === 'draft') throw new Error(REFUSED.message)
  applySteer(copy, action, id, now)
  delete copy.waiting
  return saved(copy, now)
}

/** The record with `action.change` made. What says whose run it is and whether it runs is not the person's to change. */
export function heldChange(latest: TeamRun, action: ChangeAction, now = Date.now()): Orchestration {
  const copy = held(latest, action.team)
  const { id, projectPath, status } = copy
  if (!action.change(copy) || copy.id !== id || copy.projectPath !== projectPath || copy.status !== status ||
    copy.settings.where !== 'environment' || !normalizeOrchestration(copyOf(copy))) throw new Error(REFUSED.change)
  return saved(copy, now)
}

/** `change` for a run that rests: it goes to the project's earlier runs (`false`: back). Every other change is `~/utils/runDraft`'s. */
export const putAway = (away = true) => (o: Orchestration): boolean => {
  if (o.status === 'running') return false
  if (away) o.archived = true
  else delete o.archived
  return true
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

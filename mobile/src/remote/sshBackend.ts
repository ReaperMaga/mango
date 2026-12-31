import { coordinatorGone, wrapRun } from '~/utils/sharedRuns'
import { chatRunCode, componentScripts, coordinatorCode } from './coordinatorCode'
import { HOLDER, lastLine, validDevice, type ChatRunCode, type ChatRuns, type FollowedRun } from './chatRuns'
import { componentCommand } from './components'
import { ACTIVE_TEAMS, LAUNCH, CONTROL_TEAM, REFUSED, drivenThere, heldChange, heldSteer, inboxFile, pausedRecheck, readTeam, teamId, usesProvider, type TeamRun } from './teams'
import {
  SLICE_REFUSED, agentsOf, mayBeHeld, notStarted, readSlices, restingRun, sliceMessage, startingRun, withoutCoordinator, wrapSlices, type SliceTeam,
} from './slices'
import { COORDINATOR_CHECK, parseCheck } from './coordinatorCheck'
import type { AgentId } from '~/types/chat'
import type { Orchestration } from '~/types/orchestration'
import type { SliceRun } from '~/types/slices'
import type { SpawnFn, SpawnHandlers } from '~/agents/types'
import { SCREEN_LAUNCHER } from '~/agents/screen'
import { loginArgs, sessionArgs, tunnelArgs } from './sessions'
import { fileArgs, rulesArgs } from './workspace'
import { envPath } from '~/utils/envPath'
import { providerOf } from '~/utils/forge'
import type { RunResult, SshApi } from '@/ssh/types'
import { startRemoteRun, type RemoteRun } from './agentRun'
import { fromBase64, splitNul, utf8Decode } from './bytes'
import {
  BATCH, DIFF_CAP, GIT_ENV, GIT_OPTS, NO_REMOTE, UNTRACKED_DIFF,
  addNumstats, batchArgs, cleanRel, count, errorOf, explainSyncFailure, explainWorktreeAdd, finishDiff, gitRead,
  lineOf, ok, parseBatch, parseBranchRefs, parseNumstat, parseStatus, parseWorktrees, safeRef, text, tidyOutput, toChanges,
  worktreeAddArgs, worktreeFolder,
  type BatchCmd, type GitFile, type Numstat, type Output, type RawWorktree,
} from './git'
import {
  AGENT_HOME, asAgent, asAgentPlain, inInstance, isOwner, line, remotePrefix, target, utcText,
  validEnvKey, validInstance, validInstanceDir,
} from './shell'
import { AUTH_SCRIPT, parseAuthOutput } from './auth'
import { IMAGE_READ, MAX_IMAGE_BYTES, checkedPicturePath, parsePicture } from './images'
import {
  GH_ENV, GITHUB_HOST, JOB_RUNNING, LOG_CAP,
  createdTarget, detailFailure, ghDetailArgv, ghJobArgv, ghJobLogArgv, ghMergeArgv, ghPrCreateArgv,
  ghOpenArgv, jobFailure, jobFromJson, jobLogFailure, mergeFailure, parseGhDetail, parseJobUrl, parseOpenItems, parseReference, prCreateFailure,
  ghError, splitLog, targetOf, targetOfRef, unknownFlag,
  type GhDetail, type GhTarget,
} from './github'
import {
  MAX_RELEASES, NO_GITHUB, RECENT_RUNS, actionFailure, parseReleases, parseRunRead, parseRuns, readFailure, releasesArgv, runActionArgv, runReadArgv, runsArgv,
  type GhRepo,
} from './releases'
import { GITLAB_COM, GLAB_ENV, GLAB_HOSTS, NO_FORGE, fullPath, glabError, isGitlabHostIn, parseGlabHosts, pickForge, type Forge } from './gitlab'
import {
  createdMr, glDetailArgv, glDetailFromJson, glGraphqlAnswer, glJobArgvs, glJobFailure, glJobFromJson, glMergeArgv, glMergeFailure,
  glMrDetailsArgv, glMrPostArgv, glOpenArgvs, glTargetOfRef, isGlJobUrl, mrDetailsFailure, mrPostFailure, parseGlJobUrl, parseGlOpenItems,
  parseMrDetails, postedIid, route, schemaLacksField, splitTrace, targetUrl, unknownServer, type GlTarget,

} from './gitlabItems'
import * as glr from './gitlabReleases'
import { atRoot, readArgv, writeArgv, WRITE_ENV } from './gitBatch/argv'
import { checkBatch, DEFAULT_CAP } from './gitBatch/check'
import { parseOperation, parseState, STATE_CAP, stateWords } from './gitBatch/operation'
import type { GitResult } from './gitBatch/types'
import type {
  Env, EnvRemote, GitState, GitWorktree, GitWorktreeList, Instance, InstanceState, RemoteBackend, RemoteChatEntry, RemoteProject, RemotePut,
} from './types'

/**
 * `RemoteBackend` over SSH, a port of what the desktop runs in an environment: the chat scripts
 * of `chats_remote.rs`, the git reads and writes of `git.rs` (through its `EnvAt`), instance
 * listing from `envs/incus.rs`, and agent runs from `agent_proc.rs::remote`.
 *
 * Round trips are the cost to watch (a phone is often on a distant network): reads that would
 * run one after another go in one SSH call (`runAll`), and reads skip the login shell
 * (`runPlain`) unless a tool turns out to be found only through it. Every value from the UI
 * passes a validator and reaches the remote shell only quoted (`shell.ts`).
 */

/** Captured commands finish quickly; this only catches a stuck one. */
const LOCAL_TIMEOUT = 120_000
/** Push and commit (hooks may run a test suite). */
const SLOW_TIMEOUT = 600_000
/** A gh call (the desktop's `github.rs` allows the same). */
const GH_TIMEOUT = 45_000
/** `gh` with its environment, as one command of the batch (`runAll` passes no variables). */
const ghBatch = (argv: readonly string[]) => ['env', ...GH_ENV.map(([k, v]) => `${k}=${v}`), ...argv]
/** `glab` with its environment, as one command of the batch. */
const glabBatch = (argv: readonly string[]) => ['env', ...GLAB_ENV.map(([k, v]) => `${k}=${v}`), ...argv]
const MAX_IDS = 500

export interface SshBackendDeps {
  ssh: SshApi
  /** A fresh unique id (run tags). */
  newId: () => string
  /** Unix ms; tests pin it. */
  now?: () => number
  /** The chat runner and its scripts; the embedded ones when left out (there are none outside the app). */
  chatRun?: ChatRunCode | null
}

/** A run's file as last read, of either kind. */
type SavedRun = { kind: 'team'; team: TeamRun } | { kind: 'slices'; team: SliceTeam }

/** Where a command runs: a folder inside an instance of an env (the desktop's `EnvAt`). */
interface Place {
  env: Env
  instance: string
  dir: string
}

/* ---------- errors a person can act on ---------- */

/** `true` for 100.64.0.0/10, the range Tailscale hands out. */
export function isTailnet(ip: string): boolean {
  const [a, b] = ip.split('.').map(p => (/^\d{1,3}$/.test(p) ? Number(p) : Number.NaN))
  return a === 100 && b !== undefined && b >= 64 && b <= 127
}

const SIGN_IN_REFUSED = ['permission denied (', 'too many authentication failures', 'authentication failed', 'auth fail', 'all authentication methods']
const HOST_KEY_CHANGED = ['host key verification failed', 'remote host identification has changed', 'host key mismatch', 'host key does not match', 'unexpected host key']
const UNREACHABLE = [
  'connection refused', 'connection timed out', 'operation timed out', 'timed out', 'no route to host',
  'network is unreachable', 'could not resolve hostname', 'connection reset', 'connection closed by',
  'host is down', 'name or service not known', 'nodename nor servname', 'not connected to the internet',
]
const has = (lower: string, list: readonly string[]) => list.some(p => lower.includes(p))

/**
 * A message a person can act on, from a failed SSH or `incus` run (the desktop's `ssh::explain`).
 * `code` 255 stands for SSH itself failing, as OpenSSH reports it; a rejection from the SSH
 * module is explained as one (`transportError`).
 */
export function explain(env: Env, code: number | null, stderr: string, stdout: string, now = Date.now()): string {
  const text = stderr.trim() ? stderr : stdout
  const lines = text.split('\n').map(l => l.trim()).filter(Boolean)
  const tail = lines.slice(-4).join('\n')
  const withTail = (m: string) => (tail ? `${m}\n${tail}` : m)
  if (env.fromServer) {
    const m = explainFromServer(env, code, text.toLowerCase())
    if (m) return withTail(m)
  } else if (env.joined) {
    const m = explainDirect(env, code, text.toLowerCase(), tail, now)
    if (m) return m
  }
  const lower = tail.toLowerCase()
  if (code === 255 || lower.includes('permission denied (') || lower.includes('could not resolve hostname')) {
    if (has(lower, SIGN_IN_REFUSED) || lower.includes('permission denied')) {
      return withTail(`${env.name} refused the SSH sign-in. Check that this phone's public key is in ~/.ssh/authorized_keys of ${env.endpoint.user} on the server.`)
    }
    if (has(lower, HOST_KEY_CHANGED)) {
      return withTail(`${env.name}'s identity changed since this phone trusted it, so Mango did not connect: the server may have been reinstalled, or someone is in between. If you know why, remove the server and add it again.`)
    }
    if (has(lower, UNREACHABLE)) {
      return withTail(`Could not reach ${env.name} at ${env.endpoint.host} port ${env.endpoint.port}. Check this phone's connection, and that the server is up.`)
    }
    return withTail(`Could not connect to ${env.name} over SSH.`)
  }
  if (lower.includes('incus: command not found') || lower.includes('incus: not found')) {
    return `${env.name} has no \`incus\` command. Install the Incus client on the server, or pick another server.`
  }
  if (!tail) return `The command on ${env.name} failed (exit ${code ?? '?'}).`
  return tail
}

/** `explain` for one taken from Mango Cloud: who lets this phone in, and who knows its host key, is that server. */
function explainFromServer(env: Env, code: number | null, lower: string): string | null {
  if (lower.includes('sudo: a password is required') || lower.includes('sudo: a terminal is required')) {
    return `The agent user in ${env.name} may not use sudo without a password, which Mango needs for this. Set the machine up again in Mango Cloud's dashboard.`
  }
  if (code !== 255) return null
  if (has(lower, HOST_KEY_CHANGED)) {
    return `${env.name} has another identity than Mango Cloud told this phone, so Mango did not connect: it may have been reinstalled, or someone is in between. If you know why, remove it here and add it again in Settings > Mango Cloud.`
  }
  if (has(lower, SIGN_IN_REFUSED)) return `${env.name} does not let this phone in any more. See Settings > Mango Cloud.`
  return null
}

/** `explain` for a joined environment, where the usual advice does not apply. `lower` is all of the output. */
function explainDirect(env: Env, code: number | null, lower: string, tail: string, now: number): string | null {
  const d = env.joined
  if (!d) return null
  const ended = d.expiresAt !== null && d.expiresAt <= now ? d.expiresAt : null
  const ask = `Ask whoever shared it (${d.sharedFrom}) for a new link.`
  if (lower.includes('sudo: a password is required') || lower.includes('sudo: a terminal is required')) {
    return `The agent user in ${env.name} may not use sudo without a password, which Mango needs for this. Ask the owner to install (or update) the Base system component.`
  }
  // 255 is SSH itself failing; anything else came from inside.
  if (code !== 255) return null
  if (has(lower, HOST_KEY_CHANGED)) {
    return `The environment's identity changed since the link was made, so Mango did not connect to ${env.name}: it may have been rebuilt, or someone is in between. ${ask}`
  }
  if (has(lower, SIGN_IN_REFUSED)) {
    return ended !== null
      ? `Your access to ${env.name} ended on ${utcText(ended)}. ${ask}`
      : `${env.name} no longer accepts this link: access was probably revoked. ${ask}`
  }
  let m: string
  if (has(lower, UNREACHABLE)) {
    const host = env.endpoint.host
    m = `Could not reach ${env.name} at ${host} port ${env.endpoint.port}.`
    if (ended !== null) m += ` Access ended on ${utcText(ended)}.`
    else if (isTailnet(host) || host.endsWith('.ts.net')) m += " It is shared over Tailscale: check that this phone is on the owner's tailnet and Tailscale is running."
    else m += ' The environment may be stopped, or a firewall blocks that port: ask whoever shared it to check.'
  } else m = `Could not connect to ${env.name} over SSH.`
  return tail ? `${m}\n${tail}` : m
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A rejection from the SSH module (no connection, refused sign-in, timeout…), explained. */
export function transportError(env: Env, e: unknown, now = Date.now()): Error {
  return new Error(explain(env, 255, messageOf(e), '', now))
}

/** Messages of the SSH module (`SshErrors.swift`) and OpenSSH that mean the network let us down. */
const CONNECTION_LOST = [
  ...UNREACHABLE, 'could not reach', 'unreachable', 'connection was closed', 'was reset', 'network connection was lost',
  'offline', 'broken pipe', 'software caused connection abort',
]

/**
 * Whether a rejection from the SSH module means the connection failed (no network, a timeout,
 * a reset) rather than the server saying no (sign-in refused, a changed host key): the first
 * is worth waiting out, the second needs the person.
 */
export function isConnectionLoss(e: unknown): boolean {
  const lower = messageOf(e).toLowerCase()
  if (has(lower, SIGN_IN_REFUSED) || has(lower, HOST_KEY_CHANGED) || lower.includes('identity changed')) return false
  return has(lower, CONNECTION_LOST)
}

/* ---------- agent runs ---------- */

/** The environment variable that marks every process of one run. */
export const RUN_TAG = 'MANGO_RUN'

/**
 * `sh -c` script, `$1` = run id (the desktop's `STOP_SCRIPT`). Finds the tagged processes
 * through `/proc/*\/environ`, adds their descendants, TERMs them, and KILLs any still there
 * after ~3 s. Closing the SSH channel alone does not reliably stop a CLI in the instance.
 */
export const STOP_SCRIPT = `tag="MANGO_RUN=$1"
tree() {
  roots=""
  for d in /proc/[0-9]*; do
    grep -qzxF -- "$tag" "$d/environ" 2>/dev/null && roots="$roots \${d#/proc/}"
  done
  [ -n "$roots" ] || return 0
  cat /proc/[0-9]*/status 2>/dev/null | awk -v roots="$roots" '
    /^Pid:/ { pid = $2 }
    /^PPid:/ { parent[pid] = $2 }
    END {
      n = split(roots, r, " "); for (i = 1; i <= n; i++) keep[r[i]] = 1
      do { more = 0; for (p in parent) if (!(p in keep) && (parent[p] in keep)) { keep[p] = 1; more = 1 } } while (more)
      for (p in keep) print p
    }'
}
pids=$(tree)
[ -n "$pids" ] || exit 0
kill -TERM $pids 2>/dev/null
i=0
while [ $i -lt 12 ]; do
  sleep 0.25
  pids=$(tree)
  [ -n "$pids" ] || exit 0
  i=$((i + 1))
done
kill -KILL $pids 2>/dev/null
exit 0`

/** The binary name for a known agent id. Anything else is refused. */
export function binaryFor(agent: string): string {
  if (agent === 'claude' || agent === 'codex' || agent === 'opencode') return agent
  throw new Error(`Unknown agent "${agent}"`)
}

/** The remote argv of `STOP_SCRIPT` for one run. Root (`sudo -n` when joined) sees every process. */
export function stopLine(env: Env, instance: string, runId: string): string[] {
  return inInstance(env, instance, 'batch', ['sh', '-c', STOP_SCRIPT, 'mango-stop', runId])
}

/**
 * An agent run that outlives the connection (the desktop's `RUN_SCRIPT` in `agent_proc.rs`, the
 * same text: a test compares them). `sh -c` script, `$0` = mango-run, `$1` = start | attach |
 * close, `$2` = run id. The client side is `agentRun.ts`.
 */
export const RUN_SCRIPT = `# mango-run: an agent run that outlives the connection. $1 = start | attach | close, $2 = run id.
# start <id> <program> <args...>: start the run detached, then attach from the beginning.
# attach <id> <out offset> <err offset>: stream its stdout and stderr from those byte offsets,
#   feed this stdin to it, and end with the line "mango-run:exit <code>" on stderr. Offsets count
#   only bytes after the line "mango-run:attached" each stream starts with (a login shell may print first).
# close <id>: end its input.
mode=$1 id=$2
shift 2
case $id in ''|*[!A-Za-z0-9-]*) echo "Mango: bad run id." >&2; exit 2 ;; esac
base="$HOME/.cache/mango/runs" dir="$HOME/.cache/mango/runs/$id"
gone() { echo "mango-run:gone" >&2; exit 1; }
case $mode in
start)
  # The run folder is private; the CLI (and every build it starts) keeps the login's umask.
  login_umask=$(umask)
  umask 077
  mkdir -p "$base" || exit 1
  # A chat's run may end with nobody there to read it (\`keep\`, app/chatRunner/main.ts): that one stays a month.
  find "$base" -mindepth 1 -maxdepth 1 -type d -mmin +1440 ! -exec test -e {}/keep \\; -exec rm -rf {} + 2>/dev/null
  find "$base" -mindepth 1 -maxdepth 1 -type d -mmin +43200 -exec rm -rf {} + 2>/dev/null
  mkdir "$dir" || exit 1
  # A full disk can still take new files but refuse a rename (btrfs): tried here, before anything runs.
  mkfifo "$dir/in" && : >"$dir/out" && : >"$dir/err" && echo 1 >"$dir/alive.tmp" && mv "$dir/alive.tmp" "$dir/alive" ||
    { rm -rf "$dir" 2>/dev/null; echo "Mango: the run could not be set up." >&2; exit 1; }
  umask "$login_umask"
  setsid sh -c '
    dir=$1; shift
    # Without its pid file nobody could attach to the run: then it must not run at all.
    echo $$ >"$dir/pid.tmp" && mv "$dir/pid.tmp" "$dir/pid" || exit 1
    exec 2>/dev/null
    exec 3<>"$dir/in"
    "$@" <"$dir/in" >>"$dir/out" 2>>"$dir/err" 3>&- &
    pid=$! stopped=
    while kill -0 $pid 2>/dev/null; do
      sleep 1
      [ -e "$dir/closed" ] && exec 3>&-
      if [ -z "$stopped" ] && [ -n "$(find "$dir/alive" -mmin +30 2>/dev/null)" ]; then
        echo "Mango: nothing was connected to this run for 30 minutes, so it was stopped." >>"$dir/err"
        kill -TERM $pid; stopped=1
      fi
    done
    wait $pid; echo $? >"$dir/code.tmp" && mv "$dir/code.tmp" "$dir/code"
  ' mango-runner "$dir" "$@" </dev/null >/dev/null &
  runner=$!
  i=0
  while [ ! -e "$dir/pid" ] && [ $i -lt 50 ]; do sleep 0.1; i=$((i + 1)); done
  if [ ! -e "$dir/pid" ]; then
    # Reported as failed, so it must not go on unseen: its whole process group ends.
    kill -TERM "-$runner" 2>/dev/null
    rm -rf "$dir" 2>/dev/null
    echo "Mango: the run did not start." >&2
    exit 1
  fi
  set -- 0 0
  ;;
attach) ;;
close) [ -d "$dir" ] || gone; touch "$dir/closed"; exit 0 ;;
*) exit 2 ;;
esac
[ -e "$dir/pid" ] || gone
pid=$(cat "$dir/pid")
touch "$dir/alive"
exec 4<&0
feed=
if [ ! -e "$dir/closed" ]; then cat <&4 >"$dir/in" 2>/dev/null & feed=$!; fi
( while kill -0 $$ 2>/dev/null; do
    touch "$dir/alive"
    [ -n "$feed" ] && [ -e "$dir/closed" ] && kill $feed 2>/dev/null
    sleep 1
  done ) </dev/null >/dev/null 2>&1 &
beat=$!
echo "mango-run:attached"
echo "mango-run:attached" >&2
tail -c +$(($2 + 1)) --pid="$pid" -f "$dir/err" >&2 &
e=$!
tail -c +$(($1 + 1)) --pid="$pid" -f "$dir/out"
wait $e
kill $beat $feed 2>/dev/null
i=0
while [ ! -e "$dir/code" ] && [ $i -lt 25 ]; do sleep 0.2; i=$((i + 1)); done
code=$(cat "$dir/code" 2>/dev/null)
echo "mango-run:exit \${code:-143}" >&2
exit "\${code:-143}"
`

/** The variables of a run, checked and in a stable order, its tag last. */
function runVars(vars: Record<string, string> | undefined, runId: string): [string, string][] {
  const list: [string, string][] = []
  for (const [k, v] of Object.entries(vars ?? {})) {
    if (!validEnvKey(k) || k === RUN_TAG) throw new Error(`"${k}" can't be passed to an agent in an environment.`)
    if (v.includes('\0')) throw new Error(`The value of ${k} contains a NUL character.`)
    list.push([k, v])
  }
  list.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0))
  list.push([RUN_TAG, runId])
  return list
}

/** A run id as `RUN_SCRIPT` takes it (it checks again). */
function validRunId(runId: string): void {
  if (!/^[A-Za-z0-9-]+$/.test(runId)) throw new Error('That run id is not valid.')
}

/**
 * The remote argv starting `program args…` as the agent user inside `instance`, from `cwd`
 * (the agent's home when empty), tagged with the run id: `RUN_SCRIPT start`, which starts it
 * detached and attaches to it from the beginning.
 */
export function spawnLine(
  env: Env, instance: string, cwd: string, vars: Record<string, string> | undefined, runId: string, program: string, args: readonly string[],
): string[] {
  validInstance(instance)
  validRunId(runId)
  const dir = cwd.trim()
  if (dir) validInstanceDir(dir)
  const list = runVars(vars, runId)
  if (args.some(a => a.includes('\0'))) throw new Error('An argument for the agent contains a NUL character.')
  return inInstance(env, instance, 'batch', asAgent(dir || null, list, ['sh', '-c', RUN_SCRIPT, 'mango-run', 'start', runId, program, ...args]))
}

/**
 * Attach to a run again after a dropped connection, its output resumed from these byte counts
 * (`RUN_SCRIPT attach`). From the agent's home, where the run's files are: the project folder
 * may have gone meanwhile.
 */
export function attachLine(env: Env, instance: string, runId: string, outBytes: number, errBytes: number): string[] {
  validInstance(instance)
  validRunId(runId)
  if (!Number.isSafeInteger(outBytes) || outBytes < 0 || !Number.isSafeInteger(errBytes) || errBytes < 0) throw new Error('Bad output offsets.')
  return inInstance(env, instance, 'batch', asAgent(null, [[RUN_TAG, runId]], ['sh', '-c', RUN_SCRIPT, 'mango-run', 'attach', runId, String(outBytes), String(errBytes)]))
}

/** End a run's stdin (`RUN_SCRIPT close`). */
export function closeLine(env: Env, instance: string, runId: string): string[] {
  validInstance(instance)
  validRunId(runId)
  return inInstance(env, instance, 'batch', asAgent(null, [[RUN_TAG, runId]], ['sh', '-c', RUN_SCRIPT, 'mango-run', 'close', runId]))
}

/**
 * A `Mango: …` line explaining why a remote run ended, when it is not already clear from what
 * it printed (the desktop's `remote::hint`). `stderr` is its last stderr lines. A dropped
 * connection is not an end any more (the run is attached again), so it needs no words here.
 */
export function hint(env: Env, instance: string, program: string, code: number | null, stderr: string, sawStdout: boolean): string | null {
  const lower = stderr.toLowerCase()
  const first = (s: string) => s.split('\n')[0] ?? ''
  if (sawStdout) return null
  if (code === 255) return `Mango: ${first(explain(env, code, stderr, ''))}`
  if (lower.includes('incus: command not found') || lower.includes('incus: not found')) {
    return `Mango: ${first(explain(env, code, stderr, ''))}`
  }
  if (lower.includes('instance is not running')) {
    return `Mango: the environment ${instance} is not running. Start it under Environments, then try again.`
  }
  if (lower.includes('instance not found') || lower.includes('error: not found')) {
    return `Mango: there is no environment named ${instance} on ${env.name} any more.`
  }
  if (code === 127 && lower.includes(`${program}: not found`)) {
    return `Mango: ${program} is not installed in the environment ${instance}. Install it from the environment's components, then try again.`
  }
  if (code !== 0 && (lower.includes('no space left on device') || lower.includes('disk quota exceeded'))) {
    return `Mango: the environment ${instance} has no storage left. Free some space there or enlarge its storage pool, then try again. A btrfs pool can be full while df still shows free space.`
  }
  return null
}

/* ---------- chats kept in the environment (`chats_remote.rs`) ---------- */

/**
 * A larger answer than this is refused rather than half read (the desktop's `chats_remote::FETCH_CAP`).
 * Chats are fetched many at a time: several large ones together easily pass the native 64 MiB default.
 */
export const FETCH_CAP = 512 * 1024 * 1024

/** A file name as an attachment keeps it: one path segment, no hidden-file or option tricks. */
export function validAttachmentName(name: string): void {
  // eslint-disable-next-line no-control-regex
  const ok = name.length > 0 && name.length <= 200 && !/[/\\\u0000-\u001f\u007f]/.test(name) && !name.startsWith('.') && !name.startsWith('-')
  if (!ok) throw new Error(`"${name}" can't be used as a file name in the environment.`)
}

export function validChatId(id: string): void {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) throw new Error(`${JSON.stringify(id)} is not a chat id.`)
}

function idsChecked(ids: readonly string[]): void {
  if (ids.length > MAX_IDS) throw new Error(`At most ${MAX_IDS} chats at a time.`)
  ids.forEach(validChatId)
}

export const LIST = `
d="$HOME/.local/share/mango/chats"
[ -d "$d" ] || exit 0
cd "$d" || exit 1
for f in *.at; do [ -f "$f" ] && { printf '%s ' "\${f%.at}"; head -n 1 -- "$f"; }; done
for f in *.gone; do [ -f "$f" ] && printf '%s -\\n' "\${f%.gone}"; done
exit 0
`

/** The chats `LIST` printed; a tombstone wins over a copy left behind (a delete cut off half way). */
export function parseList(text: string): RemoteChatEntry[] {
  const out: RemoteChatEntry[] = []
  for (const l of text.split('\n')) {
    const at = l.indexOf(' ')
    if (at < 0) continue
    const id = l.slice(0, at)
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(id)) continue
    const v = l.slice(at + 1).trim()
    let rev: number | null
    if (v === '-') rev = null
    else if (/^[+-]?\d+$/.test(v) && Number.isSafeInteger(Number(v))) rev = Number(v)
    else continue
    const e = out.find(x => x.id === id)
    if (e) { if (rev === null) e.rev = null }
    else out.push({ id, rev })
  }
  return out
}

export const FETCH = `
d="$HOME/.local/share/mango/chats"
cd "$d" 2>/dev/null || exit 0
for id; do [ -f "$id.json" ] && { cat -- "$id.json"; printf '\\0'; }; done
exit 0
`

const isJson = (s: string) => { try { JSON.parse(s); return true } catch { return false } }

/** The NUL-separated chats `FETCH` printed (JSON never holds a raw NUL), only valid JSON. */
export function parseFetch(text: string): string[] {
  return text.split('\0').filter(c => c.length > 0 && isJson(c))
}

export const PUT = `
d="$HOME/.local/share/mango/chats"
mkdir -p "$d" && chmod 700 "$d" && cd "$d" || exit 1
if [ -f "$1.gone" ]; then cat >/dev/null; echo gone; exit 0; fi
if [ -f "$1.at" ]; then
  have=$(head -n 1 -- "$1.at")
  case "$have" in ''|*[!0-9]*) ;; *) if [ "$have" -gt "$2" ]; then cat >/dev/null; echo stale; exit 0; fi ;; esac
fi
cat > ".$1.tmp" && mv -f ".$1.tmp" "$1.json" && printf '%s\\n' "$3" > ".$1.at.tmp" && mv -f ".$1.at.tmp" "$1.at" || exit 1
echo ok
`

/**
 * A run's `PUT`, the desktop's `RUN_PUT` byte for byte: under the run's lock, refused (`busy`) while its coordinator is
 * alive, and keeping the copy it replaces in `<id>.history/`.
 */
export const RUN_PUT = `
d="$HOME/.local/share/mango/runs"
c="$HOME/.local/share/mango/coordinator"
mkdir -p "$d" && chmod 700 "$d" && cd "$d" || exit 1
l=".$1.lock"
i=0
until mkdir "$l" 2>/dev/null; do
  if [ $i -ge 50 ]; then
    if [ -n "$(find "$l" -maxdepth 0 -mmin +1 2>/dev/null)" ]; then rmdir "$l" 2>/dev/null; i=0; continue; fi
    cat >/dev/null; echo busy; exit 0
  fi
  sleep 0.1; i=$((i + 1))
done
trap 'rmdir "$l" 2>/dev/null' EXIT
if [ -f "$1.gone" ]; then cat >/dev/null; echo gone; exit 0; fi
for p in "$c/$1.owner" "$HOME/.cache/mango/runs/coord-$1/pid"; do
  if [ -f "$p" ] && kill -0 "$(head -n 1 -- "$p")" 2>/dev/null; then cat >/dev/null; echo busy; exit 0; fi
done
if [ -f "$c/$1.alive" ] && [ $(( $(date +%s) - $(stat -c %Y "$c/$1.alive") )) -lt 90 ]; then cat >/dev/null; echo busy; exit 0; fi
have=
[ -f "$1.at" ] && have=$(head -n 1 -- "$1.at")
case "$have" in ''|*[!0-9]*) have= ;; esac
if [ -n "$have" ] && [ "$have" -gt "$2" ]; then cat >/dev/null; echo stale; exit 0; fi
if [ -n "$have" ] && [ -f "$1.json" ]; then
  h="$1.history"
  mkdir -p "$h" || exit 1
  last=$(ls "$h" | sed -n 's/^\\([0-9][0-9]*\\)\\.json$/\\1/p' | sort -n | tail -n 1)
  if [ -z "$last" ] || [ $((have - last)) -ge 600000 ] || head -c 200 "$1.json" | grep -q '"driver":"environment"'; then
    cp -f "$1.json" "$h/.$have.tmp" && mv -f "$h/.$have.tmp" "$h/$have.json" || exit 1
    ls "$h" | sed -n 's/^\\([0-9][0-9]*\\)\\.json$/\\1/p' | sort -rn | awk 'NR > 40' | while read -r r; do rm -f "$h/$r.json"; done
  fi
fi
cat > ".$1.tmp" && mv -f ".$1.tmp" "$1.json" && printf '%s\\n' "$3" > ".$1.at.tmp" && mv -f ".$1.at.tmp" "$1.at" || exit 1
echo ok
`

/** Attachments: `$1` the attachment id, `$2` its file name; the bytes come base64 on stdin. */
export const ATTACH = `
d="$HOME/.local/share/mango/attachments"
mkdir -p "$d/$1" && chmod 700 "$d" "$d/$1" && cd "$d/$1" || exit 1
base64 -d > ".$2.part" && mv -f -- ".$2.part" "$2" || { rm -f -- ".$2.part"; exit 1; }
printf '%s/%s\\n' "$PWD" "$2"
`

export const REMOVE = `
d="$HOME/.local/share/mango/chats"
mkdir -p "$d" && chmod 700 "$d" && cd "$d" || exit 1
for id; do : > "$id.gone" && rm -f -- "$id.json" "$id.at" || exit 1; done
`

/* ---------- instances (`envs/incus.rs`) ---------- */

function stateOf(s: string): InstanceState {
  switch (s.toLowerCase()) {
    case 'running': case 'ready': case 'thawed': return 'running'
    case 'stopped': return 'stopped'
    case 'starting': return 'starting'
    case 'stopping': case 'aborting': return 'stopping'
    case 'frozen': case 'freezing': return 'frozen'
    case 'error': case 'broken': return 'error'
    default: return 'unknown'
  }
}

/** `incus list --format json` to instances. */
export function parseInstances(json: string): Instance[] {
  let v: unknown
  try { v = JSON.parse(json) } catch (e) { throw new Error(`The server's instance list was not readable: ${messageOf(e)}`) }
  if (!Array.isArray(v)) throw new Error("The server's instance list was not readable.")
  const out: Instance[] = []
  for (const inst of v as Record<string, unknown>[]) {
    if (!inst || typeof inst.name !== 'string') continue
    const st = inst.state && typeof inst.state === 'object' ? (inst.state as Record<string, unknown>) : null
    const status = typeof st?.status === 'string' ? st.status : typeof inst.status === 'string' ? inst.status : null
    out.push({ name: inst.name, state: status ? stateOf(status) : 'unknown', kind: typeof inst.type === 'string' ? inst.type : 'container' })
  }
  return out
}

/* ---------- projects ---------- */

/**
 * `bash -c` script (as the agent user, in its home): the git repositories under the home, at
 * most four folders deep, skipping hidden and dependency folders and linked worktrees (a chat's
 * worktree belongs to its project; the "New worktree" switch makes one). One `MANGO-PROJECTS:<base64>`
 * line of NUL-terminated pairs, `<folder> NUL <branch or nothing> NUL`; the branch comes from
 * the repository's HEAD file, so git itself does not run. Names never pass through the shell as
 * code, and base64 keeps odd bytes intact.
 */
export const PROJECTS = `export LC_ALL=C
cd -- "$HOME" 2>/dev/null || { echo MANGO-ERR:home; exit 0; }
command -v base64 >/dev/null 2>&1 || { echo MANGO-ERR:nobase64; exit 0; }
list() {
  n=0
  find . -maxdepth 5 \\( -name .git -prune -print0 \\) -o \\( \\( -name '.?*' -o -name node_modules -o -name target -o -name vendor \\) -prune \\) 2>/dev/null |
  while IFS= read -r -d '' g; do
    n=$((n + 1))
    [ "$n" -gt 300 ] && break
    dir=\${g%/.git}
    case $dir in .) dir=$HOME ;; *) dir=$HOME/\${dir#./} ;; esac
    if [ -d "$g" ]; then gd=$g
    elif [ -f "$g" ]; then
      gd=$(sed -n 's/^gitdir: //p' "$g" | head -n 1)
      case $gd in /*) ;; *) gd=$(dirname -- "$g")/$gd ;; esac
      # A linked worktree is a folder of a project found on its own, not a project.
      case $gd in */worktrees/*) continue ;; esac
    else continue
    fi
    head=$(head -n 1 -- "$gd/HEAD" 2>/dev/null)
    case $head in "ref: refs/heads/"*) b=\${head#ref: refs/heads/} ;; *) b= ;; esac
    printf '%s\\0%s\\0' "$dir" "$b"
  done
}
printf 'MANGO-PROJECTS:%s\\n' "$(list | base64 | tr -d '\\n')"`

/** What `PROJECTS` printed, as projects of `env`'s `instance` (outermost repositories only, by path). */
export function parseProjects(out: string, env: Env, instance: string): RemoteProject[] {
  const lines = out.split('\n').map(l => l.trim())
  const err = lines.find(l => l.startsWith('MANGO-ERR:'))
  if (err) {
    throw new Error(err === 'MANGO-ERR:nobase64'
      ? 'base64 is not installed in this environment. Install the base component first.'
      : `The agent user's home folder is missing in ${instance}.`)
  }
  const payload = [...lines].reverse().find(l => l.startsWith('MANGO-PROJECTS:'))
  const bytes = payload === undefined ? null : fromBase64(payload.slice('MANGO-PROJECTS:'.length))
  if (!bytes) throw new Error(`Could not list the projects in ${instance}.`)
  const parts = splitNul(bytes).map(utf8Decode)
  const found = new Map<string, string | null>()
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const dir = parts[i]!.replace(/\/+$/, '') || '/'
    try { validInstanceDir(dir) } catch { continue }
    if (!found.has(dir)) found.set(dir, parts[i + 1] || null)
  }
  const dirs = [...found.keys()].sort()
  // A submodule or a repository kept inside another is part of that project.
  const outer = dirs.filter(d => !dirs.some(o => o !== d && (o === '/' || d.startsWith(`${o}/`))))
  return outer.map(dir => ({
    path: envPath({ hostId: env.id, instance, dir }),
    name: dir.split('/').filter(Boolean).pop() ?? dir,
    branch: found.get(dir) ?? null,
  }))
}

/** Which agent CLIs the login shell finds. */
const AGENTS_SCRIPT = 'for c in claude codex opencode; do command -v "$c" >/dev/null 2>&1 && echo "$c"; done; exit 0'

/* ---------- env:// paths ---------- */

/** The parts of a remote project's path, validated like the desktop's `parse_env_path`. */
export function parseProjectPath(path: string): { hostId: string; instance: string; dir: string } {
  const bad = () => new Error(`"${path}" is not a remote project path.`)
  const t = path.trim()
  if (!t.startsWith('env://')) throw bad()
  const rest = t.slice('env://'.length)
  const slash = rest.indexOf('/')
  if (slash < 0) throw bad()
  const hostId = rest.slice(0, slash)
  const after = rest.slice(slash + 1)
  const at = after.indexOf('/')
  const instance = at < 0 ? after : after.slice(0, at)
  const dir = at < 0 ? '/' : after.slice(at)
  if (!/^[A-Za-z0-9-]{1,64}$/.test(hostId)) throw bad()
  validInstance(instance)
  validInstanceDir(dir)
  return { hostId, instance, dir }
}

/* ---------- the backend ---------- */

/** A command that failed because something it runs isn't on the plain PATH. */
function profileNeeded(code: number | null, stderr: string): boolean {
  return code !== 0 && (
    code === 127
    || stderr.includes(': command not found')
    || stderr.includes(': not found')
    || stderr.includes("'git': No such file")
    || stderr.split('\n').some(l => l.includes('cannot run ') && l.endsWith('No such file or directory'))
  )
}

function gitMissing(instance: string, code: number | null, stderr: string): string | null {
  const missing = code === 127 && (stderr.includes('git: command not found') || stderr.includes('git: not found') || stderr.includes("'git': No such file"))
  return missing
    ? `git is not installed in ${instance}. Install it there (for example \`sudo apt install git\` in its terminal), then try again.`
    : null
}

/** A failed command's own words (stderr, then stdout), or what failed (the desktop's `Output::error`). */
function failure(r: RunResult, what: string): string {
  const detail = tidyOutput(`${r.stderr}\n${r.stdout}`)
  if (detail) return detail
  return r.code === null ? `${what} was interrupted` : `${what} failed (exit code ${r.code})`
}

export function createSshBackend(deps: SshBackendDeps): RemoteBackend {
  const { ssh, newId } = deps
  const now = deps.now ?? Date.now
  let lookup: (hostId: string) => Env | null = () => null
  /** Environments (env, instance) whose tools only the login shell finds. */
  const loginOnly = new Set<string>()
  /** Work tree roots of project folders, so an action costs one round trip instead of two. */
  const runCache = new Map<string, Map<string, SavedRun>>()
  const roots = new Map<string, string>()
  /** The last status of each project folder (renames and untracked files, for `gitDiff`). */
  const lastFiles = new Map<string, GitFile[]>()
  /** Endpoints used, so `reset()` can drop them all. */
  const used = new Map<string, Env>()
  /** Agent runs that may still need this backend: attached, reattaching, or owing a stop. */
  const runs = new Set<RemoteRun>()
  /** Until when (ms) a run that loses its channel attaches again at once: just after `reset()`. */
  let quickUntil = 0
  /** Envs whose connection failed (a run's dropped, or a command could not reach them), and who hears of it. */
  const unreachable = new Set<string>()
  /** Runs per env that are reattaching now: the env is not back while one still is. */
  const lostRuns = new Map<string, number>()
  const listeners = new Set<(envId: string, state: 'lost' | 'back') => void>()
  const tell = (envId: string, state: 'lost' | 'back') => {
    for (const l of listeners) {
      try { l(envId, state) } catch (e) { console.error('A connection listener failed:', e) }
    }
  }
  function down(envId: string) {
    if (unreachable.has(envId)) return
    unreachable.add(envId)
    tell(envId, 'lost')
  }
  function up(envId: string) {
    if (!unreachable.has(envId) || (lostRuns.get(envId) ?? 0) > 0) return
    unreachable.delete(envId)
    tell(envId, 'back')
  }

  const envById = (hostId: string): Env => {
    const env = lookup(hostId)
    if (!env) throw new Error("That environment is no longer in Mango's list. Add it again.")
    used.set(env.id, env)
    return env
  }

  const placeOf = (projectPath: string): Place => {
    const loc = parseProjectPath(projectPath)
    return { env: envById(loc.hostId), instance: loc.instance, dir: loc.dir }
  }

  const homeOf = (at: EnvRemote): Place => {
    validInstance(at.instance)
    return { env: envById(at.hostId), instance: at.instance, dir: AGENT_HOME }
  }

  /** Run a remote argv over the env's shared connection; a transport failure is explained. */
  async function runRemote(env: Env, argv: string[], opts: { stdin?: string; timeoutMs?: number; maxBytes?: number } = {}): Promise<RunResult> {
    let r: RunResult
    try {
      r = await ssh.run(env.endpoint, line(argv), {
        timeoutMs: opts.timeoutMs ?? LOCAL_TIMEOUT,
        ...(opts.stdin !== undefined ? { stdin: opts.stdin } : {}),
        ...(opts.maxBytes !== undefined ? { maxBytes: opts.maxBytes } : {}),
      })
    } catch (e) {
      if (isConnectionLoss(e)) down(env.id)
      throw transportError(env, e, now())
    }
    up(env.id)
    return r
  }

  /** `runRemote`, its stdout on exit 0 and an explained error otherwise (the desktop's `ssh::run`). */
  async function runOk(env: Env, argv: string[], timeoutMs = 30_000): Promise<string> {
    const r = await runRemote(env, argv, { timeoutMs })
    if (r.code === 0) return r.stdout
    throw new Error(explain(env, r.code, r.stderr, r.stdout, now()))
  }

  const placeKey = (p: Place) => `${p.env.id}\0${p.instance}`

  /** Start a run (or, with `from`, attach to one) and look after its connection until it ends. */
  async function follow(p: Place, runId: string, program: string, argv: string[], h: SpawnHandlers, from?: number): Promise<RemoteRun> {
    const envId = p.env.id
    const run = await startRemoteRun({
      ssh,
      endpoint: p.env.endpoint,
      instance: p.instance,
      ...(from !== undefined ? { from } : {}),
      startLine: line(argv),
      attachLine: (out, err) => line(attachLine(p.env, p.instance, runId, out, err)),
      // Resolves on any answer: a run gone already (`mango-run:gone`) has nothing left to close.
      close: async () => { await runRemote(p.env, closeLine(p.env, p.instance, runId), { timeoutMs: 30_000 }) },
      stop: async () => { await runRemote(p.env, stopLine(p.env, p.instance, runId), { timeoutMs: 30_000 }) },
      hint: (code, stderr, sawStdout) => hint(p.env, p.instance, program, code, stderr, sawStdout),
      startError: e => {
        if (isConnectionLoss(e)) down(envId)
        return transportError(p.env, e, now())
      },
      onConnection(state) {
        const n = (lostRuns.get(envId) ?? 0) + (state === 'lost' ? 1 : -1)
        if (n > 0) lostRuns.set(envId, n)
        else lostRuns.delete(envId)
        if (state === 'lost') down(envId)
        else up(envId)
      },
      quick: () => now() < quickUntil,
    }, h)
    up(envId)
    runs.add(run)
    return run
  }

  /** Environments found ready to run chats by themselves, and when: asked again after a while. */
  const readyAt = new Map<string, number>()

  /** The desktop's `chat_runs.rs`. */
  function chatRunsOf(code: ChatRunCode | null): ChatRuns | undefined {
    if (!code) return undefined
    const script = (p: Place, text: string, args: string[]) => inInstance(p.env, p.instance, 'batch', asAgent(null, [], ['sh', '-c', text, 'mango-chat', ...args]))
    const ask = (p: Place, text: string, args: string[]) => runOk(p.env, script(p, text, args))
    const followed = (run: RemoteRun): FollowedRun => ({ transport: run.transport, leave: () => { run.leave(); runs.delete(run) } })

    /** Why the runner cannot run there, or null when it can. */
    async function prepare(p: Place): Promise<string | null> {
      if (now() - (readyAt.get(placeKey(p)) ?? 0) < 10 * 60_000) return null
      const said = (await ask(p, code!.node + code!.prepare, [code!.hash])).split('\n').map(l => l.trim())
      if (!said.includes('node=yes')) {
        try { await runOk(p.env, script(p, code!.node + code!.install, []), 300_000) } catch (e) { return messageOf(e).replace(/^Mango: /, '') }
      }
      if (!said.includes('runner=yes')) {
        const r = await runRemote(p.env, script(p, code!.node + code!.upload, [code!.hash]), { stdin: code!.runner, timeoutMs: 120_000 })
        if (r.code !== 0) throw new Error(explain(p.env, r.code, r.stderr, r.stdout, now()))
      }
      readyAt.set(placeKey(p), now())
      return null
    }

    return {
      async start(projectPath, runId, agent, h) {
        const p = placeOf(projectPath)
        binaryFor(agent)
        const argv = spawnLine(p.env, p.instance, p.dir === '/' ? '' : p.dir, undefined, runId, 'sh', ['-c', code.node + code.launch, 'mango-chat', code.hash])
        const why = await prepare(p)
        if (why) return { unavailable: why }
        const run = await follow(p, runId, 'sh', argv, h)
        // The handoff's place (`coordinator.rs`): the phone has no provider keys.
        await run.transport.write('{"v":1,"providers":{}}')
        return followed(run)
      },
      async attach(at, runId, device, out, force, h) {
        const p = homeOf(at)
        validRunId(runId)
        if (!validDevice(device)) throw new Error('That device id is not valid.')
        const said = lastLine(await ask(p, code.claim, [runId, device, force ? 'yes' : 'no']))
        if (said === 'held' || said === 'gone') return said
        if (said !== 'mine') throw new Error('The environment\'s answer about the chat\'s run was not understood.')
        return followed(await follow(p, runId, 'sh', attachLine(p.env, p.instance, runId, out, 0), h, out))
      },
      async holder(at, runId) {
        validRunId(runId)
        const lines = (await ask(homeOf(at), HOLDER, [runId])).split('\n').map(l => l.trim()).filter(Boolean)
        const by = lines.at(-2) ?? ''
        return validDevice(by) ? by : null
      },
      async stop(at, runId) {
        validRunId(runId)
        const p = homeOf(at)
        await runOk(p.env, stopLine(p.env, p.instance, runId))
      },
    }
  }


  /**
   * Run `argv` as the agent user in the place's folder. A connection or environment problem is
   * an error; anything else is the command's own result (the desktop's `EnvAt::exec_raw`).
   */
  async function execRaw(p: Place, login: boolean, vars: [string, string][], argv: string[], opts: { stdin?: string; timeoutMs?: number; maxBytes?: number } = {}): Promise<RunResult> {
    const inner = login ? asAgent(p.dir, vars, argv) : asAgentPlain(p.dir, vars, argv)
    const r = await runRemote(p.env, inInstance(p.env, p.instance, 'batch', inner), opts)
    if (r.code === 0) return r
    // incus says `Error: …` (instance stopped or gone), and sudo explains itself.
    if (r.stderr.split('\n').some(l => l.startsWith('Error: ') || l.startsWith('sudo: '))) {
      throw new Error(explain(p.env, r.code, r.stderr, '', now()))
    }
    const folder = r.stderr.split('\n').find(l => l.startsWith('Mango: the folder '))
    if (folder) throw new Error(`The folder ${folder.slice('Mango: the folder '.length)}`)
    return r
  }

  async function exec(p: Place, login: boolean, vars: [string, string][], argv: string[], opts: { stdin?: string; timeoutMs?: number; maxBytes?: number } = {}): Promise<RunResult> {
    const r = await execRaw(p, login, vars, argv, opts)
    const missing = gitMissing(p.instance, r.code, r.stderr)
    if (missing) throw new Error(missing)
    return r
  }

  /** `exec` without the login shell, falling back to it (for good) when a tool is missing on the plain PATH. */
  async function runPlain(p: Place, vars: [string, string][], argv: string[], opts: { stdin?: string; timeoutMs?: number; maxBytes?: number } = {}): Promise<RunResult> {
    if (loginOnly.has(placeKey(p))) return exec(p, true, vars, argv, opts)
    const r = await execRaw(p, false, vars, argv, opts)
    if (!profileNeeded(r.code, r.stderr)) return r
    loginOnly.add(placeKey(p))
    return exec(p, true, vars, argv, opts)
  }

  /**
   * Run `cmds` in the place's folder and return each one's output, in order, in one SSH call;
   * a failing command doesn't stop the ones after it (the desktop's `run_all`).
   */
  async function runAll(p: Place, cmds: BatchCmd[], timeoutMs = LOCAL_TIMEOUT): Promise<Output[]> {
    const argv = ['bash', '-c', BATCH, 'mango', ...batchArgs(cmds)]
    const caps = cmds.map(c => Math.min(c.cap, 2 ** 40))
    const batch = async (login: boolean) => {
      const r = await exec(p, login, [], argv, { timeoutMs })
      if (r.stdout.includes('MANGO-ERR:nobase64')) throw new Error('base64 is not installed in this environment. Install the base component first.')
      const outs = parseBatch(r.stdout, caps)
      if (!outs) {
        const detail = tidyOutput(r.stderr)
        throw new Error(`Could not read git's answer from ${p.instance}.${detail ? `\n${detail}` : ''}`)
      }
      return outs
    }
    const key = placeKey(p)
    let outs = await batch(loginOnly.has(key))
    // git (or a tool it runs, like git-lfs) only on the login shell's PATH.
    if (!loginOnly.has(key) && outs.some(o => profileNeeded(o.code, utf8Decode(o.stderr)))) {
      loginOnly.add(key)
      outs = await batch(true)
    }
    for (const o of outs) {
      const missing = gitMissing(p.instance, o.code, utf8Decode(o.stderr))
      if (missing) throw new Error(missing)
    }
    return outs
  }

  /** One pull request or issue in full, read with gh from the agent's home (the folder may be gone; gh needs no repository). */
  async function readDetail(projectPath: string, t: GhTarget): Promise<GhDetail> {
    const argv = ghDetailArgv(t)
    const { hostId, instance } = parseProjectPath(projectPath)
    const r = await runPlain(homeOf({ hostId, instance }), GH_ENV, argv, { timeoutMs: GH_TIMEOUT })
    if (r.code !== 0) throw new Error(detailFailure(instance, t, r.code, r.stderr, r.stdout))
    return parseGhDetail(r.stdout, t, instance)
  }

  /** Each project's forge, read once from its git remotes (they rarely change). */
  const forges = new Map<string, Forge>()
  /** Per instance: the GitLab servers its glab is configured for (host names only, from its config file). */
  const glabHosts = new Map<string, string[]>()
  const instanceKey = (projectPath: string) => { const { hostId, instance } = parseProjectPath(projectPath); return `${hostId}\0${instance}` }

  /**
   * The project's forge, from its remotes in the folder and the servers glab knows there, in one
   * round trip (the desktop's `project_forge`): a GitLab project or a github.com repository. Throws a message.
   */
  async function forgeOf(projectPath: string): Promise<Forge> {
    const known = forges.get(projectPath)
    if (known) return known
    const [o, hosts] = await runAll(placeOf(projectPath), [
      { argv: gitRead(['remote', '-v']), cap: 1024 * 1024 },
      { argv: ['sh', '-c', GLAB_HOSTS], cap: 64 * 1024 },
    ])
    if (hosts && ok(hosts)) glabHosts.set(instanceKey(projectPath), parseGlabHosts(text(hosts)))
    let list: string | null = text(o!)
    if (!ok(o!)) {
      if (!utf8Decode(o!.stderr).toLowerCase().includes('not a git repository')) throw new Error(`${NO_FORGE} (${errorOf(o!, 'git remote')})`)
      list = null
    }
    const forge = pickForge(list, glabHosts.get(instanceKey(projectPath)) ?? [])
    forges.set(projectPath, forge)
    return forge
  }

  /** The servers the instance's glab knows, read once (one round trip the first time). */
  async function knownHosts(projectPath: string): Promise<string[]> {
    const key = instanceKey(projectPath)
    const cached = glabHosts.get(key)
    if (cached) return cached
    const { hostId, instance } = parseProjectPath(projectPath)
    const r = await runPlain(homeOf({ hostId, instance }), [], ['sh', '-c', GLAB_HOSTS], { timeoutMs: 30_000 })
    const hosts = r.code === 0 ? parseGlabHosts(r.stdout) : []
    glabHosts.set(key, hosts)
    return hosts
  }

  /** glab is only asked about gitlab.com, a `gitlab.*` name, or a server it is configured for there. */
  async function checkedGitlab(projectPath: string, host: string): Promise<void> {
    if (isGitlabHostIn(host, [])) return
    if (!isGitlabHostIn(host, await knownHosts(projectPath))) throw new Error(unknownServer(host, parseProjectPath(projectPath).instance))
  }

  /** The project's repository on github.com (the desktop's `env_repo`), or the reason there is none. */
  async function repoOf(projectPath: string): Promise<GhRepo> {
    const f = await forgeOf(projectPath)
    if (f.provider !== 'github') throw new Error(`${NO_FORGE} (The project is on GitLab.)`)
    return { owner: f.owner, repo: f.repo }
  }

  /** The project's forge, worded for releases. */
  async function releaseForge(projectPath: string): Promise<Forge> {
    try {
      return await forgeOf(projectPath)
    } catch (e) {
      const m = messageOf(e)
      throw new Error(m.startsWith(NO_FORGE) ? NO_GITHUB : m)
    }
  }

  /** Run glab from the agent's home (the folder may be gone; `glab api` needs no repository). */
  async function glab(projectPath: string, argv: string[], timeoutMs = GH_TIMEOUT) {
    const { hostId, instance } = parseProjectPath(projectPath)
    const r = await runPlain(homeOf({ hostId, instance }), GLAB_ENV, argv, { timeoutMs })
    return { r, instance }
  }

  /** Hosts whose GraphQL schema lacks the paid tiers' fields: asked with the smaller query straight away. */
  const leanSchema = new Set<string>()

  /** One merge request or issue in full (the desktop's `gitlab_items::fetch`): the full query, the smaller one if the schema lacks fields. */
  async function readGitlab(projectPath: string, t: GlTarget): Promise<GhDetail> {
    await checkedGitlab(projectPath, t.forge.host)
    const ask = async (full: boolean) => {
      const { r, instance } = await glab(projectPath, glDetailArgv(t, full))
      return glGraphqlAnswer(instance, t.forge.host, r.code, r.stdout, r.stderr)
    }
    let v = await ask(!leanSchema.has(t.forge.host))
    if (schemaLacksField(v)) {
      leanSchema.add(t.forge.host)
      v = await ask(false)
    }
    return glDetailFromJson(v, t)
  }

  /** A run with its jobs, by a release's tag or by id: one round trip (`RUN_READ`, or GitLab's). */
  async function readRun(projectPath: string, what: { tag: string } | { id: number }) {
    const f = await releaseForge(projectPath)
    const { hostId, instance } = parseProjectPath(projectPath)
    if (f.provider === 'gitlab') {
      await checkedGitlab(projectPath, f.host)
      const r = await runPlain(homeOf({ hostId, instance }), GLAB_ENV, glr.runReadArgv(f, what), { timeoutMs: GH_TIMEOUT * 2 })
      const name = 'tag' in what ? `pipeline for ${what.tag}` : `pipeline ${what.id}`
      if (r.code !== 0) throw new Error(glr.readFailure(instance, f.host, name, r.code, r.stderr, r.stdout))
      return glr.parseRunRead(f, r.stdout, instance, 'tag' in what ? what.tag : null)
    }
    const argv = runReadArgv({ owner: f.owner, repo: f.repo }, what)
    const r = await runPlain(homeOf({ hostId, instance }), GH_ENV, argv, { timeoutMs: GH_TIMEOUT * 2 })
    const name = 'tag' in what ? `workflow run for ${what.tag}` : `workflow run ${what.id}`
    if (r.code !== 0) throw new Error(readFailure(instance, name, r.code, r.stderr, r.stdout))
    return parseRunRead(r.stdout, instance)
  }

  const folderKey = (p: Place) => `${p.env.id}\0${p.instance}\0${p.dir}`

  /** The work tree root a git command needs, from the cache or one `rev-parse`. */
  async function rootOf(p: Place): Promise<Place> {
    const cached = roots.get(folderKey(p))
    if (cached) return { ...p, dir: cached }
    const [where] = await runAll(p, [{ argv: gitRead(['rev-parse', '--show-toplevel']), cap: 64 * 1024 }])
    const root = located(where!)
    if (!root) throw new Error(`${p.dir} in ${p.instance} is not inside a git repository`)
    roots.set(folderKey(p), root)
    return { ...p, dir: root }
  }

  /** The work tree root `rev-parse --show-toplevel` printed; null outside a repository. */
  function located(out: Output): string | null {
    const root = text(out).split('\n')[0]
    if (!root || !ok(out)) {
      const reason = utf8Decode(out.stderr)
      // Git refuses repositories owned by someone else; that is not "no repo".
      if (reason.includes('safe.directory')) throw new Error(tidyOutput(reason))
      return null
    }
    return root
  }

  /** What a chat script printed; a failure is an error (the desktop's `chats_remote::sh`). */
  async function chatScript(at: EnvRemote, script: string, args: string[], stdin?: string, opts: { timeoutMs?: number; maxBytes?: number } = {}): Promise<string> {
    const p = homeOf(at)
    const r = await runPlain(p, [], ['sh', '-c', script, 'sh', ...args], { ...(stdin !== undefined ? { stdin } : {}), ...opts })
    if (r.code !== 0) throw new Error(`Could not reach the chats saved in ${at.instance}: ${failure(r, 'The command')}`)
    return r.stdout
  }

  /** The native module's "the answer is too large" refusal, word for word (SshErrors.swift / SshErrors.kt). */
  const tooLarge = (e: unknown) => /printed more than .* so it was stopped/i.test(messageOf(e))

  /**
   * Read these chats in one answer. A chunk of large chats can pass the answer limit: then each is
   * read alone, so one huge chat never keeps every chat after it from syncing.
   */
  async function fetchChats(at: EnvRemote, ids: string[]): Promise<string[]> {
    const read = async (group: string[]) => parseFetch(await chatScript(at, FETCH, group, undefined, { maxBytes: FETCH_CAP }))
    try {
      return await read(ids)
    } catch (e) {
      if (!tooLarge(e)) throw e
      const out: string[] = []
      for (const id of ids) {
        try { out.push(...await read([id])) } catch (e2) { if (!tooLarge(e2)) throw e2 }
      }
      return out
    }
  }

  /** Saves a run's file over revision `base`; the new revision. Refused when it changed or somebody is at work on it. */
  async function putRunFile(at: EnvRemote, id: string, file: string, base: number, refused: { busy: string; changed: string }): Promise<number> {
    const rev = Math.max(now(), base + 1)
    const answer = (await chatScript(at, RUN_PUT, [teamId(id), String(base), String(rev)], file)).trim()
    if (answer === 'busy') throw new Error(refused.busy)
    if (answer !== 'ok') throw new Error(refused.changed)
    return rev
  }
  const putRun = (at: EnvRemote, run: Orchestration, base: number) =>
    putRunFile(at, run.id, wrapRun(JSON.stringify(run), null, at), base, { busy: REFUSED.driven, changed: REFUSED.changed })
  const putSlices = (at: EnvRemote, run: SliceRun, held: boolean, base: number) =>
    putRunFile(at, run.id, wrapSlices(run, held, at), base, { busy: SLICE_REFUSED.working, changed: SLICE_REFUSED.moved })

  /** Starts the coordinator for a run saved at `rev`. */
  async function launch(p: Place, id: string, rev: number): Promise<void> {
    const result = await execRaw(p, true, [[RUN_TAG, 'coord-' + id]], ['sh', '-c', LAUNCH, 'mango', id, String(rev), RUN_SCRIPT, p.dir], { stdin: coordinatorCode })
    if (result.code !== 0) throw new Error(result.stderr || 'Coordinator failed to start.')
  }
  /** A word for the coordinator that has a run: `stdin` is the message of `steer`. */
  async function tellCoordinator(p: Place, id: string, what: 'steer' | 'pause' | 'stop', messageId: string, stdin: string): Promise<void> {
    const result = await execRaw(p, false, [], ['sh', '-c', CONTROL_TEAM, 'mango', id, what, messageId], { stdin })
    if (result.code !== 0) throw new Error(result.stderr || 'The coordinator did not respond.')
  }
  const newMessageId = () => teamId('msg-' + now().toString(36) + newId().replace(/[^A-Za-z0-9]/g, '').slice(-8))

  /** Every run kept in an environment, as saved there: one listing, and only what changed since the last look is fetched. */
  async function savedRuns(at: EnvRemote): Promise<SavedRun[]> {
    const key = at.hostId + '/' + at.instance
    const cached = runCache.get(key)
    const list = await chatScript(at, LIST.replace('/mango/chats', '/mango/runs'), [])
    const revisions = new Map(parseList(list).map(e => [e.id, e.rev]))
    const runs = new Map<string, SavedRun>()
    const ids: string[] = []
    for (const [id, rev] of revisions) {
      if (rev == null) continue
      const hit = cached?.get(id)
      if (hit?.team.rev === rev) runs.set(id, hit)
      else ids.push(id)
    }
    for (let i = 0; i < ids.length; i += 50) {
      const batch = await chatScript(at, FETCH.replace('/mango/chats', '/mango/runs'), ids.slice(i, i + 50))
      for (const json of parseFetch(batch)) {
        const slices = readSlices(at, json, revisions)
        const team = slices ? null : readTeam(at, json, revisions)
        if (slices) runs.set(slices.run.id, { kind: 'slices', team: slices })
        else if (team) runs.set(team.run.id, { kind: 'team', team })
      }
    }
    runCache.set(key, runs)
    return [...runs.values()]
  }

  /** Which of these runs have a coordinator that is alive. */
  async function aliveRuns(at: EnvRemote, ids: string[]): Promise<Set<string>> {
    const alive = new Set<string>()
    for (let i = 0; i < ids.length; i += 100) {
      const active = await chatScript(at, ACTIVE_TEAMS, ids.slice(i, i + 100).map(teamId))
      for (const id of active.split('\n')) alive.add(id)
    }
    return alive
  }

  const statusCmd = (untracked: boolean): BatchCmd => ({
    argv: gitRead(['status', '--porcelain=v2', '--branch', '-z', untracked ? '--untracked-files=all' : '--untracked-files=no']),
    cap: 64 * 1024 * 1024,
  })
  const numstatCmd = (...range: string[]): BatchCmd => ({
    argv: gitRead(['diff', '--numstat', '-z', '--no-color', '--no-ext-diff', '-M', ...range]),
    cap: 16 * 1024 * 1024,
  })

  const worktreeListCmd = (z: boolean): BatchCmd => ({ argv: gitRead(['worktree', 'list', '--porcelain', ...(z ? ['-z'] : [])]), cap: 4 * 1024 * 1024 })

  /**
   * The worktrees from a `worktree list -z` output. Git before 2.36 has no `-z` there; it gets
   * the line form in one more round trip (the desktop's `worktree_list`).
   */
  async function worktreesFrom(p: Place, out: Output): Promise<RawWorktree[]> {
    if (ok(out)) return parseWorktrees(text(out), '\0')
    if (!utf8Decode(out.stderr).includes('unknown switch')) throw new Error(errorOf(out, 'git worktree list'))
    const [plain] = await runAll(p, [worktreeListCmd(false)])
    if (!ok(plain!)) throw new Error(errorOf(plain!, 'git worktree list'))
    return parseWorktrees(text(plain!), '\n')
  }

  /** A worktree folder inside the instance as the `env://` path the chats use. */
  const worktreeOf = (p: Place, w: RawWorktree, isMain: boolean): GitWorktree =>
    ({ path: envPath({ hostId: p.env.id, instance: p.instance, dir: w.path }), branch: w.branch, isMain })

  /**
   * Remove the linked worktree whose `env://` folder is `worktree`; its branch stays (the desktop's
   * `worktree_remove`, never forced). One whose folder is already gone is only pruned. The one `p` is in is
   * refused too: the screen that asks would be left without its folder.
   */
  async function removeWorktree(p: Place, worktree: string): Promise<void> {
    const loc = parseProjectPath(worktree)
    const other = new Error(`${worktree} is not a worktree of this repository`)
    if (loc.hostId !== p.env.id || loc.instance !== p.instance) throw other
    const root = await rootOf(p)
    const [listed] = await runAll(root, [worktreeListCmd(true)])
    const list = await worktreesFrom(root, listed!)
    const key = (dir: string) => dir.replace(/\/+$/, '') || '/'
    const at = list.findIndex(w => key(w.path) === key(loc.dir))
    const entry = list[at]
    if (!entry) throw other
    if (at === 0) throw new Error("The main worktree can't be removed; it is the repository itself")
    if (key(entry.path) === key(root.dir)) throw new Error('Choose a linked worktree other than the current one.')
    // From the main working tree: never from inside the folder being removed.
    const main = { ...p, dir: list[0]!.path }
    const git = (...args: string[]) => exec(main, true, GIT_ENV, ['git', ...GIT_OPTS, ...args], { timeoutMs: SLOW_TIMEOUT })
    const done = (r: RunResult, what: string) => { if (r.code !== 0) throw new Error(failure(r, what)) }
    try {
      if (!entry.prunable) {
        const name = entry.branch ?? 'This worktree'
        const dirty = new Error(`${name} has uncommitted changes; commit or discard them first`)
        // Its folder may be gone without git knowing yet (older git, or a lock): let git say. Untracked files count,
        // also where the repository's settings hide them from git's own check.
        const [status] = await runAll({ ...p, dir: entry.path }, [{ argv: gitRead(['status', '--porcelain', '-z', '--untracked-files=normal']), cap: 4096 }]).catch(() => [])
        if (status && (ok(status) || status.truncated) && status.stdout.length) throw dirty
        // Claude Code locks the worktrees it makes itself. Removing one was the person's choice: unlock it first.
        if (entry.locked) done(await git('worktree', 'unlock', '--', entry.path), 'git worktree unlock')
        const removed = await git('worktree', 'remove', '--', entry.path)
        if (removed.code !== 0) {
          // Left in place: lock it again, as it was.
          if (entry.locked) await git('worktree', 'lock', '--', entry.path).catch(() => {})
          const detail = failure(removed, 'git worktree remove')
          if (detail.includes('contains modified or untracked files')) throw dirty
          if (detail.includes('locked working tree')) throw new Error(`${name} is locked (\`git worktree lock\`); unlock it first with \`git worktree unlock\``)
          if (detail.includes('failed to delete')) {
            throw new Error(`Git could not finish removing ${worktree}. Close terminals, editors and running programs using that folder, then retry. Some files may already have been removed. ${detail}`)
          }
          throw new Error(detail)
        }
      }
      done(await git('worktree', 'prune'), 'git worktree prune')
    } finally {
      // A folder made at the same place later is another one.
      roots.delete(folderKey({ ...p, dir: loc.dir }))
      lastFiles.delete(worktree)
    }
  }

  const backend: RemoteBackend = {
    real: true,

    setEnvLookup(fn) {
      lookup = fn
    },

    async check(env) {
      used.set(env.id, env)
      // A server must also have the Incus client; a joined environment only has to answer.
      const script = env.joined
        ? 'exit 0'
        : 'command -v incus >/dev/null 2>&1 || { echo "incus: command not found" >&2; exit 127; }'
      await runOk(env, ['sh', '-c', script], 30_000)
    },

    async installComponent(envId, instance, id) {
      const env = envById(envId)
      await runOk(env, componentCommand(env, instance, id, componentScripts), 900_000)
    },

    async power(env, instance, action) {
      if (env.joined || !env.server) throw new Error('Only the server owner can manage instances.')
      validInstance(instance)
      await runOk(env, ['incus', action === 'start' ? 'start' : 'stop', target(env, instance)], 90000)
    },

    async allRuns(path) {
      const at = typeof path === 'string' ? parseProjectPath(path) : path
      const scoped = (await savedRuns(at)).filter(r => typeof path !== 'string' || r.team.run.projectPath === path)
      const drivenTeam = (t: TeamRun) => t.driver === 'environment' && t.run.status === 'running'
      const asked = scoped.filter(r => (r.kind === 'team' ? drivenTeam(r.team) : mayBeHeld(r.team)))
      const alive = await aliveRuns(at, asked.map(r => r.team.run.id))
      const teams: TeamRun[] = []
      const slices: SliceTeam[] = []
      for (const r of scoped) {
        const gone = !alive.has(r.team.run.id)
        if (r.kind === 'slices') slices.push(!mayBeHeld(r.team) ? r.team : gone ? withoutCoordinator(r.team) : { ...r.team, held: true })
        else teams.push(drivenTeam(r.team) && gone ? { ...r.team, driver: null, run: coordinatorGone({ ...r.team.run, status: 'paused' }) } : r.team)
      }
      const newest = (a: { run: { updatedAt: number } }, b: { run: { updatedAt: number } }) => b.run.updatedAt - a.run.updatedAt
      return { teams: teams.sort(newest), slices: slices.sort(newest) }
    },

    async teamRuns(path) { return (await this.allRuns(path)).teams },

    async sliceAction(path, action) {
      const at = parseProjectPath(path)
      const p = placeOf(path)
      const seen = action.kind === 'start' ? action.run : action.team.run
      const id = teamId(seen.id)
      if (seen.projectPath !== path) throw new Error(REFUSED.workspace)
      const all = await this.allRuns(path)
      const latest = all.slices.find(t => t.run.id === id)
      if (!latest && action.kind !== 'start') throw new Error(SLICE_REFUSED.gone)
      if (latest?.held && action.kind !== 'start' && action.kind !== 'archive') {
        const messageId = newMessageId()
        // Another device made it go on meanwhile: then Resume is the word to try again.
        const act = action.kind === 'act' ? action.action : action.kind === 'resume' ? { kind: 'now' } as const : null
        const message = act ? JSON.stringify(sliceMessage(latest, action.team, act, messageId, now())) : ''
        await tellCoordinator(p, id, action.kind === 'pause' || action.kind === 'stop' ? action.kind : 'steer', messageId, message)
        return null
      }
      // Nobody has it: the phone writes the record, and hands it over when it has to go on.
      const run = action.kind === 'start' ? startingRun(action.run, all, now()) : restingRun(latest!, action, now())
      const base = latest?.rev ?? 0
      if (run.status !== 'running') return { run, held: false, rev: await putSlices(at, run, false, base) }
      if (!coordinatorCode) throw new Error(SLICE_REFUSED.start)
      const installed = await this.agentsInstalled(p.env, p.instance)
      if (agentsOf(run).some(agent => !installed.includes(agent))) throw new Error(SLICE_REFUSED.agents)
      const rev = await putSlices(at, run, true, base)
      try {
        await launch(p, id, rev)
      } catch (e) {
        // Refused while a coordinator is there after all: then the run is its own, and stays as it is.
        await putSlices(at, notStarted(run, now()), false, rev).catch(() => {})
        throw new Error(`${SLICE_REFUSED.start}\n${messageOf(e)}`)
      }
      return { run, held: true, rev }
    },

    async coordinatorCheck(path) {
      const p = placeOf(path)
      const r = await exec(p, true, [], ['sh', '-c', COORDINATOR_CHECK, 'mango-check'], { timeoutMs: 60_000 })
      if (r.code !== 0) throw new Error(explain(p.env, r.code, r.stderr, r.stdout, now()))
      return parseCheck(r.stdout)
    },

    async teamAction(path, action) {
      const at = parseProjectPath(path)
      const p = placeOf(path)
      const { run } = action.team
      const id = teamId(run.id)
      if (run.projectPath !== path) throw new Error(REFUSED.workspace)
      if (run.settings.where !== 'environment') throw new Error(REFUSED.elsewhere)
      if ((action.kind === 'pause' || action.kind === 'stop') && usesProvider(run)) throw new Error(REFUSED.provider)
      if (action.kind === 'resume') {
        if (!coordinatorCode || run.settings.mode !== 'auto' || usesProvider(run)) throw new Error('Use a CLI team in full auto mode.')
        if (!['draft', 'paused', 'failed'].includes(run.status)) throw new Error('Refresh the run before resuming.')
        const installed = await this.agentsInstalled(p.env, p.instance)
        if (run.personas.some(person => !installed.includes(person.agent))) throw new Error('Install the selected agents in Settings first.')
        let { rev } = action.team
        if (action.recheck) {
          const latest = (await this.teamRuns(path)).find(t => t.run.id === id)
          const updated = latest && pausedRecheck(latest, action)
          if (!latest || !updated) throw new Error('Refresh the run before resuming.')
          rev = await putRun(at, updated, latest.rev)
        }
        await launch(p, id, rev)
      } else {
        const latest = (await this.teamRuns(path)).find(t => t.run.id === id)
        if (!latest) throw new Error(REFUSED.changed)
        const messageId = newMessageId()
        if (action.kind === 'change' || action.kind === 'steer' && latest.run.status !== 'running') {
          await putRun(at, action.kind === 'change' ? heldChange(latest, action, now()) : heldSteer(latest, action, messageId, now()), latest.rev)
          return
        }
        if (latest.run.status !== 'running') throw new Error('Refresh this team before controlling it.')
        if (!drivenThere(latest)) throw new Error(REFUSED.elsewhere)
        if (action.kind !== 'steer' && (latest.run.runningSince !== run.runningSince || run.status !== 'running' || !drivenThere(action.team))) {
          throw new Error('Refresh this team before controlling it.')
        }
        const message = action.kind === 'steer' ? inboxFile(latest, action, messageId) : null
        await tellCoordinator(p, id, action.kind, messageId, message ? JSON.stringify(message) : '')
        // Only what is not a message gets a receipt.
        if (message && message.payload.kind !== 'message') {
          for (let attempt = 0; attempt < 6; attempt++) {
            await new Promise(resolve => setTimeout(resolve, attempt ? 850 : 500))
            const updated = (await this.teamRuns(path)).find(t => t.run.id === id)
            const receipt = updated?.run.receipts?.find(r => r.id === messageId)
            if (receipt?.accepted) return
            if (receipt) throw new Error('This answer was not accepted. Check the latest decision.')
          }
          throw new Error('Your answer was sent. Refresh to check whether the coordinator accepted it.')
        }
      }
    },

    async instances(env) {
      used.set(env.id, env)
      if (env.joined) {
        // Its one instance, which must answer (the desktop shows it as "unknown" instead).
        await runOk(env, ['sh', '-c', 'exit 0'], 20_000)
        return [{ name: env.joined.instance, state: 'running', kind: null }]
      }
      const prefix = remotePrefix(env)
      const out = await runOk(env, ['incus', 'list', ...(prefix ? [prefix] : []), '--format', 'json'], 30_000)
      return parseInstances(out)
    },

    async projects(env, instance) {
      used.set(env.id, env)
      validInstance(instance)
      const p: Place = { env, instance, dir: AGENT_HOME }
      const r = await runPlain(p, [], ['bash', '-c', PROJECTS, 'mango-projects'], { timeoutMs: 30_000 })
      if (r.code !== 0 && !r.stdout.includes('MANGO-')) throw new Error(explain(env, r.code, r.stderr, r.stdout, now()))
      return parseProjects(r.stdout, env, instance)
    },

    async agentsInstalled(env, instance) {
      used.set(env.id, env)
      validInstance(instance)
      const r = await exec({ env, instance, dir: AGENT_HOME }, true, [], ['sh', '-c', AGENTS_SCRIPT], { timeoutMs: 30_000 })
      if (r.code !== 0) throw new Error(explain(env, r.code, r.stderr, r.stdout, now()))
      const found = new Set(r.stdout.split('\n').map(l => l.trim()))
      return (['claude', 'codex', 'opencode'] as AgentId[]).filter(a => found.has(a))
    },

    async agentAuth(env, instance) {
      used.set(env.id, env)
      validInstance(instance)
      const r = await exec({ env, instance, dir: AGENT_HOME }, true, [], ['sh', '-c', AUTH_SCRIPT], { timeoutMs: 50_000 })
      if (r.code !== 0) throw new Error(explain(env, r.code, r.stderr, r.stdout, now()))
      return parseAuthOutput(r.stdout)
    },

    async chatsList(at) {
      return parseList(await chatScript(at, LIST, []))
    },

    async chatsFetch(at, ids) {
      idsChecked(ids)
      if (!ids.length) return []
      return fetchChats(at, [...ids])
    },

    async chatsPut(at, id, base, rev, data) {
      validChatId(id)
      if (!Number.isSafeInteger(base) || !Number.isSafeInteger(rev) || base < 0 || rev <= base) {
        throw new Error("A chat's revision must be newer than the one it replaces.")
      }
      if (!isJson(data)) throw new Error(`Chat ${JSON.stringify(id)} was not saved: its data is not valid JSON.`)
      const answer = (await chatScript(at, PUT, [id, String(base), String(rev)], data)).replace(/[\r\n]+$/, '')
      if (answer === 'ok' || answer === 'stale' || answer === 'gone') return answer as RemotePut
      throw new Error(`Saving the chat in ${at.instance} gave an unexpected answer: ${answer}`)
    },

    async attachmentPut(at, id, name, data) {
      validChatId(id)
      validAttachmentName(name)
      const r = await runPlain(homeOf(at), [], ['sh', '-c', ATTACH, 'sh', id, name], { stdin: data, timeoutMs: 120_000 })
      if (r.code !== 0) throw new Error(`Could not put ${name} into ${at.instance}: ${failure(r, 'The upload')}`)
      const path = r.stdout.replace(/[\r\n]+$/, '')
      if (!path.startsWith('/') || !path.endsWith(`/${name}`)) throw new Error(`Putting ${name} into ${at.instance} gave an unexpected answer.`)
      return path
    },

    async chatsRemove(at, ids) {
      idsChecked(ids)
      if (!ids.length) return
      await chatScript(at, REMOVE, [...ids])
    },

    async projectFile(path, tool) {
      const result = await execRaw(placeOf(path), false, [], fileArgs(tool), {
        maxBytes: (tool.kind === 'media' ? 12 : 4) * 1024 * 1024, stdin: tool.kind === 'save' ? JSON.stringify(tool) : undefined,
      })
      if (result.code !== 0) throw new Error(result.stderr.trim() || 'Unable to open the file')
      return JSON.parse(result.stdout)
    },
    async reviewRules(path, save) {
      const result = await execRaw(placeOf(path), false, [], rulesArgs(!!save), { maxBytes: 4 * 1024 * 1024, stdin: save ? JSON.stringify(save) : undefined })
      if (result.code !== 0) throw new Error(result.stderr.trim() || 'Unable to open the file')
      return JSON.parse(result.stdout)
    },

    async forward(path, port, handlers) {
      const p = placeOf(path)
      const inner = asAgentPlain(null, [], tunnelArgs(port))
      return deps.ssh.exec(p.env.endpoint, line(inInstance(p.env, p.instance, 'batch', inner)), handlers)
    },

    async terminal(path, handlers, setup) {
      const p = placeOf(path)
      if (setup?.action === 'install' && !isOwner(p.env)) throw new Error('Only the server owner can install components.')
      // Opening the browser backgrounds Mango and can drop SSH. Both CLIs support
      // line-based sign-in, so the usual agent transport can reattach on return.
      if (setup?.action === 'login' && 'agent' in setup && (setup.agent === 'claude' || setup.agent === 'codex')) {
        const append = (line: string) => handlers.onLine(line + '\n')
        const proc = await backend.spawnFor(setup.agent, path)(loginArgs[setup.agent].slice(1), {
          onLine: append, onStderr: append, onExit: handlers.onExit,
        })
        return {
          ...proc,
          write: data => proc.write(data.replace(/\n$/, '')),
        }
      }
      const inner = asAgent(setup ? null : p.dir, [], sessionArgs(setup))
      return deps.ssh.exec(p.env.endpoint, line(inInstance(p.env, p.instance, 'batch', inner)), {
        ...handlers,
        onLine(raw) {
          try {
            const decoded = JSON.parse(raw)
            if (typeof decoded === 'string') handlers.onLine(decoded)
          } catch { handlers.onStderr?.(raw) }
        },
      })
    },

    async gitBatch(projectPath, commands, options = {}): Promise<GitResult[]> {
      checkBatch(commands, options)
      const p = placeOf(projectPath)
      if (!commands.length) return []
      if (options.write) {
        const root = await rootOf(p)
        const results: GitResult[] = []
        try {
          for (const command of commands) {
            const r = await exec(root, true, WRITE_ENV, writeArgv(command), {
              timeoutMs: SLOW_TIMEOUT, ...(command.stdin !== undefined ? { stdin: command.stdin } : {}),
            })
            results.push({ code: r.code, out: r.stdout, err: r.stderr, truncated: false })
            if (r.code !== 0) break
          }
        } finally {
          // Even one that failed, or whose answer was lost, may have changed files.
          lastFiles.delete(projectPath)
        }
        return results
      }
      const known = roots.get(folderKey(p))
      const cmds = commands.map((c): BatchCmd => ({ argv: known ? readArgv(c) : atRoot(readArgv(c)), cap: c.cap ?? DEFAULT_CAP }))
      let outs: Output[]
      if (known) outs = await runAll({ ...p, dir: known }, cmds)
      else {
        // The root and the commands from there: still one round trip.
        const [where, ...rest] = await runAll(p, [{ argv: gitRead(['rev-parse', '--show-toplevel']), cap: 64 * 1024 }, ...cmds])
        const root = located(where!)
        if (!root) throw new Error(`${p.dir} in ${p.instance} is not inside a git repository`)
        roots.set(folderKey(p), root)
        outs = rest
      }
      return outs.map(o => ({ code: o.code, out: text(o), err: utf8Decode(o.stderr), truncated: o.truncated }))
    },

    async gitOperation(projectPath) {
      const p = placeOf(projectPath)
      const [where, status, state] = await runAll(p, [
        { argv: gitRead(['rev-parse', '--show-toplevel']), cap: 64 * 1024 },
        statusCmd(false),
        { argv: stateWords(), cap: STATE_CAP },
      ])
      const root = located(where!)
      if (!root) return null
      roots.set(folderKey(p), root)
      if (!ok(status!)) throw new Error(errorOf(status!, 'git status'))
      const { branch, upstream } = parseStatus(status!.stdout)
      return parseOperation(parseState(state!.stdout), branch, upstream)
    },

    async gitState(projectPath): Promise<GitState> {
      const p = placeOf(projectPath)
      // Where, what and how much at once: one round trip. Outside a work tree they just fail.
      const [where, status, stats] = await runAll(p, [
        { argv: gitRead(['rev-parse', '--show-toplevel']), cap: 64 * 1024 },
        statusCmd(true),
        numstatCmd('HEAD'),
      ])
      const root = located(where!)
      if (!root) {
        roots.delete(folderKey(p))
        lastFiles.delete(projectPath)
        return { repo: false, branch: null, ahead: 0, behind: 0, upstream: false, changes: [] }
      }
      roots.set(folderKey(p), root)
      if (!ok(status!)) throw new Error(errorOf(status!, 'git status'))
      const parsed = parseStatus(status!.stdout)
      let sizes: Numstat = ok(stats!) ? parseNumstat(stats!.stdout) : new Map()
      if (parsed.oid === null && parsed.files.length) {
        // No commit yet, so no HEAD to compare with: staged plus unstaged.
        const [staged, unstaged] = await runAll({ ...p, dir: root }, [numstatCmd('--cached'), numstatCmd()])
        sizes = addNumstats(ok(staged!) ? parseNumstat(staged!.stdout) : new Map(), ok(unstaged!) ? parseNumstat(unstaged!.stdout) : new Map())
      }
      lastFiles.set(projectPath, parsed.files)
      return {
        repo: true,
        branch: parsed.branch,
        ahead: parsed.ahead,
        behind: parsed.behind,
        upstream: parsed.upstream !== null,
        changes: toChanges(parsed.files, sizes),
      }
    },

    async gitDiff(projectPath, file) {
      cleanRel(file)
      const p = placeOf(projectPath)
      const root = await rootOf(p)
      const known = lastFiles.get(projectPath)?.find(f => f.path === file)
      const untracked = (): BatchCmd => ({ argv: ['env', ...GIT_ENV.map(([k, v]) => `${k}=${v}`), 'sh', '-c', UNTRACKED_DIFF, 'sh', file], cap: DIFF_CAP })
      const diffText = (o: Output, what: string) => {
        // A capped diff ends git with a broken pipe; that is still a result.
        if (!ok(o) && !o.truncated) throw new Error(errorOf(o, what))
        return finishDiff(o.stdout, o.truncated)
      }
      if (known?.worktree === '?') {
        const [o] = await runAll(root, [untracked()])
        return diffText(o!, 'git diff')
      }
      // A rename shows as its two sides together, so only the real edits show.
      const paths = known?.origPath ? [cleanRel(known.origPath), file] : [file]
      const [diff, tracked, head] = await runAll(root, [
        { argv: gitRead(['diff', '--no-color', '--no-ext-diff', '-M', 'HEAD', '--', ...paths]), cap: DIFF_CAP },
        { argv: gitRead(['ls-files', '-z', '--', file]), cap: 64 * 1024 },
        { argv: gitRead(['rev-parse', '-q', '--verify', 'HEAD^{commit}']), cap: 1024 },
      ])
      const born = ok(head!)
      if (born) {
        const t = diffText(diff!, 'git diff')
        if (t) return t
        if (!ok(tracked!)) throw new Error(errorOf(tracked!, 'git ls-files'))
        if (tracked!.stdout.length) return ''
      }
      // Untracked, or no commit yet: the whole file is new.
      const [o] = await runAll(root, [untracked()])
      return diffText(o!, 'git diff')
    },

    async gitPush(projectPath) {
      const p = placeOf(projectPath)
      const root = await rootOf(p)
      const [status, remotes, preferred] = await runAll(root, [
        statusCmd(false),
        { argv: gitRead(['remote']), cap: 64 * 1024 },
        { argv: gitRead(['config', '--get', 'remote.pushDefault']), cap: 4096 },
      ])
      if (!ok(status!)) throw new Error(errorOf(status!, 'git status'))
      const s = parseStatus(status!.stdout)
      if (!s.branch) throw new Error('HEAD is detached, so there is no branch to push. Switch to a branch first.')
      if (s.oid === null) throw new Error('There are no commits to push yet.')
      let args: string[]
      let remote: string | null = null
      if (s.upstream) args = ['push']
      else {
        // First push: publish the branch and start tracking it.
        if (!ok(remotes!)) throw new Error(errorOf(remotes!, 'git remote'))
        const all = text(remotes!).split('\n').map(l => l.trim()).filter(Boolean)
        const want = lineOf(preferred!)
        remote = all.includes(want) ? want : all.includes('origin') ? 'origin' : all[0] ?? null
        if (!remote) throw new Error(NO_REMOTE)
        args = ['push', '-u', remote, s.branch]
      }
      const r = await exec(root, true, GIT_ENV, ['git', ...GIT_OPTS, ...args], { timeoutMs: SLOW_TIMEOUT })
      if (r.code !== 0) {
        throw new Error(explainSyncFailure(failure(r, 'git push')))
      }
      if (s.upstream) {
        return s.ahead === 0
          ? `Nothing to push. ${s.upstream} already has every commit.`
          : `Pushed ${count(s.ahead, 'commit', 'commits')} to ${s.upstream}.`
      }
      return `Published ${s.branch} to ${remote}/${s.branch}.`
    },

    async gitWorktrees(projectPath): Promise<GitWorktreeList> {
      const p = placeOf(projectPath)
      const [where, list, heads] = await runAll(p, [
        { argv: gitRead(['rev-parse', '--show-toplevel']), cap: 64 * 1024 },
        worktreeListCmd(true),
        { argv: gitRead(['for-each-ref', '--format=%(refname)', 'refs/heads']), cap: 4 * 1024 * 1024 },
      ])
      const root = located(where!)
      if (!root) throw new Error(`${p.dir} in ${p.instance} is not inside a git repository`)
      roots.set(folderKey(p), root)
      const raw = await worktreesFrom({ ...p, dir: root }, list!)
      if (!ok(heads!)) throw new Error(errorOf(heads!, 'git for-each-ref'))
      return {
        worktrees: raw.map((w, i) => ({ w, i })).filter(({ w }) => !w.bare).map(({ w, i }) => worktreeOf(p, w, i === 0)),
        branches: parseBranchRefs(text(heads!)),
      }
    },

    async gitWorktreeAdd(projectPath, branch): Promise<GitWorktree> {
      const name = safeRef(branch)
      const p = placeOf(projectPath)
      // Where, the worktrees, and whether the name is free and valid: one round trip.
      const [where, list, valid, taken] = await runAll(p, [
        { argv: gitRead(['rev-parse', '--show-toplevel']), cap: 64 * 1024 },
        worktreeListCmd(true),
        { argv: gitRead(['check-ref-format', '--branch', name]), cap: 4096 },
        { argv: gitRead(['show-ref', '--verify', '--quiet', `refs/heads/${name}`]), cap: 4096 },
      ])
      const root = located(where!)
      if (!root) throw new Error(`${p.dir} in ${p.instance} is not inside a git repository`)
      roots.set(folderKey(p), root)
      const at = { ...p, dir: root }
      const main = (await worktreesFrom(at, list!))[0]
      if (!main || main.bare) throw new Error('This repository has no main working tree to put worktrees beside')
      const folder = worktreeFolder(main.path, name)
      validInstanceDir(folder)
      const shown = envPath({ hostId: p.env.id, instance: p.instance, dir: folder })
      if (!ok(valid!)) throw new Error(`"${name}" is not a valid branch name`)
      if (ok(taken!)) throw new Error(`A branch named "${name}" already exists`)
      // It may run hooks (post-checkout), so the login shell, as the desktop's `git worktree add`.
      const r = await exec(at, true, GIT_ENV, ['git', ...GIT_OPTS, ...worktreeAddArgs(name, folder)], { timeoutMs: SLOW_TIMEOUT })
      if (r.code !== 0) throw new Error(explainWorktreeAdd(failure(r, 'git worktree add'), name, shown))
      return { path: shown, branch: name, isMain: false }
    },

    gitWorktreeRemove: (projectPath, worktree) => removeWorktree(placeOf(projectPath), worktree),

    async chatImage(projectPath, path) {
      const file = checkedPicturePath(path)
      // Through the batch runner: it hands back stdout as bytes (base64 on the wire), so the picture arrives intact.
      const [o] = await runAll(placeOf(projectPath), [
        { argv: ['sh', '-c', IMAGE_READ, 'sh', file, String(MAX_IMAGE_BYTES)], cap: MAX_IMAGE_BYTES + 256 },
      ])
      return parsePicture(file, o!)
    },

    async hasScreen(projectPath) {
      const [o] = await runAll(placeOf(projectPath), [{ argv: ['test', '-x', SCREEN_LAUNCHER], cap: 256 }])
      return o!.code === 0
    },

    async ghDetail(projectPath, ref) {
      if (providerOf(ref) === 'gitlab') return readGitlab(projectPath, glTargetOfRef(ref))
      return readDetail(projectPath, targetOfRef(ref))
    },

    async ghResolve(projectPath, reference) {
      const s = reference.trim()
      const { instance } = parseProjectPath(projectPath)
      const isLink = /^https?:\/\//i.test(s)
      const linkHost = isLink ? (s.split('://')[1]?.split(/[/?#]/)[0] ?? '').toLowerCase().replace(/^www\./, '') : ''
      // Refused before anything is sent: neither in GitHub's form nor in GitLab's (read as if the
      // project were on GitLab and the link's server known; both are checked for real below).
      const asGitlab = (() => {
        try { route(s, [linkHost], { provider: 'gitlab', host: GITLAB_COM, owner: 'g', repo: 'p' }, instance); return null } catch (e) { return e as Error }
      })()
      if (asGitlab) {
        try { parseReference(s) } catch (e) { throw /!|\/-\//.test(s) ? asGitlab : e }
      }
      // A GitLab link on a server not named like one: is it one glab is signed in to there?
      const known = isLink && /\/-\/(?:merge_requests|issues|work_items)\//.test(s) && !isGitlabHostIn(linkHost, []) ? await knownHosts(projectPath) : []
      // Anything shorter than a link is the project's: its forge decides.
      let project: Forge | null = null
      if (!isLink) {
        try { project = await forgeOf(projectPath) } catch { project = null }
      }
      const where = route(s, known, project, instance)
      if (where.to === 'gitlab') return readGitlab(projectPath, where.target)
      const parsed = parseReference(s)
      // A bare number is in the project's own repository, read from its remotes in the folder.
      const repo = parsed.kind === 'number' ? await repoOf(projectPath) : { owner: '', repo: '' }
      return readDetail(projectPath, targetOf(parsed, repo))
    },

    async ghOpenItems(projectPath) {
      const f = await forgeOf(projectPath)
      const { hostId, instance } = parseProjectPath(projectPath)
      const home = homeOf({ hostId, instance })
      if (f.provider === 'gitlab') {
        await checkedGitlab(projectPath, f.host)
        // The merge requests and the issues: one round trip.
        const [mrs, issues] = await runAll(home, glOpenArgvs(f).map(argv => ({ argv: glabBatch(argv), cap: 8 * 1024 * 1024 })), GH_TIMEOUT * 2)
        if (!ok(mrs!)) throw new Error(glabError(instance, f.host, mrs!.code, utf8Decode(mrs!.stderr), text(mrs!)))
        return parseGlOpenItems(f, text(mrs!), ok(issues!) ? text(issues!) : null, instance)
      }
      const r = await runPlain(home, GH_ENV, ghOpenArgv(f), { timeoutMs: GH_TIMEOUT })
      if (r.code !== 0) throw new Error(ghError(instance, r.code, r.stderr, r.stdout, { host: GITHUB_HOST, owner: f.owner, repo: f.repo, number: 0 }))
      return parseOpenItems(r.stdout, f, instance)
    },

    async ghRepo(projectPath) {
      try {
        const f = await forgeOf(projectPath)
        return { provider: f.provider, host: f.host, owner: f.owner, repo: f.repo }
      } catch (e) {
        // No known forge (or no repository at all) is an answer; a failed connection is not.
        if (messageOf(e).startsWith(NO_FORGE) || messageOf(e).startsWith('This project\'s repository is on')) return null
        throw e
      }
    },

    async ghRuns(projectPath, branch, count) {
      const f = await releaseForge(projectPath)
      const home = homeOf(parseProjectPath(projectPath))
      if (f.provider === 'gitlab') {
        await checkedGitlab(projectPath, f.host)
        const r = await runPlain(home, GLAB_ENV, glr.pipelinesArgv(f, count, branch), { timeoutMs: GH_TIMEOUT })
        if (r.code !== 0) throw new Error(glr.readFailure(home.instance, f.host, 'pipelines', r.code, r.stderr, r.stdout))
        return glr.runsFromJson(f, JSON.parse(r.stdout), false)
      }
      const r = await runPlain(home, GH_ENV, runsArgv(f, count, branch), { timeoutMs: GH_TIMEOUT })
      if (r.code !== 0) throw new Error(readFailure(home.instance, 'workflow runs', r.code, r.stderr, r.stdout))
      return parseRuns(r.stdout)
    },

    async ghReleases(projectPath, count) {
      const f = await releaseForge(projectPath)
      const { hostId, instance } = parseProjectPath(projectPath)
      const home = homeOf({ hostId, instance })
      if (f.provider === 'gitlab') {
        await checkedGitlab(projectPath, f.host)
        // The releases, recent pipelines and recent tag pipelines: one round trip.
        const [list, recent, tags] = await runAll(home, glr.releasesArgvs(f, Math.min(count, glr.MAX_RELEASES)).map((argv, i) => (
          { argv: glabBatch(argv), cap: i === 0 ? 16 * 1024 * 1024 : 8 * 1024 * 1024 }
        )), GH_TIMEOUT * 2)
        if (!ok(list!)) throw new Error(glr.readFailure(instance, f.host, `project ${fullPath(f)}`, list!.code, utf8Decode(list!.stderr), text(list!)))
        // A project without CI/CD (or one whose pipelines the account may not see) still lists its releases.
        const read = glr.parseGitlabReleases(f, text(list!), ok(recent!) ? text(recent!) : null, ok(tags!) ? text(tags!) : null, instance)
        return { provider: 'gitlab', host: f.host, owner: f.owner, repo: f.repo, ...read }
      }
      const repo = { owner: f.owner, repo: f.repo }
      // The releases and the recent runs: one round trip.
      const [list, runs] = await runAll(home, [
        { argv: ghBatch(releasesArgv(repo, Math.min(count, MAX_RELEASES))), cap: 16 * 1024 * 1024 },
        { argv: ghBatch(runsArgv(repo, RECENT_RUNS)), cap: 8 * 1024 * 1024 },
      ], GH_TIMEOUT * 2)
      if (!ok(list!)) throw new Error(readFailure(instance, `repository ${repo.owner}/${repo.repo}`, list!.code, utf8Decode(list!.stderr), text(list!)))
      return {
        provider: 'github', host: GITHUB_HOST, owner: repo.owner, repo: repo.repo,
        releases: parseReleases(text(list!), instance),
        // A repository without Actions (or one gh may not read them in) still lists its releases.
        runs: ok(runs!) ? parseRuns(text(runs!)) : [],
      }
    },

    async ghTagRun(projectPath, tag) {
      return readRun(projectPath, { tag })
    },

    async ghRun(projectPath, id) {
      const d = await readRun(projectPath, { id })
      if (!d) throw new Error(`There is no run ${id}.`)
      return d
    },

    async ghRunAction(projectPath, id, action) {
      const f = await releaseForge(projectPath)
      if (f.provider === 'gitlab') {
        await checkedGitlab(projectPath, f.host)
        let ref: string | null = null
        if (action === 'rerun') {
          // A new pipeline for the same branch or tag: its ref first.
          const { r, instance } = await glab(projectPath, glr.pipelineArgv(f, id))
          if (r.code !== 0) throw new Error(glr.readFailure(instance, f.host, `pipeline ${id}`, r.code, r.stderr, r.stdout))
          ref = glr.parsePipelineRef(r.stdout, instance)
        }
        const { r, instance } = await glab(projectPath, glr.runActionArgv(f, id, action, ref))
        if (r.code !== 0) throw new Error(glr.actionFailure(instance, f.host, id, action, r.code, r.stderr, r.stdout))
        return
      }
      const argv = runActionArgv({ owner: f.owner, repo: f.repo }, id, action)
      const { hostId, instance } = parseProjectPath(projectPath)
      const r = await runPlain(homeOf({ hostId, instance }), GH_ENV, argv, { timeoutMs: GH_TIMEOUT })
      if (r.code !== 0) throw new Error(actionFailure(instance, id, action, r.code, r.stderr, r.stdout))
    },

    async ghMerge(projectPath, ref, method, headSha) {
      if (providerOf(ref) === 'gitlab') {
        const t = glTargetOfRef(ref)
        if (ref.kind !== 'pr') throw new Error('Only merge requests can be merged; that is an issue.')
        const argv = glMergeArgv(t, method, headSha)
        await checkedGitlab(projectPath, t.forge.host)
        const { r, instance } = await glab(projectPath, argv)
        if (r.code !== 0) throw new Error(glMergeFailure(instance, t, r.code, r.stdout, r.stderr))
        return
      }
      const t = targetOfRef(ref)
      if (ref.kind !== 'pr') throw new Error('Only a pull request can be merged.')
      const argv = ghMergeArgv(t, method, headSha)
      const { hostId, instance } = parseProjectPath(projectPath)
      const r = await runPlain(homeOf({ hostId, instance }), GH_ENV, argv, { timeoutMs: GH_TIMEOUT })
      if (r.code !== 0) throw new Error(mergeFailure(instance, t, r.code, r.stdout, r.stderr))
    },

    async ghJob(projectPath, url) {
      const { hostId, instance } = parseProjectPath(projectPath)
      const home = homeOf({ hostId, instance })
      if (isGlJobUrl(url)) {
        const t = parseGlJobUrl(url)
        await checkedGitlab(projectPath, t.forge.host)
        // The job and its log so far (GitLab has it while the job runs): one round trip.
        const [jobArgv, traceArgv] = glJobArgvs(t)
        const [meta, trace] = await runAll(home, [{ argv: glabBatch(jobArgv), cap: 4 * 1024 * 1024 }, { argv: glabBatch(traceArgv), cap: LOG_CAP }], GH_TIMEOUT * 2)
        if (!ok(meta!)) throw new Error(glJobFailure(instance, t.forge.host, t.job, meta!.code, utf8Decode(meta!.stderr), text(meta!)))
        let v: unknown
        try { v = JSON.parse(text(meta!)) } catch { throw new Error(`The GitLab CLI in ${instance} answered with something unexpected.`) }
        const job = glJobFromJson(v, url)
        // Not started (queued, or a manual job nobody ran): there is no log yet.
        if (job.startedAt === null) return job
        // A capped log ends glab with a broken pipe; what came is still the log.
        if (ok(trace!) || trace!.truncated) {
          job.steps = splitTrace(text(trace!), job.state)
          job.logReady = true
          job.logTruncated = trace!.truncated
        } else {
          job.logError = glabError(instance, t.forge.host, trace!.code, utf8Decode(trace!.stderr), text(trace!))
        }
        return job
      }
      const t = parseJobUrl(url)
      const logCmd = (escapes: boolean): BatchCmd => ({ argv: ghBatch(ghJobLogArgv(t, escapes)), cap: LOG_CAP })
      // The job and, once it finished, its log: one round trip.
      const [meta, first] = await runAll(home, [{ argv: ghBatch(ghJobArgv(t)), cap: 4 * 1024 * 1024 }, logCmd(true)], GH_TIMEOUT * 2)
      if (!ok(meta!)) throw new Error(jobFailure(instance, t, meta!.code, utf8Decode(meta!.stderr), text(meta!)))
      let v: unknown
      try { v = JSON.parse(text(meta!)) } catch { throw new Error(`The GitHub CLI in ${instance} answered with something unexpected.`) }
      const job = jobFromJson(v)
      if (!job.url) job.url = url.trim()
      if ((v as { status?: unknown } | null)?.status !== 'completed') return job
      let log = first!
      if (!ok(log) && !log.truncated && unknownFlag(utf8Decode(log.stderr), text(log))) {
        [log] = await runAll(home, [logCmd(false)], GH_TIMEOUT * 2) as [Output]
      }
      // A capped log ends gh with a broken pipe; what came is still the log.
      if (ok(log) || log.truncated) {
        splitLog(text(log), job.steps)
        job.logReady = true
        job.logTruncated = log.truncated
      } else {
        job.logError = log.code === JOB_RUNNING && !utf8Decode(log.stderr).trim()
          ? 'The log is not ready yet. Try again in a moment.'
          : jobLogFailure(instance, log.code, utf8Decode(log.stderr), text(log))
      }
      return job
    },

    async ghPrCreate(projectPath, base) {
      const p = placeOf(projectPath)
      if (base !== null) safeRef(base)
      // GitHub or GitLab, from the remotes (read once per project): a project on neither is GitHub's
      // path, which words what went wrong.
      const forge = await forgeOf(projectPath).catch(() => null)
      if (forge?.provider === 'gitlab') {
        // As the desktop does for a remote project: git reads the branch and its commits in the folder,
        // then the REST API is told the rest (title and description from the commits, as `--fill` would).
        const detailsArgv = glMrDetailsArgv(forge, base)
        await checkedGitlab(projectPath, forge.host)
        const read = await runPlain(p, [...GLAB_ENV, ...GIT_ENV], detailsArgv, { timeoutMs: GH_TIMEOUT })
        if (read.code !== 0) throw new Error(mrDetailsFailure(p.instance, read.code, read.stderr))
        const details = parseMrDetails(read.stdout, base)
        const { r } = await glab(projectPath, glMrPostArgv(forge, details))
        let target: GlTarget | null = null
        const iid = r.code === 0 ? postedIid(r.stdout) : null
        if (iid !== null) target = { forge, iid, kind: 'mr' }
        else {
          const said = `${r.stdout}\n${r.stderr}`
          if (r.code !== 0 && !said.toLowerCase().includes('already exists')) {
            throw new Error(mrPostFailure(p.instance, forge.host, details.branch, r.code, r.stderr, r.stdout))
          }
          target = createdMr(said, forge, await knownHosts(projectPath))
          if (!target) {
            const detail = tidyOutput(said)
            throw new Error(`The GitLab CLI did not say where the merge request is.${detail ? `\n${detail}` : ''}`)
          }
        }
        try {
          return await readGitlab(projectPath, target)
        } catch (e) {
          throw new Error(`Opened ${targetUrl(target)}, but could not read it back: ${messageOf(e)}`)
        }
      }
      const argv = ghPrCreateArgv(base)
      // gh in the project folder, through the login shell (it may need the profile, and git hooks may run).
      const r = await exec(p, true, [...GH_ENV, ...GIT_ENV], argv, { timeoutMs: 90_000 })
      const said = `${r.stdout}\n${r.stderr}`
      let target: GhTarget | null
      if (r.code === 0) target = createdTarget(r.stdout)
      else if (said.includes('already exists')) target = createdTarget(said)
      else throw new Error(prCreateFailure(p.instance, base, r.code, r.stderr, r.stdout))
      if (!target) {
        const detail = tidyOutput(said.split('\n').filter(l => !l.startsWith('MANGO-BRANCH:')).join('\n'))
        throw new Error(`The GitHub CLI did not say where the pull request is.${detail ? `\n${detail}` : ''}`)
      }
      const link = `https://${target.host}/${target.owner}/${target.repo}/pull/${target.number}`
      if (target.host !== GITHUB_HOST) throw new Error(`Opened ${link}, but the phone reads only github.com. Open it there.`)
      try {
        return await readDetail(projectPath, target)
      } catch (e) {
        throw new Error(`Opened ${link}, but could not read it back: ${messageOf(e)}`)
      }
    },

    spawnFor(agent, projectPath): SpawnFn {
      return async (args, h, vars) => {
        const p = placeOf(projectPath)
        const program = binaryFor(agent)
        const runId = newId()
        // The instance root stands for the agent's home (questions that need no project).
        const argv = spawnLine(p.env, p.instance, p.dir === '/' ? '' : p.dir, vars, runId, program, args)
        return (await follow(p, runId, program, argv, h)).transport
      }
    },

    chatRuns: chatRunsOf(deps.chatRun === undefined ? chatRunCode : deps.chatRun),

    reconnectNow() {
      for (const run of [...runs]) {
        if (run.settled) runs.delete(run)
        else run.reconnectNow()
      }
    },

    watchConnections(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },

    async reset(env) {
      runCache.clear()
      const list = env ? [env] : [...used.values()]
      // Runs whose channels this closes attach again right away, not after a backoff.
      quickUntil = now() + 5000
      await Promise.all(list.map(e => ssh.disconnect(e.endpoint).catch(() => {})))
    },
  }
  return backend
}

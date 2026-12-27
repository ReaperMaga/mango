import { setRaw } from '@/api/lore'
import type {
  LoreBranch, LoreChange, LoreDiff, LoreEntry, LoreFile, LoreFolder, LoreHistory, LorePeople, LorePerson, LoreRecent, LoreRepo, LoreRepoDetail, LoreRepos,
  LoreRevision, LoreRevisionDetail,
} from '@/api/types'
import { lineChanges } from '~/utils/lineDiff'

/**
 * What is in the simulated Lore server: a game with maps and models, a handbook, a tool with a dot in its name and an
 * empty repository, made from a list of changes, so that files, history, diffs and people always agree. The answers are
 * those of "Looking into the repositories" in docs/development/mango-cloud.md. The words for `?mock=` are in `server.ts`.
 */
const MIN = 60_000
const HOUR = 60 * MIN
const DAY = 24 * HOUR
const PAGE = 30
/** The server counts 500; here it is less, so that "the newest only" shows. */
const COUNTED = 50

/** Text, a picture drawn here, or so many bytes nobody can read. */
type Content = string | { picture: [string, string] } | { bytes: number }
interface Item { content: Content; last: Rev; kind: 'file' | 'link'; executable: boolean }
interface Rev extends LoreRevision { parents: string[]; changes: LoreChange[]; tree: Map<string, Item> }
interface Repo { id: string; name: string; description: string; createdAt: number; createdBy: LorePerson; branches: { id: string; name: string; createdAt: number; by: LorePerson; tip: Rev | null }[]; revs: Map<string, Rev> }

const hex = (text: string, length: number) => {
  let out = ''
  for (let round = 0; out.length < length; round++) {
    let h = 2166136261 ^ round
    for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
    out += (h >>> 0).toString(16).padStart(8, '0')
  }
  return out.slice(0, length)
}

const ADA: LorePerson = { handle: 'ada', name: 'Ada Lovelace' }
const GRACE: LorePerson = { handle: 'grace', name: 'Grace Hopper' }
const LINUS: LorePerson = { handle: 'linus', name: 'Linus Pauling' }
/** Her account is gone; the server still knows whose handle it was. */
const EMMY: LorePerson = { handle: 'emmy', name: 'Emmy Noether' }
/** Nobody here ever had this one. */
const BOT: LorePerson = { handle: 'build-bot', name: null }

interface Step { by: LorePerson; ago: number; message: string; put?: Record<string, Content>; move?: Record<string, string>; copy?: Record<string, string>; drop?: string[]; merge?: Rev; /** Where `merge` left this branch. */ base?: Rev; link?: string[]; run?: string[] }

function repository(name: string, description: string, by: LorePerson, ago: number) {
  const now = Date.now()
  const repo: Repo = { id: hex(`repo ${name}`, 32), name, description, createdAt: now - ago, createdBy: by, branches: [], revs: new Map() }
  let made = 0
  const branch = (branchName: string, from: Rev | null, since = ago, who = by) => {
    const b = { id: hex(`${name} ${branchName}`, 32), name: branchName, createdAt: now - since, by: who, tip: from }
    repo.branches.push(b)
    return (s: Step): Rev => {
      const before = b.tip
      const tree = new Map(before?.tree ?? [])
      const changes: LoreChange[] = []
      const rev: Rev = {
        rev: hex(`${name} ${branchName} ${++made} ${s.message}`, 64), number: Math.max(before?.number ?? 0, s.merge?.number ?? 0) + 1, branch: b.id, message: s.message, at: now - s.ago, by: s.by, merge: !!s.merge,
        parents: [before?.rev, s.merge?.rev].filter(r => r !== undefined), changes, tree,
      }
      const put = (path: string, content: Content, action?: LoreChange['action'], from: string | null = null) => {
        const old = tree.get(path)
        changes.push({ path, from, action: action ?? (old ? 'modify' : 'add'), kind: s.link?.includes(path) ? 'link' : 'file' })
        tree.set(path, { content, last: rev, kind: s.link?.includes(path) ? 'link' : old?.kind ?? 'file', executable: s.run?.includes(path) ?? old?.executable ?? false })
      }
      if (s.merge) for (const [path, item] of s.merge.tree) if (s.base?.tree.get(path)?.content !== item.content) put(path, item.content)
      for (const [from, to] of Object.entries(s.move ?? {})) { put(to, tree.get(from)!.content, 'move', from); tree.delete(from) }
      for (const [from, to] of Object.entries(s.copy ?? {})) put(to, tree.get(from)!.content, 'copy', from)
      for (const path of s.drop ?? []) { tree.delete(path); changes.push({ path, from: null, action: 'delete', kind: 'file' }) }
      for (const [path, content] of Object.entries(s.put ?? {})) put(path, content)
      changes.sort((x, y) => (x.path < y.path ? -1 : 1))
      repo.revs.set(rev.rev, rev)
      b.tip = rev
      return rev
    }
  }
  return { repo, branch }
}

/* ---------- the game ---------- */

const README = `# Skyhold

A climbing game above the clouds. One storm, one tower, no way down.

![The tower in the evening](Docs/tower.png)

## Get started

1. Clone this repository. The models are large, so the first time takes a while.
2. Open \`Skyhold.uproject\` with Unreal Engine 5.6.
3. Read [how we work](Docs/how-we-work.md) before the first push.

\`\`\`bash
./Tools/build.sh --target Editor --config Development
\`\`\`

## Where things are

| Folder | What is in it |
| --- | --- |
| [Content](Content/) | Maps, models, materials and sounds |
| [Source](Source/) | The game's own C++ |
| [Tools](Tools/) | Scripts for the build machines |

- [x] Wind pushes the climber
- [x] Ropes hold
- [ ] Save games

![Build status](https://ci.example.com/skyhold/badge.svg)

<script>alert('never')</script>
`

const CLIMBER = (grip: string, extra = '') => `#include "Climber.h"
#include "Components/CapsuleComponent.h"
#include "Kismet/GameplayStatics.h"

AClimber::AClimber()
{
\tPrimaryActorTick.bCanEverTick = true;
\tGrip = ${grip};
}

void AClimber::Tick(float DeltaSeconds)
{
\tSuper::Tick(DeltaSeconds);
\tif (!bHanging)
\t{
\t\treturn;
\t}

\t// Hands tire faster in the wind.
\tconst float Wind = GetWindAt(GetActorLocation());
\tGrip = FMath::Max(0.0f, Grip - DeltaSeconds * (0.02f + Wind * 0.05f));
${extra}\tif (Grip <= 0.0f)
\t{
\t\tLetGo();
\t}
}

void AClimber::LetGo()
{
\tbHanging = false;
\tOnFell.Broadcast(this);
}
`
const CONFIG = (samples: number) => `[/Script/Engine.RendererSettings]
r.Shadow.Virtual.Enable=1
r.Lumen.HardwareRayTracing=1
r.AntiAliasingMethod=4
r.TSR.History.SampleCount=${samples}

[/Script/EngineSettings.GameMapsSettings]
GameDefaultMap=/Game/Maps/Tower/L_Tower
EditorStartupMap=/Game/Maps/Tower/L_Tower
`
const HOW = `# How we work

- \`main\` always starts. If it doesn't, fixing it comes first.
- Large changes to a map get a branch of their own.
- Say in the message *what the player notices*, not which files you touched.

Lock a map before you open it: two people can't merge one. See the [README](../README.md) for the first steps, and [the names of assets](naming.md).
`
const NAMING = `# Names of assets

| Kind | Starts with | Example |
| --- | --- | --- |
| Map | \`L_\` | \`L_Tower\` |
| Static mesh | \`SM_\` | \`SM_Rock_014\` |
| Texture | \`T_\` | \`T_Cloud_D\` |
| Sound | \`S_\` | \`S_Wind_Loop\` |
`

function skyhold(): Repo {
  const { repo, branch } = repository('games/skyhold', 'The climbing game: maps, models and code', ADA, 210 * DAY)
  const main = branch('main', null)
  const bytes = (n: number): Content => ({ bytes: n })
  const rocks = Object.fromEntries(Array.from({ length: 420 }, (_, i) => [`Content/Environment/Rocks/SM_Rock_${String(i + 1).padStart(3, '0')}.uasset`, bytes(380_000 + (i * 7919) % 900_000)]))
  main({ by: ADA, ago: 210 * DAY, message: 'First version', put: {
    'README.md': '# Skyhold\n\nA climbing game above the clouds.\n', 'Skyhold.uproject': '{\n\t"FileVersion": 3,\n\t"EngineAssociation": "5.5",\n\t"Modules": [{ "Name": "Skyhold", "Type": "Runtime" }]\n}\n',
    'Config/DefaultEngine.ini': CONFIG(8), 'Source/Skyhold/Climber.cpp': CLIMBER('1.0f'), 'Source/Skyhold/Climber.h': '#pragma once\n\n#include "GameFramework/Character.h"\n#include "Climber.generated.h"\n',
    'Content/Maps/L_Test.umap': bytes(8_400_000), '.loreignore': 'Binaries/\nIntermediate/\nSaved/\nDerivedDataCache/\n',
  } })
  main({ by: EMMY, ago: 188 * DAY, message: 'Add the rock library\n\n420 rocks, scanned in the quarry. They share one material, so placing many of them is cheap.', put: { ...rocks, 'Content/Environment/M_Rock.uasset': bytes(212_000) } })
  main({ by: EMMY, ago: 171 * DAY, message: 'Move the first map to its own folder and name it after the tower', move: { 'Content/Maps/L_Test.umap': 'Content/Maps/Tower/L_Tower.umap' } })
  main({ by: LINUS, ago: 160 * DAY, message: 'Record wind and rope sounds', put: { 'Content/Audio/S_Wind_Loop.wav': bytes(24_800_000), 'Content/Audio/S_Rope_Creak_01.wav': bytes(1_900_000), 'Content/Audio/S_Rope_Creak_02.wav': bytes(2_100_000) } })
  main({ by: GRACE, ago: 151 * DAY, message: 'Build on the build machines', put: { 'Tools/build.sh': '#!/usr/bin/env bash\nset -euo pipefail\n\ntarget="${1:-Editor}"\n"$UE_ROOT/Engine/Build/BatchFiles/RunUAT.sh" BuildCookRun -project="$PWD/Skyhold.uproject" -target="$target"\n', 'Tools/nightly.yml': 'at: "02:00"\nruns-on: build-box\nsteps:\n  - ./Tools/build.sh Game\n' }, run: ['Tools/build.sh'] })
  for (let i = 0; i < 46; i++) {
    main({ by: i % 3 ? BOT : i % 2 ? GRACE : ADA, ago: (140 - i * 2.6) * DAY, message: i % 3 ? `Nightly: bake lighting for L_Tower (${i + 1})` : ['Move the ledges closer together', 'Fix the climber falling through the first platform', 'Make clouds cheaper to draw', 'Lower the volume of the wind indoors'][i % 4]!, put: { [i % 3 ? 'Content/Maps/Tower/L_Tower_BuiltData.uasset' : 'Content/Maps/Tower/L_Tower.umap']: bytes(41_000_000 + i * 310_000) } })
  }
  main({ by: ADA, ago: 19 * DAY, message: 'Write down how we work', put: { 'Docs/how-we-work.md': HOW, 'Docs/naming.md': NAMING, 'Docs/tower.png': { picture: ['#f3a65a', '#3a4a7a'] }, 'README.md': README } })
  const fork = main({ by: GRACE, ago: 12 * DAY, message: 'Update to Unreal Engine 5.6', put: { 'Skyhold.uproject': '{\n\t"FileVersion": 3,\n\t"EngineAssociation": "5.6",\n\t"Modules": [{ "Name": "Skyhold", "Type": "Runtime" }]\n}\n' } })
  const storm = branch('feature/storm-at-the-top', fork, 11 * DAY, LINUS)
  storm({ by: LINUS, ago: 10 * DAY, message: 'Try lightning', put: { 'Content/Weather/BP_Storm.uasset': bytes(1_240_000), 'Content/Weather/T_Lightning_D.uasset': bytes(5_600_000) } })
  const ready = storm({ by: LINUS, ago: 4 * DAY, message: 'Let the storm push the climber', put: { 'Source/Skyhold/Climber.cpp': CLIMBER('1.0f', '\tif (Wind > 0.8f)\n\t{\n\t\tAddMovementInput(GetWindDirection(), Wind);\n\t}\n'), 'Source/Skyhold/Weather/Storm.cpp': '#include "Storm.h"\n\nvoid AStorm::Strike(const FVector& Where)\n{\n\tUGameplayStatics::PlaySoundAtLocation(this, Thunder, Where);\n}\n' } })
  main({ by: ADA, ago: 6 * DAY, message: 'Remove the ledges nobody reaches', drop: ['Content/Environment/Rocks/SM_Rock_007.uasset', 'Content/Environment/Rocks/SM_Rock_113.uasset'], put: { 'Content/Maps/Tower/L_Tower.umap': bytes(55_600_000) } })
  main({ by: LINUS, ago: 3 * DAY + 2 * HOUR, message: 'Merge feature/storm-at-the-top', merge: ready, base: fork })
  main({ by: ADA, ago: 30 * HOUR, message: 'Give tired hands a warning before they let go, so that a fall never comes as a surprise to somebody who was looking at the horizon instead of at their hands\n\nThe screen edges darken from 25% grip on. The sound follows with the next change.', put: { 'Source/Skyhold/Climber.cpp': CLIMBER('1.2f', '\tif (Wind > 0.8f)\n\t{\n\t\tAddMovementInput(GetWindDirection(), Wind);\n\t}\n\tif (Grip < 0.25f)\n\t{\n\t\tOnTired.Broadcast(Grip);\n\t}\n'), 'Config/DefaultEngine.ini': CONFIG(16) } })
  main({ by: GRACE, ago: 5 * HOUR, message: 'Keep the dialogue in one table', put: { 'Content/Data/dialogue.json': `{"language":"en","lines":[${Array.from({ length: 900 }, (_, i) => `{"id":"tower.${i}","who":"keeper","text":"The wind never sleeps up here, climber number ${i}."}`).join(',')}]}`, 'Content/Data/readings.csv': `time,wind,grip\n${Array.from({ length: 42_000 }, (_, i) => `${i},${(i * 37 % 100) / 100},${(i * 53 % 100) / 100}`).join('\n')}\n` } })
  main({ by: ADA, ago: 22 * MIN, message: 'Move the rope sounds next to the rope, copy the tower map for the demo', move: { 'Content/Audio/S_Rope_Creak_01.wav': 'Content/Props/Rope/S_Rope_Creak_01.wav', 'Content/Audio/S_Rope_Creak_02.wav': 'Content/Props/Rope/S_Rope_Creak_02.wav' }, copy: { 'Content/Maps/Tower/L_Tower.umap': 'Content/Maps/Demo/L_Demo.umap' }, put: { 'Content/Props/Rope/notes.txt': '', 'Content/Latest': '../Maps/Demo' }, link: ['Content/Latest'] })
  const old = branch('experiments/procedural-tower-generation-with-a-very-long-name', fork, 9 * DAY, EMMY)
  old({ by: EMMY, ago: 9 * DAY, message: '', put: { 'Tools/generate.py': 'import random\n\nfor floor in range(40):\n    print(floor, random.random())\n' } })
  return repo
}

function handbook(): Repo {
  const { repo, branch } = repository('handbook', 'How the studio works', GRACE, 80 * DAY)
  const main = branch('main', null)
  main({ by: GRACE, ago: 80 * DAY, message: 'Start the handbook', put: { 'README.md': '# Handbook\n\nWhat a new person needs in the first week.\n\n- [Your first day](first-day.md)\n- [Holidays](holidays.md)\n', 'first-day.md': '# Your first day\n\nAsk Grace for a key. Lunch is at one.\n', 'holidays.md': '# Holidays\n\nTell your team, then write it down.\n' } })
  main({ by: EMMY, ago: 52 * DAY, message: 'Explain sick days', put: { 'holidays.md': '# Holidays\n\nTell your team, then write it down.\n\n## Sick days\n\nStay in bed. A short message is enough.\n' } })
  main({ by: GRACE, ago: 26 * HOUR, message: 'Lunch is at half past twelve', put: { 'first-day.md': '# Your first day\n\nAsk Grace for a key. Lunch is at half past twelve.\n' } })
  return repo
}

function tool(): Repo {
  const { repo, branch } = repository('tools/asset.check', '', LINUS, 15 * DAY)
  branch('trunk', null)({ by: LINUS, ago: 15 * DAY, message: 'Check the names of assets', put: { 'check.py': 'import sys\n\nbad = [n for n in sys.argv[1:] if not n.startswith(("L_", "SM_", "T_", "S_"))]\nprint("\\n".join(bad))\nsys.exit(bool(bad))\n' } })
  return repo
}

/* ---------- answers ---------- */

const pictures = new Map<string, string>()
/** An evening sky with a tower, drawn here: nothing is fetched. */
function picture([sky, ground]: [string, string]): string {
  const known = pictures.get(sky)
  if (known) return known
  const canvas = document.createElement('canvas')
  canvas.width = 960
  canvas.height = 420
  const c = canvas.getContext('2d')!
  const fade = c.createLinearGradient(0, 0, 0, 420)
  fade.addColorStop(0, ground)
  fade.addColorStop(1, sky)
  c.fillStyle = fade
  c.fillRect(0, 0, 960, 420)
  c.fillStyle = 'rgb(255 255 255 / 0.25)'
  for (let i = 0; i < 9; i++) { c.beginPath(); c.ellipse(60 + i * 118, 330 + (i % 3) * 26, 130, 34, 0, 0, 7); c.fill() }
  c.fillStyle = '#1d2136'
  c.beginPath(); c.moveTo(430, 420); c.lineTo(456, 96); c.lineTo(480, 60); c.lineTo(504, 96); c.lineTo(530, 420); c.fill()
  const url = canvas.toDataURL('image/png')
  pictures.set(sky, url)
  return url
}
const sizeOf = (c: Content) => (typeof c === 'string' ? new TextEncoder().encode(c).length : 'bytes' in c ? c.bytes : 148_000)
const kindOf = (c: Content): LoreFile['kind'] => (typeof c === 'string' ? (sizeOf(c) > 1024 * 1024 ? 'large' : 'text') : 'bytes' in c ? 'binary' : 'image')
const plain = (r: Rev): LoreRevision => ({ rev: r.rev, number: r.number, branch: r.branch, message: r.message, at: r.at, by: r.by, merge: r.merge })

function unified(before: string, after: string): Pick<LoreDiff, 'added' | 'removed' | 'text'> {
  const lines = (s: string) => (s ? s.replace(/\n$/, '').split('\n') : [])
  const [a, b] = [lines(before), lines(after)]
  let [added, removed, text] = [0, 0, '']
  let shift = 0
  for (const c of lineChanges(a, b)) {
    const from = Math.max(1, c.start - 3)
    const end = Math.min(b.length, c.start - 1 + c.count + 3)
    const [head, tail] = [b.slice(from - 1, c.start - 1), b.slice(c.start - 1 + c.count, end)]
    text += `@@ -${from - shift},${head.length + c.old.length + tail.length} +${from},${head.length + c.count + tail.length} @@\n`
    text += [...head.map(l => ` ${l}`), ...c.old.map(l => `-${l}`), ...b.slice(c.start - 1, c.start - 1 + c.count).map(l => `+${l}`), ...tail.map(l => ` ${l}`)].join('\n') + '\n'
    added += c.count
    removed += c.old.length
    shift += c.count - c.old.length
  }
  return { added, removed, text }
}

/** `refuse` throws the server's error. */
export function createMockLore(o: { has: (flag: string) => boolean; running: () => boolean; refuse: (status: number, code: string, message: string) => never }) {
  let made: Repo[] | null = null
  const repos = () => (made ??= o.has('lore-none') ? [] : [skyhold(), handbook(), tool(), repository('sandbox', 'Try things here', ADA, 2 * DAY).repo])

  const main = (r: Repo) => r.branches[0] ?? null
  const look = (r: Repo): LoreRepo => {
    const newest = r.branches.map(b => b.tip).filter(t => t !== null).sort((a, b) => b.at - a.at)[0]
    return { id: r.id, name: r.name, description: r.description, createdAt: r.createdAt, createdBy: r.createdBy, defaultBranch: main(r)?.name ?? 'main', latest: newest ? plain(newest) : null }
  }
  function walk(r: Repo, from: Rev): Rev[] {
    const [seen, open] = [new Set<string>(), [from.rev]]
    while (open.length) {
      const rev = open.pop()!
      if (seen.has(rev)) continue
      seen.add(rev)
      open.push(...r.revs.get(rev)!.parents)
    }
    return [...seen].map(x => r.revs.get(x)!).sort((a, b) => b.at - a.at)
  }

  function answer(path: string): unknown {
    if (!o.running()) o.refuse(503, 'lore_off', 'The Lore server is not running.')
    const url = new URL(path, 'http://mock.invalid')
    const parts = url.pathname.split('/').slice(4).map(decodeURIComponent)
    const q = url.searchParams
    if (!parts.length) {
      const recent: LoreRecent[] = repos().flatMap(r => r.branches.flatMap(b => (b.tip ? walk(r, b.tip).filter(x => x.branch === b.id).map(x => ({ repo: { id: r.id, name: r.name }, branch: { id: b.id, name: b.name }, revision: plain(x) })) : [])))
      return { repos: repos().map(look).sort((a, b) => (b.latest?.at ?? 0) - (a.latest?.at ?? 0)), recent: recent.sort((a, b) => b.revision.at - a.revision.at).slice(0, 20) } satisfies LoreRepos
    }
    const repo = repos().find(r => r.id === parts[0]) ?? o.refuse(404, 'no_repo', 'There is no such repository.')
    const [, what, wanted, sub] = parts
    if (!what) {
      const branches: LoreBranch[] = repo.branches.map((b, i) => ({ id: b.id, name: b.name, isDefault: !i, createdAt: b.createdAt, createdBy: b.by, latest: b.tip && plain(b.tip) }))
      return { ...look(repo), branches: [...branches.slice(0, 1), ...branches.slice(1).sort((a, b) => (b.latest?.at ?? 0) - (a.latest?.at ?? 0))] } satisfies LoreRepoDetail
    }
    if (o.has('lore-slow')) o.refuse(504, 'lore_slow', 'The Lore server took too long.')
    const revOf = (id: string) => repo.revs.get(id) ?? o.refuse(404, 'no_revision', 'There is no such revision.')
    const file = q.get('path') ?? ''

    if (what === 'revisions') {
      const rev = revOf(wanted ?? '')
      if (sub !== 'diff') return { ...plain(rev), parents: rev.parents, changes: rev.changes, more: false } satisfies LoreRevisionDetail
      const change = rev.changes.find(c => c.path === file) ?? o.refuse(404, 'no_file', 'This revision did not change that.')
      const old = change.action === 'add' ? undefined : repo.revs.get(rev.parents[0] ?? '')?.tree.get(change.from ?? file)?.content
      const is = rev.tree.get(file)?.content
      const kinds = [old, is].filter(c => c !== undefined).map(kindOf)
      const about = { path: file, from: change.from, added: 0, removed: 0, binary: kinds.some(k => k === 'binary' || k === 'image'), large: kinds.includes('large'), text: null }
      return (about.binary || about.large ? about : { ...about, ...unified((old ?? '') as string, (is ?? '') as string) }) satisfies LoreDiff
    }

    const branch = q.get('branch') ? repo.branches.find(b => b.id === q.get('branch')) ?? o.refuse(404, 'no_branch', 'There is no such branch.') : main(repo)
    const rev = q.get('rev') ? revOf(q.get('rev')!) : branch?.tip ?? o.refuse(404, 'no_revision', 'Nothing has been pushed yet.')
    const inside = `${file}/`
    switch (what) {
      case 'tree': {
        const entries = new Map<string, LoreEntry>()
        for (const [at, item] of rev.tree) {
          if (file && !at.startsWith(inside)) continue
          const rest = file ? at.slice(inside.length) : at
          const [name, deeper] = [rest.split('/')[0]!, rest.includes('/')]
          const e = entries.get(name)
          if (!e) entries.set(name, { name, kind: deeper ? 'dir' : item.kind, size: sizeOf(item.content), executable: item.executable, last: plain(item.last) })
          else { e.size += sizeOf(item.content); if (item.last.at > e.last!.at) e.last = plain(item.last) }
        }
        if (file && !entries.size) o.refuse(404, 'no_file', 'There is no such folder.')
        return { rev: rev.rev, path: file, entries: [...entries.values()].sort((a, b) => Number(b.kind === 'dir') - Number(a.kind === 'dir') || a.name.localeCompare(b.name)), more: false } satisfies LoreFolder
      }
      case 'file': {
        const item = rev.tree.get(file) ?? o.refuse(404, 'no_file', 'There is no such file.')
        const kind = kindOf(item.content)
        return { rev: rev.rev, path: file, size: sizeOf(item.content), kind, text: kind === 'text' ? item.content as string : null, last: plain(item.last) } satisfies LoreFile
      }
      case 'history': {
        const all = walk(repo, rev).filter(r => !file || r.changes.some(c => [c.path, c.from].some(p => p === file || p?.startsWith(inside))))
        const start = q.get('before') ? all.findIndex(r => r.rev === q.get('before')) : 0
        return { revisions: all.slice(start, start + PAGE).map(plain), next: all[start + PAGE]?.rev ?? null } satisfies LoreHistory
      }
      case 'people': {
        const all = walk(repo, rev)
        const people = new Map<string, LorePeople['people'][number]>()
        for (const r of all.slice(0, COUNTED)) {
          const p = people.get(r.by.handle)
          if (p) p.revisions++
          else people.set(r.by.handle, { person: r.by, revisions: 1, lastAt: r.at })
        }
        return { people: [...people.values()].sort((a, b) => b.revisions - a.revisions), counted: Math.min(all.length, COUNTED), all: all.length <= COUNTED } satisfies LorePeople
      }
    }
    return o.refuse(404, 'not_found', 'There is nothing at this address.')
  }

  /* The browser asks for these itself, so they are given as addresses that hold the bytes. */
  setRaw((path) => {
    const url = new URL(path, 'http://mock.invalid')
    const item = repos().find(r => r.id === url.pathname.split('/')[4])?.revs.get(url.searchParams.get('rev') ?? '')?.tree.get(url.searchParams.get('path') ?? '')
    if (item && typeof item.content !== 'string' && 'picture' in item.content) return picture(item.content.picture)
    if (!url.searchParams.has('download')) return 'data:,'
    return `data:application/octet-stream,${typeof item?.content === 'string' && item.content.length < 100_000 ? encodeURIComponent(item.content) : 'simulated'}`
  })
  return answer
}

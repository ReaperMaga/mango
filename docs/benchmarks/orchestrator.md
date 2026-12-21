# Orchestrator baseline

The reference release is `4fd8f04` (v0.58.0). The two experiments below answer different questions.
Keep the release JSON files intact and write candidate results to separate files. Use a trusted Git
ref with its objects available locally. Both scripts load code from the selected version.

## Scheduling in simulated time

Run from the repository root with Node 24 or newer.

```sh
node scripts/benchmark-orchestrator.ts --source 4fd8f04 --compare docs/benchmarks/orchestrator-simulated-before.json
node scripts/benchmark-orchestrator.ts --source worktree --compare docs/benchmarks/orchestrator-simulated-before.json --out after.json
```

The first command should print `results identical`. To inspect one scenario, append
`--only review-fix --stdout`. The JSON goes to stdout and comparison messages go to stderr.
The benchmark runs the selected engine's `drive` with scripted replies, simulated services and
a seeded clock. No CLI agent, test command, GitHub service or real publication is involved.
The same task lists are supplied in the plan and in any requested split. A build or fix includes
a scripted test exit of zero within its duration. Prose alone never satisfies the simulated test gate.

| Workload | Turns | Review turns | Simulated test results | Wall seconds | Active seconds | Agent seconds |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Lead only | 13 | 6 | 4 | 1,795 | 1,795 | 2,095 |
| Four workers | 25 | 8 | 4 | 2,695 | 2,695 | 5,095 |
| Dependency heavy | 14 | 1 | 1 | 1,965 | 1,965 | 2,805 |
| Review and fixes | 16 | 7 | 3 | 1,645 | 1,645 | 2,545 |
| Early review | 12 | 2 | 2 | 1,905 | 1,895 | 2,255 |
| Managed delivery | 15 | 4 | 4 | 2,468 | 2,335 | 2,335 |

All six workloads reached a positive final check. Together they took **95 turns and 12,473 simulated
wall seconds**. Active seconds count time with at least one turn in progress. Agent seconds sum all
turns, including concurrent ones. Worker idle buckets describe what ran during each gap. They cannot
establish why a particular worker was unavailable. The test column includes historical checks.
Only current evidence counts toward verification.

Use `verifiedCompletionMs` for comparisons. It stays null for a failed gate, an unknown turn or a
diagnostic. Compare the same set of successful workloads with the same reviewers, rechecks, tasks,
checks and acceptance criteria. Inspect the detailed timelines and coverage before interpreting
a change. The script refuses mismatched simulation settings or a changed fixture hash. Keep
`mockJobOf` in sync with prompt changes. A change to the workloads needs a new version and baseline.

The three diagnostics reproduce release bugs. A Strict reviewer approves a major finding and it is
deferred. A negative completion check adds no work. Two successive checks add phases and the last
phase gets no final check. All three incorrectly finish as `done` on the release. They are excluded
from performance totals. No time savings or real model performance have been measured in this phase.

## Git operations on disposable repositories

```sh
node scripts/benchmark-worktrees.ts --source 4fd8f04 --repeats 7 --files 200 --out git-reference.json
pnpm coordinator:build
node scripts/benchmark-worktrees.ts --source worktree --repeats 7 --files 200 --out git-candidate.json
```

Use the same machine, Git and Node versions, workload size and repeat count. For a quick smoke test,
use `--scenarios preflight,shared-lead --repeats 1`. Each scenario runs once to warm up, then in
fresh repositories containing 200 synthetic source files and a README. Setup, assertions and cleanup
are outside the timer. The harness checks the resulting files and staged paths, including after a
refused conflict and a restart. The JSON includes medians and dispersion.

Release measurements on Windows with Git 2.53 and Node 26.13 are in
`orchestrator-git-before.json`. The table shows median wall time in milliseconds. Concurrent build
and test activity makes short timings particularly noisy. For example, the shared lead ranged from
1,039 to 4,754 ms in process. Run the reference again on an idle machine alongside any candidate
before drawing speed conclusions. The subprocess counts were stable across repeats.

| Scenario | In process | Desktop | Git calls | Repeated trees / total | Checkpoints | Desktop refreshes |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Preflight | 134 | 131 | 4 | 0 / 0 | 0 | 0 |
| Shared lead | 1,164 | 1,109 | 36 | 0 / 3 | 0 | 0 |
| Three disjoint workers | 8,245 | 9,547 | 295 | 15 / 31 | 15 | 6 |
| Dependent input | 5,576 | 6,030 | 201 | 9 / 21 | 10 | 4 |
| Conflict and resolution | 5,851 | 6,450 | 213 | 12 / 21 | 11 | 4 |
| Restart | 7,090 | 8,004 | 270 | 15 / 26 | 18 | 7 |

For three disjoint workers the in-process checkpoints took 7.4 ms in total at the median.
The desktop refresh proxy took 290.7 ms. Starting Node with the bundle and returning an invalid
identity error before Git ran took 41.9 ms per process at the median.

The in-process driver calls the workspace protocol directly and counts its synchronous Git subprocesses.
If the Git transport changes, update the counter before comparing. The desktop driver launches the
embedded coordinator with Node per operation. Its child Git processes are included in wall time but
are counted only on the in-process path. A repeated tree means equal successive `write-tree` results
in the same directory. It does not establish that a snapshot can safely be skipped.

Both paths include a proxy checkpoint cost for an atomic local file replacement. Desktop refreshes
use two timed Git reads after successful opens and integrations. These proxies exclude the real
database, remote synchronization, UI repaint and coordinator lock/history costs. Wall time also
includes scripted edits and staging. Rust IPC, SSH, engine checkpoints outside the workspace session
and overlapping future phases were not measured.

## Contracts and regression checks

```sh
pnpm exec tsc --noEmit -p scripts/tsconfig.benchmarks.json
node --test tests/runFacts.test.ts tests/runGraphContract.test.ts tests/orchestratorBenchmark.test.ts
```

Format 2 can carry an outcome, bounded attempt history, tool observation provenance and a CI wait
limit. Missing measurements are unknown. Attempt IDs are unique within a run. At 512 entries the
writer evicts the oldest closed interval first and marks the history partial. Invalid attempt history
is discarded as a unit. The reader rejects invalid gate data. CI waiting defaults to zero and is
capped at 30 minutes. This phase only defines the setting.

Scheduling still reads the run through `nextJob`. The display classifier in `runFacts.ts` does not
change its status or ownership. Graph IDs use tuples of saved identities. Topology, live facts,
layout and local viewport state are separate in `app/types/runGraph.ts`. Graph projections are
disposable and never persisted. The run-level view and execution changes belong to later phases.

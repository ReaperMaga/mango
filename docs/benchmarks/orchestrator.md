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

Results of the finished upgrade are in the [comparison](./orchestrator-comparison.md). Add `--set extra` for three
more workloads (overlapping files, early review, uneven tasks); compare that set only with itself.

The first command should print `results identical`. To inspect one scenario, append
`--only review-fix --stdout`. The JSON goes to stdout and comparison messages go to stderr.
The script writes files only with an explicit `--out`.
The benchmark runs the selected engine's `drive` with scripted replies, simulated services and
a seeded clock. No CLI agent, test command, GitHub service or real publication is involved.
The same task lists are supplied in the plan and in any requested split. A build or fix includes
a scripted test exit of zero within its duration. Prose alone never satisfies the simulated test gate.

Durations are fixed by job kind. The model covers scheduling and turn counts. It assigns no
additional cost to prompt length, a fresh versus resumed conversation, independent reproduction
by reviewers, saves or checkpoints. Integration costs a fixed 10 seconds. Test commands have no
individual runtime. Claims about context size, evidence reuse, duplicate checks avoided, actual
Git costs or provider latency require separate measurements.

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
diagnostic. When available, the selected source's `runOutcome` must also return `complete`.
The result is in `end.classified`. Release 4fd8f04 predates that classifier, so its replay uses
the release gates and reports `unavailable`. Comparisons against the original JSON show the
new field separately. Compare the same set of successful workloads with the same reviewers, rechecks, tasks,
checks and acceptance criteria. Inspect the detailed timelines and coverage before interpreting
a change. The script refuses mismatched simulation settings or a changed fixture hash. Keep
`mockJobOf` in sync with prompt changes. A change to the workloads needs a new version and baseline.

The three diagnostics reproduce release bugs. A Strict reviewer approves a major finding and it is
deferred. A negative completion check adds no work. Two successive checks add phases and the last
phase gets no final check. All three incorrectly finish as `done` on the release. They are excluded
from performance totals. They show no time savings and nothing about real models.

### Phase 5 turn comparison

The same six verified simulations took **90 turns and 12,169 simulated wall seconds** with
planning reuse enabled. That saves five assignment turns and 304 seconds (2.4%) against
`4fd8f04`. The lead-only workload was unchanged. Each of the other five saved one assignment.
Managed delivery also needed fewer service reads. All six kept the same reviewer coverage,
simulated test counts, completion checks and acceptance results.

The frozen replies still exercise the fallback wrap turn. Run `node --test tests/runTurnReuse.test.ts`
for paired two-phase simulations that also supply a sufficient final summary. Both keep eight
review turns and one completion check.

| Commit after each phase | Separate assignments and summary | Reused work | Turns saved |
| --- | ---: | ---: | ---: |
| On (default) | 27 | 25 | 2 assignments |
| Off | 27 | 24 | 2 assignments and the summary |

Automatic commits require the final wrap-up turn. Turn counts alone cannot establish a wall-time
improvement. The 25–40% target remains unproven. See the [recovery recheck record](./orchestrator-recovery.md)
for the scope of the integration tests.

### Assignment validation during live updates

Run `MANGO_ASSIGNMENT_BENCH=1 node --test tests/runAssignmentPerformance.test.ts` in a POSIX
shell to print timing samples. On PowerShell, set `$env:MANGO_ASSIGNMENT_BENCH = '1'` first.
The regression test separately counts file reads and checks invalidation after an in-place edit.
For the comparison, run the same fixture against the source from `e35e772` and the revised code.

| Phases | Files per earlier phase | nextJob before → after (ms) | Graph projection before → after (ms) |
| ---: | ---: | ---: | ---: |
| 12 | 150 | 4.405 → 0.076 | 10.219 → 1.848 |
| 12 | 400 | 11.060 → 0.059 | 23.665 → 1.611 |
| 15 | 150 | 5.234 → 0.058 | 12.047 → 1.678 |
| 15 | 400 | 14.323 → 0.073 | 34.771 → 1.523 |

These are local means over 30 calls after five warmups on Windows with Node 26.13.0.
The fixture uses eight tasks, an in-memory run and unchanged historical file lists. Cold indexing,
Vue rendering, Git, real model latency and overall completion time are outside this measurement.

## Git operations on disposable repositories

```sh
pnpm coordinator:build
node scripts/benchmark-worktrees.ts --compare 4fd8f04 --candidate worktree --repeats 7 --files 200 --out git-paired.json
```

Only use **paired results from one session** for timing comparisons. Run on an idle machine.
Standalone reports (`--source <ref>`) are useful for counts. For a quick smoke test, add
`--scenarios preflight,shared-lead --repeats 1 --checkpoint-sizes none`. Each side warms up once, then runs in
fresh repositories containing 200 synthetic source files and a README. Setup, assertions and cleanup
are outside the timer. The harness checks the resulting files and staged paths, including after a
refused conflict and a restart. Validation failures prevent timing comparisons and set a failing exit code.

Each round runs the reference and candidate twice, alternating ABBA and BAAB. The ratio divides
the candidate's geometric mean wall time by the reference's. The noise floor is the 90th percentile
of within-round variation between runs of the same code, with a minimum of 5%. A floor above 25%
or fewer than three usable rounds gives an inconclusive result. A speed change requires the entire
interquartile range beyond the floor and a two-sided sign test with p ≤ 0.05 (at least six rounds).
The JSON reports counts, their stability, validation, ratio spread and the reason for the verdict.

**The historical timings in `orchestrator-git-before.json` are unsuitable for comparison.**
Concurrent builds affected the original Windows run (Git 2.53, Node 26.13). Repeating the release
gave medians 13–45% lower for several scenarios without a code change. The following counts were stable.

| Scenario | Git calls | Repeated trees / total | Checkpoints | Desktop refreshes |
| --- | ---: | ---: | ---: | ---: |
| Preflight | 4 | 0 / 0 | 0 | 0 |
| Shared lead | 36 | 0 / 3 | 0 | 0 |
| Three disjoint workers | 295 | 15 / 31 | 15 | 6 |
| Dependent input | 201 | 9 / 21 | 10 | 4 |
| Conflict and resolution | 213 | 12 / 21 | 11 | 4 |
| Restart | 270 | 15 / 26 | 18 | 7 |

The in-process driver calls the workspace protocol directly and counts its synchronous Git subprocesses.
If the Git transport changes, update the counter before comparing. The desktop driver launches the
embedded coordinator with Node per operation. Its child Git processes are included in wall time but
are counted only on the in-process path. A repeated tree means equal successive `write-tree` results
in the same directory. It does not establish that a snapshot can safely be skipped.

The historical JSON used a file replacement as a checkpoint proxy. The current harness times
serialization and the coordinator's `SharedFolders.put` with locking, history copy and pruning
in a scratch home. It seeds the history to capacity before timing. The default synthetic run
is about 200 kB. Separate checkpoint trials cover 2 kB to 2 MB. Desktop checkpoints are counted
only. Desktop refreshes use two timed Git reads after successful opens and integrations.
Wall time also includes scripted edits and staging. SQLite, remote synchronization, UI repaint,
Rust IPC, SSH, tip and chat saves, engine checkpoints outside the workspace session and
overlapping future phases were not measured.

### Phase 1 calibration

The following command compared the release and the phase 1 working tree before any Git optimizations.

```sh
node scripts/benchmark-worktrees.ts --compare 4fd8f04 --candidate worktree --repeats 6 --scenarios preflight,shared-lead --modes in-process --checkpoint-sizes 200000 --checkpoint-puts 10 --out calibration.json
```

| Workload | Paired median ratio | Ratio p25–p75 | Noise floor | Verdict |
| --- | ---: | ---: | ---: | --- |
| Preflight | 1.009 | 0.995–1.018 | 5.0% | Unchanged |
| Shared lead | 0.987 | 0.972–0.994 | 5.0% | Unchanged |
| Coordinator checkpoint | 0.992 | 0.973–1.014 | 5.6% | Unchanged |

Both versions retained 40 history entries and had a median checkpoint time of 1.9 ms.
This calibration tests the comparison method. Future candidates need their own paired reference.

## Contracts and regression checks

```sh
pnpm exec tsc --noEmit -p scripts/tsconfig.benchmarks.json
node --test tests/runFacts.test.ts tests/runGraphContract.test.ts tests/orchestratorBenchmark.test.ts tests/worktreeBenchmark.test.ts
node --test tests/coordinator.test.ts tests/orchestrationEngine.test.ts
```

Format 2 can carry an outcome, bounded attempt history, tool observation provenance and a CI wait
limit. Missing measurements are unknown. A saved sequence reserves attempt IDs across eviction
and restart. A truncated record without a trustworthy sequence can still run, with new attempt
logging disabled. The writer limits history to 512 entries and 128 KiB, prioritizing live rows
and removing older intervals from the most represented phases first. Missing history is flagged.
The reader keeps runs with unfamiliar optional metadata, flags partial observations and discards
unusable proof. Invalid completion data in format 2 leaves a check due on continuation. Legacy
records with only a count keep their original scheduling and have no verified verdict.
CI waiting defaults to zero and is capped at 30 minutes. See the [guide](../guide/orchestrator.md) for its behavior.

Scheduling still reads the run through `nextJob`. The display classifier in `runFacts.ts` does not
change its status or ownership. A skipped phase counts as an exception in an ordinary run with
other completed work. An entirely skipped run stays unverified. Managed reviews require final
approval. Required publication and CI need evidence for the submitted commit. A saved CI success
never substitutes for the live audit. Graph IDs use tuples of saved identities. Topology, live facts,
layout and local viewport state are separate in `app/types/runGraph.ts`. Graph projections are
disposable and never persisted.

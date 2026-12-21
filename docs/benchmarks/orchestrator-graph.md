# Run graph integration check

Tested on Windows with Node 26.13, headless Chromium and the browser preview from `pnpm dev`. The inputs, project and agent calls were simulated. See the [run graph guide](../guide/orchestrator.md#run-graph).

## Execution and persistence

Two fresh browser contexts started equivalent local drafts with a single lead, Plan first off, commits off and the goal “Export accessible tables”. Pinia action counters ran from immediately before Start through 600 ms after completion. One context opened Graph during planning. The other stayed in the regular workspace.

| View | Phases | Chat jobs | Orchestrator persist requests | Outcome |
| --- | ---: | ---: | ---: | --- |
| Regular workspace | 4 | 7 | 38 | Complete |
| Graph | 4 | 7 | 38 | Complete |

Interactive inspection of a static parallel fixture left its serialized record unchanged and made zero Orchestrator persist requests. Counts measure requests to the store. Disk writes, real provider calls, native webviews and SSH traffic were outside this experiment. No speedup is inferred from these counts.

Run `node --test tests/runGraphReadOnly.test.ts` to compare prompts, serialized saves and the final record with and without projection and inspection during a deterministic mock run with a lead, worker and reviewer. The nine other cases freeze a run and compare scheduling, its serialized envelope and layout identity across a clock update. They cover parallel work, review, decisions, conflicts, failed, incomplete, interrupted, historical and large runs.

## Browser checks

The preview fixtures in `app/utils/mockRunGraph.ts` provide the snapshots. Use fresh preview contexts and set the sample start time relative to the test clock. Inspect archived fixtures with History → View. Leave fixtures in memory and never resume them.

- Dragging, zooming, Fit, Reset, phase expansion, Outline, search, previous and next match, active and blocked focus, ancestor, descendant and estimated critical path highlights all responded.
- A timestamp update preserved the viewport. With Follow enabled, replacing the same run’s parallel worker snapshot with its recheck snapshot brought the new active step into view. Manual zoom turned Follow off.
- Timing separated elapsed, active, summed agent and overlapping time. Selecting a measured step opened its inspector. The verification fixture showed “Reported only” for prose and “Observed success” for a recorded successful test exit.
- With two questions pending at 960 × 600, the second question’s answer field took focus inside the visible inbox. Both questions stayed pending. A conflict opened the selected worker’s one-file proposal. A separate mock run paused, received steering, resumed and completed. A resumed legacy run showed dispatch for planning, implementation, completion checking and summary writing. A simulated approval changed the planning node to waiting.
- Task, decision, review and lead chat links opened the corresponding existing views. Back restored the graph selection. The decision remained pending. A simulated environment path without a confirmed observation showed unknown freshness and no confirmed running task.
- Fit on the large archive showed a readable region at 80%. Fit whole run displayed 209 nodes at about 2.6% in the wide window. Outline listed 209 entries. Searching for “round-trip” restored 100% and opened the matching task.
- English, German and Russian at 1440 × 900 and 960 × 600 in both themes kept the selected node visible with no toolbar overflow. The legend occupied its own row. Tested reduced motion, search focus, arrow keys, Home, End, phase expansion and focus return from details. Native screen reader output and a connected remote driver remain untested.

## Browser timing experiment

Compared the phase 4 implementation at `d8f19c4` with the review fixes on the same Windows machine running Node 26.13 and headless Chromium 160.0.8195.19. Times are milliseconds, median / 90th percentile, measured with `performance.now()` through Vue’s next tick in `pnpm dev`. They include script and DOM patching. They exclude paint, disk persistence, network and model time.

| Work per update | 209 nodes before | 209 nodes after | 617 nodes before | 617 nodes after |
| --- | ---: | ---: | ---: | ---: |
| Project raw record | 2.2 / 2.7 | 2.2 / 2.4 | 6.8 / 7.2 | 6.4 / 7.5 |
| Change record at 100% | 7.4 / 7.8 | 2.4 / 2.6 | 41.3 / 42.2 | 6.7 / 7.3 |
| Change record with all nodes visible | 12.9 / 13.4 | 3.1 / 3.3 | 60.4 / 61.8 | 8.6 / 9.2 |
| Advance clock with all nodes visible | 14.1 / 15.6 | 1.0 / 1.1 | 60.0 / 60.9 | 2.4 / 3.9 |
| Pan with all nodes drawn | 6.1 / 6.4 | 0.7 / 2.1 | 18.3 / 19.6 | 6.1 / 6.9 |

To repeat, use the large preview fixture in a disposable browser context at 1440 × 900. Generate 12 and 36 phases (170 and 506 attempts), mark the snapshots running, clear archived and endedAt and set runningSince to updatedAt. Keep all phases expanded. For a matched comparison use the original fixture assignments in both builds, with no keys and each task after the first pair depending on the preceding two task IDs. No driver executed these performance snapshots. The corrected keyed assignments also measured 8.7 ms median for a record change with 617 nodes visible.

For each row discard three warm-ups and measure twelve updates. Project the raw record independently. For record changes increment the first attempt’s input tokens and the run timestamp. Fit the entire run for the last three rows. Advance the graph clock five seconds per tick and pan left four pixels per update. Each update waits for the DOM patch. The small raw projection p90 increase at 617 nodes is within the spread of these short samples. This experiment measures interaction cost only. It cannot establish an improvement in time to verified completion.

Run `node --test tests/runGraphProjection.test.ts` to check the reactive 617-node case without a timing threshold. It verifies that ticks skip structural reads and same-millisecond saves refresh usage while keeping unchanged card identities. The same file checks local dispatch, permission waits, stale remote clocks and planning failure across restart and retry.

## Checkout and evidence

Use the `feat/orchestrator-upgrade` worktree (locally `mango-orchestrator-upgrade`) for development and verification. The separate `main` checkout at `4fd8f04` received worker handoffs across several phases and lacks the shared graph contracts. Its 46 outstanding source, test and documentation files matched worker copies after line-ending normalization. They were left intact to preserve the handoff and any existing local work. Running that checkout does not exercise this branch.

Screenshots are local review evidence, excluded from the repository. The four original worker captures were matched by file hash and moved out of the documentation site. The original and updated review captures are together in the system temporary directory under `mango-graph-review-708508673f87`.

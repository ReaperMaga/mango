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
- Task, decision, review and lead chat links opened the corresponding existing views. Back restored the graph selection. The decision remained pending. A simulated environment path without a confirmed observation showed unknown freshness and no confirmed running task.
- Fit showed all 209 nodes of the large archive at about 2% zoom. Outline listed 209 entries. Search returned the matched task to readable size. Fit alone is too small to read individual labels on a run this wide.
- English, German and Russian at 1440 × 900 and 960 × 600 in both themes kept the selected node visible with no toolbar overflow. The legend occupied its own row. Tested reduced motion, search focus, arrow keys, Home, End, phase expansion and focus return from details. Native screen reader output and a connected remote driver remain untested.

Screenshots are local review evidence and are excluded from the repository.

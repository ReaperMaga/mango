# Orchestrator upgrade: before and after

Compares the upgrade with v0.58.0 (`4fd8f04`). The goal named 25 to 40% less time to verified completion as an
experiment. **That target was not reached in any measured workload.** The measured gain in simulated runs is 0 to 4%.
What changed most is whether a finished run can be trusted.

No real agent took part. Model speed, provider limits, prompt length and real GitHub are not in any number here.
The method is described in [the baseline](./orchestrator.md).

## Simulated runs

The same scripted replies, durations, tasks and acceptance criteria on both versions
(`orchestrator-simulated-before.json`, `orchestrator-simulated-after.json`). Every run reached a positive final check
and kept the same reviewers and review turns.

| Workload | Turns | Review turns | Seconds to verified completion | Change |
| --- | ---: | ---: | ---: | ---: |
| Lead only | 13 → 13 | 6 → 6 | 1,795 → 1,795 | 0.0% |
| Four workers | 25 → 24 | 8 → 8 | 2,695 → 2,635 | -2.2% |
| Dependency heavy | 14 → 13 | 1 → 1 | 1,965 → 1,905 | -3.1% |
| Review and fixes | 16 → 15 | 7 → 7 | 1,645 → 1,585 | -3.6% |
| Early review | 12 → 11 | 2 → 2 | 1,905 → 1,845 | -3.1% |
| Managed delivery | 15 → 14 | 4 → 4 | 2,468 → 2,407 | -2.5% |

The gain is one assignment turn saved when the approved plan already names valid tasks. It also brings the first
implementation turn forward by about a minute. A second set (`--set extra`) with overlapping files, early review and
uneven tasks shows 0.0%, -2.9% and -3.2%.

Three diagnostics reproduce bugs of the old version, where a run ended as done without its goal being verified:

| Diagnostic | v0.58.0 | Upgrade |
| --- | --- | --- |
| A Strict reviewer approves with an open major finding | Done in 5 turns, finding deferred | Finding fixed and rechecked, 7 turns |
| The completion check says no and adds no work | Done | Incomplete, waits for you |
| The last allowed check adds a phase nobody checks | Done | Incomplete, waits for you |

The first one now costs two more turns. That is the price of fixing the finding.

These runs had **Decide for me** (now **Keep going without me**) off. With it on, an incomplete run first goes back to the lead for the missing work
(`tests/runUnattended.test.ts`), which costs further turns.

## Git work

Both versions on the same real Git operations, in alternating order on fresh repositories of 200 files
(`orchestrator-git-after.json`, seven rounds). Times are medians in milliseconds.

| Workload | In an environment | Change | On the desktop | Change |
| --- | ---: | ---: | ---: | ---: |
| Look at a clean repository | 88 → 49 | -45.7% | 111 → 86 | -22.6% |
| Two lead turns in the shared folder | 1,025 → 910 | -10.9% | 1,002 → 891 | -9.9% |
| Three isolated workers | 8,223 → 5,844 | -25.2% | 8,477 → 6,428 | inconclusive (-24%) |
| Two dependent workers | 4,786 → 3,911 | -17.9% | 5,556 → 4,462 | inconclusive (-19.4%) |
| A conflict and its resolution | 5,016 → 3,766 | -24.5% | 5,590 → 4,312 | -22.5% |
| Recovery after a restart | 5,947 → 4,470 | -25.5% | 7,449 → 5,717 | -23.1% |

Ten of the twelve comparisons are faster beyond their noise. Two desktop ones are inconclusive: in one, runs of the same code
differed by up to 75%; in the other, only six of seven rounds agreed. Other work ran on the computer at the same time, which
the alternating order evens out only in part. Every result passed validation. The gain comes from fewer snapshots of
the checkout (one instead of four with three isolated workers) and fewer Git processes. Saving a run costs the same as before
up to 200 kB; at 2 MB the comparison is inconclusive.

This is a second or two per phase, next to agent turns that take minutes. It does not change the picture above.

## What was not measured

- **Reused checks.** A check that already passed on identical content is offered to the next job instead of being run
  again. The simulation gives test commands no duration of their own, so this saving is not in the table.
- **Fresh context and source-linked summaries** change prompt size, which the simulation does not price.
- **Real runs.** They spend model quota and need the owner's consent. Only they can answer the 25 to 40% question.

## Where the time still goes

- Reviews and the lead's turns run one after another, and they make up most of a small run.
- Work that is independent of a phase under review does not start until that review ends. In the overlap workload two
  workers wait 780 simulated seconds for it. Starting early was tried and left out: the checkout can hold uncommitted
  work, and a run that works today could then pause (`tests/runReviewOverlap.test.ts`).
- A managed run with commits and no reviewers looks at the checkout once more per phase to pin the built commit
  (`tests/runManagedRecovery.test.ts`). Simulated service calls take no time, so this cost is not in the table either.
- Before a push, the branch is read once more, so that a crash behind the push cannot push the same commit again.

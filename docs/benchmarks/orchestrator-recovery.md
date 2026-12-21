# Orchestrator recovery checks

This record covers the 47 findings carried into phase 6. The four-character suffixes identify the reports in the original review. Each reviewer should independently repeat the checks for their rows against the combined revision and explicitly recheck each finding they raised. Passing a regression test does not close a finding. Reviewers retain ownership.

The suite names below refer to `tests/<name>.test.ts` unless marked mobile. Use `node --test tests/runRecoveryLimits.test.ts` for one suite or `pnpm test` for all desktop suites. The tests use synthetic records, delayed drivers, simulated agents and temporary Git repositories.

## Completion, decisions and evidence

| Reviewer | Findings | Observable result | Suites |
| --- | --- | --- | --- |
| Iris | aenj | Damaged verdicts in both record versions keep consumed checks. Resume sends zero further checks. | runRecoveryLimits, runFacts |
| Sentinel | sgt5 | An entirely skipped run stays unverified. Mixed work with dormant tasks has exceptions. Skips in a managed run stay unverified. | runFacts, runRecoveryLimits |
| Atlas | 54c0 | Only an explicit numeric zero disables review. Malformed limits restore the default. | runRecoveryLimits |
| Atlas, Iris | awki, ptqn | At round five a rewrite requiring another review cannot consume a turn. A permitted documented exception remains possible. | runRecoveryLimits, orchestratorView |
| Sentinel | j560 | A recheck proposing phases records the limit and bounded, masked titles. It launches no extra phase. | runRecoveryLimits |
| Iris | lzdr, arn2, soth | Queued changes get localized guidance. Consent covers a potential summary turn. A failed last recheck retains its diagnostic without offering an unavailable retry. | orchestratorView, i18n, mobile/src/remote/teamOutcomes.test.ts |
| Atlas | emul, ak33 | Stop, stale reply, rejection and crash after possible dispatch consume one manual authorization. A missing provider or refused process start preserves unused consent. | runCompletionRecovery, runDriverBoundaries |
| Atlas, Iris | 3ulc, xih6 | Interrupted, orphaned and manual evidence cannot satisfy required tests. The command must match an automated criterion, including arguments, across reload. | runEvidenceRecovery, criterionEvidence, runInbox |
| Sentinel | z3dz | Numeric exits and explicit nonzero Claude Bash error envelopes are recognized. Background, timeout, interruption and stdout alone prove no pass. See limitation below. | claudeBackground, runInbox |
| Atlas | fg60 | History checks the repository, PR number and dedicated implementation branch against the phase. | runFacts, runEvidenceRecovery |

## Scheduling and delivery

| Reviewer | Findings | Observable result | Suites |
| --- | --- | --- | --- |
| Atlas | x3il | High-priority feedback during desktop autosave vetoes push, PR creation and merge. The environment also reads control and inbox after driver waits. | runDriverBoundaries, coordinator |
| Atlas | 6d04, qsq0 | Stop, pause, steering, reassignment, revoked approval and ownership changes veto a pending open or integration. The environment rejects a silent revision or owner change even with an empty inbox. Restart applies a valid patch once. | workspaceGuards, workerWorktrees, runDriverBoundaries |
| Atlas | jye6 | The no-review build pins its verified commit before sign-off. An unchanged rewrite can keep that commit. An unrelated commit after review stops delivery. | runManagedRecovery |
| Atlas | md82 | Two final managed additions stop before the first publication. The second waits. Resume buys zero turns. Revised requirements deliver both in order with and without reviewers. | runManagedRecovery |
| Atlas | zsht, 77zv | A second message during refresh drops obsolete work. Steering and reply repair stay read-only pending exact approval. | runRecoveryLimits, runManagedRecovery |
| Atlas | ac8s, wfsz, thr2 | Required checks and sign-off survive issue edits. A resumed split with provenance reads owner changes before dispatch. An explicit worker stage rejects empty assignments. | runIssueRecovery, runWorkflowSteering, runWorkflowStages, runRecoveryLimits |
| Sentinel | pbm5 | [Paired turn counts](./orchestrator.md#phase-5-turn-comparison) separate automatic commits on and off. Both variants retain eight review turns and one completion check. | runTurnReuse |

## Live graph

| Reviewer | Findings | Observable result | Suites |
| --- | --- | --- | --- |
| Iris | qzyv, mxyq, xkut | Quoted headers, prose and multiline fallback headings are masked before display, indexing and accessible naming. | runGraphWorkspacePrivacy, runGraphPrivacy, runCredentialDisclosure |
| Sentinel | qc5n, s9af, 6way, 2sa8 | Short prefixed values, separate database and package arguments, hyphenated and abbreviated credentials are masked. Ordinary feature descriptions remain readable. | runCredentialDisclosure, runGraphPrivacy |
| Iris | lnr3, v0up | Mid-phase approvals follow earlier work and precede the revised work in layout and dependencies. Later phases depend on current exits. | runGraphRecovery, runGraphLayout |
| Atlas | ramv, lxan | Cross-phase edges respect scheduling conflicts. Advisory review consumes only available reports. | runGraphRecovery |
| Iris, Atlas | s0k1, ge14, iww7 | Accepted repairs settle the original step. Replaced failures stay in history and leave blocked focus. Incomplete repairs remain unverified. | runGraphRecovery |
| Atlas | 8qhz, 8jcg | Collapsed groups show ongoing publication. Legacy dispatch and permission waits stay on their original job when a message arrives. | runGraphRecovery, runGraphProjection |
| Atlas, Tempo | 064j, 7wdk | A settled turn waiting for workspace collection loses running status before the next save, without a structural relayout. | runGraphProjection |
| Tempo | 41aw | Incomplete histories omit misleading stage and wait totals. Independently saved decision waits remain visible. | runTimings |
| Iris | 2kkw, y6ay | Timing traps keyboard focus and returns it on Escape. Search selects the intended replacement proposal in a collapsed phase. | runGraphNavigation, runGraphViewport, browser checks below |

## Combined verification

- `pnpm test` passed 1,552 tests and skipped the planner server test. The 50 targeted coordinator, driver and worktree tests passed. The frontend typecheck, application build, plugin checks and build, and coordinator checks and rebuild passed.
- Rust passed 626 tests with 39 ignored. The backend build and Windows target check passed. Mobile passed 547 tests with seven skipped, plus typechecking and the iOS Hermes export.
- The browser preview completed a five-phase mock run with a positive check. In Graph, searching the sample invoice run exposed the VAT finding, its reviewers and fix. At 960 × 600, 39 forward and three backward Tab presses stayed inside Timing. Escape returned focus to its button.
- Two separate launches of the embedded coordinator with a scratch home and project both ended paused. The negative verdict retained its explanation, one consumed check and zero new attempts.
- The six verified [simulations](./orchestrator.md) took 90 turns and 12,169 simulated seconds versus 95 and 12,473 at release. The strict-major diagnostic required repair and recheck. Both negative completion diagnostics paused incomplete.
- A single in-process run with 200 synthetic files matched the release counts for disjoint workers (295 Git calls), conflict resolution (213) and restart (270). The fixture now supplies the dispatch and integration states required by the real guards. These counts do not establish a timing improvement.
- Reproduce the Git smoke check with `node scripts/benchmark-worktrees.ts --source worktree --repeats 1 --files 200 --modes in-process --scenarios disjoint-3,conflict-resolve,restart-recovery --checkpoint-sizes none`.

**Limitations.** The Claude cases use stream fixtures. A foreground message without explicit exit information still cannot satisfy a test gate. A paid CLI run needs opt-in. The publication tests use simulated services. Real hosted delivery, device execution and real-agent latency remain unmeasured. No independent reviewer verdict is implied.

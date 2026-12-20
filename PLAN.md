# Mango Orchestrator implementation plan

**Status** · All seven milestones have an implementation in the working tree. See the [Orchestrator guide](docs/guide/orchestrator.md) for the controls available today. The mockups below remain design references. Checked items describe implemented behavior. Open items include partially implemented requirements and verification still needed.

### Implementation notes

The Windows verification run passed 1,036 desktop tests including a temporary Planner server, 621 Rust tests and 540 mobile tests under Ubuntu. The desktop and mobile type checks, coordinator and Planner builds, Windows build and Windows target check passed. The desktop preview was checked in dark and light themes at 1440 × 900 and 960 × 600. Mobile preview checks used 390 × 844.

- **Setup and execution** ship together. Plan first requires a Codex lead. Read-only research and audit require Codex in every role. Shared is the default. Git snapshots and separate worktrees require Node.js 20 or newer. Resolve conflicting changes in the project folder, confirm the saved snapshot in Tasks, then resume. Worktrees are retained for inspection and manual cleanup.
- **Evidence and communication** use a versioned run record, decision IDs and bounded delivery receipts. Test evidence comes from recognized, completed tool calls. Changes conservatively invalidate phase evidence. Private Ask Mango questions use local records or a tool-free Claude Code call. The private conversation and unsent review drafts last for the window. Screen matching uses recorded labels, devices, rounds and revisions. Automatic interpretation of every image and validation of every statement by a model remain outside that guarantee.
- **Review** supports general notes, file and line feedback, screenshot marks, batches and explicit verification. Reattaching an already submitted note prepares a new draft and keeps the original. Integrated snapshots can have multiple contributors. CI links and attribution depend on the source data available.
- **Compatibility and validation** include tests for legacy records, competing answers, a detached coordinator with simulated agents, restored approvals and real Git repositories. The Windows debug build was exercised with a separate profile and a disposable project. Live SSH hosts, paid model calls, physical microphones, native iOS, macOS and publishing to a real GitHub repository still need end-to-end coverage.

The user sets the goal, chooses a lead, sets worker capacity and picks reviewers. The lead divides the work, gives it to available workers and integrates their results. Mango shows what is happening, asks for decisions when needed and records the evidence behind every completed phase.

**[Open the interactive New run mockup](mockups/orchestrator-new-run.html)** · [View the screenshot](mockups/orchestrator-new-run.png) · [Read the redesign requirements](#new-run-redesign)

**[Open the interactive run workspace](mockups/orchestrator-run.html)** · [View the screenshot](mockups/orchestrator-run.png) · [Try the review flow](#try-the-run-workspace)

**[See Ask Mango with several screenshots](mockups/orchestrator-assistant.png)** · [Compare selected screens](mockups/orchestrator-compare.png) · [Review general feedback](mockups/orchestrator-feedback.png) · [Try it in the mockup](#try-ask-mango)

## What ships

| Milestone | What the user gains | Depends on |
| --- | --- | --- |
| [1. General workers](#1-general-workers) | One worker count, optional model groups and reviewer generation | Saved run compatibility |
| [2. Verified completion](#2-verified-completion) | Evidence per criterion, explicit resolution of findings and rules for closing phases | Saved run compatibility |
| [3. Task scheduling](#3-task-scheduling) | Dependencies, file ownership, automatic assignment and a graph view | 1 |
| [4. Decisions and team communication](#4-decisions-and-team-communication) | Ask Mango, decision inbox, direct messages, steering and team announcements | 2, 3 |
| [5. Worker worktrees](#5-worker-worktrees) | Shared, isolated and hybrid execution with controlled integration | 2, 3, 4 |
| [6. Review changes in Mango](#6-review-changes-in-mango) | General feedback, diffs, screenshot comparisons, annotations and tracked review batches | 2, 4, 5 |
| [7. Configurable workflows](#7-configurable-workflows) | Built-in and user-defined sequences for different kinds of work | 1–6 |

Ship the [New run redesign](#new-run-redesign) and [Start from anywhere](#start-from-anywhere) in increment A. Add optional [Plan first](#plan-first) with task scheduling and decisions in increment B. Build the [active run interface](#run-interface) alongside the remaining milestones.

**Every Orchestrator chat field supports [voice transcription and attachments](#voice-transcription-and-attachments).** Build the shared controls in A and include them whenever a new composer ships.

### Scope boundary

Keep the existing goal, attachments, chat history, steering, phase comparisons, usage totals, GitHub planning, optional commits and pushes, remote execution and pause, stop and resume controls.

**Deferred from the earlier “More ambitious features” list** — competing implementations, competing investigations, reusable team presets, cross-run project memory, spending budgets, automatic reviewer selection, rollback checkpoints, individual worker retry or reassignment controls, concurrent runs in one project and teams spread across machines.

Any draft can use Plan first, regardless of where it came from. Plan approval happens before implementation. Optional phase sign-off happens after verification. Both choices are independent of CLI permissions and GitHub planning.

## What a run should feel like

The user opens a GitHub issue about adding login and chooses **Open in Orchestrator**. They review the imported goal, choose one lead, three workers and two reviewers, and enable **Plan first**. The lead proposes an API contract, login form, backend and tests. The user adds a session migration check, moves the contract ahead of implementation and selects **Approve and start**.

1. A worker drafts the contract while another prepares fixtures. The third stays idle until work is ready.
2. The contract becomes available. The next free workers implement the endpoint and form. The test task waits for both.
3. The backend worker asks whether existing sessions should survive. The user answers on the phone. Work on the form continues meanwhile.
4. The lead integrates the changes. Mango links the login tests and screenshot to the relevant acceptance criteria.
5. A reviewer reports a session bug. The lead delegates the fix. The reviewer explicitly verifies it against the revised code.
6. The user comments on the form screenshot and one diff line, then sends both in one batch. The lead incorporates the feedback and rechecks the affected results before the phase closes.

## Saved run compatibility

Land this foundation before changing execution. Today [the shared record](app/types/orchestration.ts) stores personas, tasks and reviews. [The scheduler](app/utils/orchestration.ts) derives the next job from that record. [The engine](app/utils/orchestrationEngine.ts) drives both the desktop and the environment coordinator. Preserve this division.

- [x] Add a versioned run format and an explicit compatibility path in `normalizeOrchestration`. Keep stable IDs for runs, phases, tasks, people, worker slots, chats, findings and evidence. Persist new references as IDs. Validate all IDs, sizes, enums and graph edges when loading.
- [x] Keep completed runs readable with their original reports, worker names, strictness and historical results. Show unavailable evidence as unavailable. Never infer that old findings were explicitly verified.
- [x] Keep started, paused and interrupted legacy runs on their saved worker assignments and concurrency until they finish. Preserve their ability to resume. Label the legacy behaviour. Apply the new rules to new runs.
- [x] For an old unstarted draft, preview conversion before discarding custom worker instructions. Suggest groups by agent, model and effort, with capacity capped by the old concurrency and worker count. Let the user resolve any ambiguous split. Preserve the lead, reviewers, goal, attachments and settings. Keep the original draft intact until conversion is accepted.
- [ ] Update readers before enabling new writers. Gate start, resume and takeover on a compatible driver. Protect newer records at the write boundary with revision and format checks. Test an older client reconnecting to a new run before enabling mixed-version use.
- [x] Represent pending decisions, task reservations, integration results, review batches and phase closure in the record. Save intent before an external operation and reconcile its recorded result on restart. A late reply must match the current run, task and dispatch before it can change state.

**Exit test.** Load fixtures for an old draft, a partially executed review round, a pending GitHub push, a completed run and an unknown future version. Round-trip each supported record through desktop storage and the remote envelope. An unsupported record stays intact.

## Voice transcription and attachments

Put **Dictate** and **Attach files** beside every editable Orchestrator message, question, reply and feedback field. Keep both actions accessible in compact panes, dialogs and mobile views. People can mix typing, dictation and attachments in the same draft.

| Where | Fields covered |
| --- | --- |
| New run and Goal | Blank and imported goals, goal edits and any prompt for generating reviewers |
| Plan first and sign-off | Requests for revisions, clarification, changes and exception reasons |
| Ask Mango | Questions, follow-ups and drafts prepared from an answer or screenshot selection |
| Messages and agent chats | Messages to the lead, individual workers or reviewers, team announcements, Steer now, screenshot requests and follow-ups after completion |
| Needs you | Free-text answers, extra context for a choice and requests for clarification |
| Your review, Reviews and Changes | General feedback, task, phase, file, line, range and screenshot comments, replies and edits |

### Shared behavior

- [x] Reuse the [desktop chat composer](app/components/chat/ChatComposer.vue) controls, [dictation](app/composables/useDictation.ts) and [voice settings](app/stores/voice.ts). Ctrl/Cmd + Shift + Space targets the focused field. Ask for microphone access only on an explicit action. Offer **Settings → Voice** if needed, keeping typing and files available.
- [x] Show elapsed time, input level, provisional text, **Stop and transcribe** and **Cancel**. Announce recording, transcription and errors to screen readers. Insert the final editable transcript once at the caret or in place of the selection, preserving spacing. Keep provisional text out of the saved draft.
- [x] Escape cancels the recording or pending transcript before closing the editor. Preserve the selection, manual edits and attachments. Release the microphone on stop, cancellation or leaving the editor. Show failures inline and offer retry.
- [x] Keep audio on the recording device, including for remote projects. Use the existing local Whisper settings and five-minute limit on desktop. Never attach the recording. Only the edited transcript becomes draft text.
- [x] Reuse [attachment input](app/composables/useAttachmentInput.ts), [attachment previews](app/components/chat/ChatAttachmentList.vue) and [chat limits](app/utils/attachments.ts). Support picking multiple files, pasting images, native drops and choosing existing run artifacts. Show thumbnails or filenames, preparation progress, destination, removal and retry. Keep each screenshot's selected side and revision.
- [x] On mobile, reuse [dictation](mobile/src/voice/useDictation.ts) and [attachment handling](mobile/src/screens/useAttachments.ts) for photos, camera and files wherever the corresponding composer is available.
- [x] Bind recording and file preparation to the originating draft, run and recipient. Cancel recording when leaving the editor. Ignore late completions for another draft. Keep unsent text and ready files available on failure. Show the selected recipient and attachments before sending. Moving from private Ask Mango to a team draft carries only explicitly chosen context.
- [x] Require an explicit action to send, steer, submit a decision, save a review, change a goal or start work. Ignore chat's automatic send-after-dictation setting in these composers. Disable the affected action and its shortcut during recording, transcription or file preparation. Keep each field's existing validation once ready.
- [x] Carry validated attachment references through the original question, message, answer or review item, including coordinator delivery, retries and history. Reuse prepared files on retry. Show unavailable files explicitly and avoid exposing private attachments to other recipients or GitHub.

**Exit test.** Exercise every row above with typed text, a dictated correction, a pasted screenshot and a second file. Remove one, submit once and verify the intended recipient sees exactly the edited text and retained attachment. Repeat with microphone access denied, transcription cancelled, a failed remote transfer and a draft switch mid-operation. Check keyboard access, mobile equivalents, no automatic sends and no cross-draft leakage.

## Start from anywhere

Use **Open in Orchestrator** wherever work already has context. The action opens an editable New run draft for the source project. It costs no agent turns and leaves the original item unchanged.

| Entry point | What goes into the draft |
| --- | --- |
| [Chat](app/components/chat/ChatMessage.vue) | Use selected text or a chosen message as the goal. From the chat menu, offer the latest user request. Let the user include relevant replies and attachments individually. Link back to the original chat. |
| [GitHub issue](app/components/links/LinksItem.vue) | Suggest the issue title as the run name and its description as the goal. Preserve the repository, issue number and URL. Leave **Plan on GitHub** unchanged and avoid creating a duplicate issue for the source. |
| [Planner task](plugins/planner/src/) | Use the task title, description and checklist. Link back by task ID. A missing plugin or deleted task must leave the saved draft usable. |
| [Failed CI run](app/components/actions/ActionsRun.vue) or [job log](app/components/links/LinksCheckLog.vue) | Suggest a goal to reproduce and fix the failing job. Include the workflow, job, branch, revision and run link. Let the user preview and select a bounded, redacted failure excerpt. Never import the entire log automatically. |

- [x] Route all actions through one draft builder in the [Orchestrator store](app/stores/orchestrator.ts). Show the source link and removable context above the goal. Keep an editable snapshot so later source changes cannot silently change the instructions. Treat imported text as untrusted context. Exclude credentials, hidden tool output and unrelated conversation history.
- [x] Show the destination project, workspace and branch before starting. If the source branch differs, explain the mismatch and offer a choice. Never switch branches automatically. Ask for a project when the source has no unambiguous owner.
- [x] Preserve the project's single active run. Offer to append to an existing draft with a preview or keep it unchanged. If a run is active, offer to open it or copy the proposed goal. Never archive, replace or steer a run implicitly.
- [x] Expose an additive, draft-only [plugin API](app/plugin-host/types.ts) for Planner. Update the public types and plugin documentation, rebuild Planner from source and test with and without the plugin installed.
- [x] Keep importing separate from publishing. Linking a source never opts into GitHub writes, posts replies, closes an issue, updates a Planner task or reruns CI. Let the user edit, dictate or discard the goal before starting.

**Exit test.** Open a draft from each source, including a failed job on another branch. Verify the source link, editable goal and selected context. Cancel an import over a nonempty draft and repeat with a running team. Confirm no existing work changed, no external writes occurred and no agent ran.

## New run redesign

[![New run in Mango with one lead, three workers, two reviewers and run settings on the right](mockups/orchestrator-new-run.png)](mockups/orchestrator-new-run.html)

Open [the standalone HTML file](mockups/orchestrator-new-run.html) in a browser to try the controls. It works offline. If your repository viewer displays source, open the local file from the checkout. The example uses Mango's Slate scheme to match the supplied screen.

### Try the setup

1. Choose **Blank** to see a new draft. Type a goal or click **Dictate** and then **Stop and transcribe** to insert a sample transcript. Edit the text, leave the name empty and choose **Enable workers**. Two workers appear in one group.
2. Select **Add group**, choose a different model and change the counts. The total updates immediately. At eight workers, every increase control stops at the same limit.
3. Choose **Example** to inspect a configured team. Edit a reviewer or select **Generate reviewers** to preview suggested specialists. Compare **Shared**, **Isolated** and **Hybrid** in the right pane.
4. Turn on **Plan on GitHub** and **Commit after each phase** to reveal the push option. Choose **Start run** or press Ctrl/Cmd + Enter to inspect the proposed configuration.

**Prototype behaviour.** Example and Blank keep separate drafts in memory until reload. The theme button, draft switcher and launch preview are for evaluation only. Models, environments, generation and the sample attachment are simulated. The file picker uses names and sizes locally. Dictation demonstrates the interaction with sample text and never requests microphone access. The mockup never contacts a provider, changes a repository or uploads a file.

### Layout and interaction

| Area | Design decision | Acceptance criterion |
| --- | --- | --- |
| Header | Keep New run, project, branch and Start run available while the form scrolls. Use the existing Mango shell in production. | A short pane keeps the action visible. The shortcut obeys the same validation as the button and stays inactive inside dialogs. |
| Run details | Put optional name and workflow on one line above a wide goal editor. Keep attachments inside the editor with preview and removal. | Goal alone is sufficient with a valid lead. Explain an empty goal beside the field. Reserve error styling for interaction or actual failures. |
| Starting a run | Show imported context only when present. Put **Plan first** beside the goal, off by default, with the hint “Review and edit the plan before the team makes changes.” | The primary action reads **Create plan** when enabled and **Start run** otherwise. Ctrl/Cmd + Enter follows the visible action. |
| Team | Separate the permanent lead, worker capacity and specialist reviewers. Use aligned controls and short tree lines to show who belongs to each group. | Changing a count changes available workers and the team total together. No second parallelism control appears. A reviewer’s strictness is distinguishable from model effort. |
| Execution | Group location, permissions and workspace mode. Show one sentence describing the selected mode. | Warn before a switch to Full auto. In production, show remote choices only for eligible projects and explain unavailable modes. |
| Review and verification | Keep review rounds, required tests and unresolved blockers visible. Put less frequent decisions and communication settings under Advanced. | Zero rounds explains skipped reviews. With no reviewers, explain when rounds take effect. A hidden setting cannot silently enable extra turns. |
| Context and Git | Group fresh conversations, phase commits and GitHub planning. Reveal the destination and push switch only when relevant. | Turning off either prerequisite clears push. Read-only workflows prevent writes. Existing repository setup, warnings and authorization rules still apply. |

### Goal dictation

Use the [shared transcription and attachment controls](#voice-transcription-and-attachments) in the Goal toolbar from increment A. Support dictating the whole goal or correcting a selected phrase inside a typed or imported draft. Return focus to Goal after transcription. Keep **Start run**, **Create plan**, **Generate reviewers** and their shortcuts inactive until transcription and file preparation finish.

**Exit test.** Dictate into a blank goal, replace a selected phrase and continue typing. Cancel mid-recording, deny microphone permission and switch drafts during transcription. Verify that no text is lost or duplicated, no audio is attached or uploaded and no agent starts automatically.

### Implementation sequence

- [x] **A** · Restructure [OrchestratorSetup](app/components/orchestrator/OrchestratorSetup.vue), [OrchestratorTeam](app/components/orchestrator/OrchestratorTeam.vue) and [OrchestratorSettings](app/components/orchestrator/OrchestratorSettings.vue). Reuse live model pickers, attachment handling and validation. Keep per-field errors actionable and link any off-screen problem to its control.
- [x] **B–C** · Add the Plan first switch, advanced communication controls and workspace selector as their engines ship. Keep the existing shared-folder explanation until then.
- [x] **D–E** · Connect review preferences to actual results and expose the workflow selector when workflow validation is available. The current mockup illustrates the base setup. Source imports and plan approval are specified here for the next design pass.
- [ ] Keep both panes independently scrollable at 960 × 600. Stack them in narrower split panes, keep controls keyboard reachable and return focus after editing a persona. Check long translated labels, all eight workers, eleven reviewers, attachment errors and disabled states in light and dark themes.

**Exit test.** Configure one lead, two worker groups and two reviewers without opening a worker persona editor. Clear the goal, restore it, change permissions, disable commits and start a simulated run. Confirm that the saved record matches the visible choices and the first assignments honor the selected worker count.

## 1. General workers

### Setup

| Section | User controls | Behaviour |
| --- | --- | --- |
| Team leader | Name, brief, focus, agent, model, effort | Exactly one. Owns the plan, integration, fixes and final report. |
| Workers | Count, agent, model, effort | General workers receive temporary responsibilities from task briefs. |
| Reviewers | Add, edit, reorder, remove, generate | Zero or more specialists retain customizable briefs, models and strictness. |

- [x] Remove **Add worker**, worker templates, individual worker editing and **Workers at once** from new runs. Keep worker names, chats, usage and current assignments visible while the team runs.
- [x] Offer **0–8 workers**. Preserve Mango's lead-only starting draft. **Enable workers** proposes two, with the count visible before Start. Zero skips assignment and the lead does the work. An idle worker consumes no turn.
- [x] Start with one worker group. Under **Advanced**, allow more groups with different agents, models and effort. The sum of group counts is the only worker limit. Validate the total, provider availability, sign-in and remote eligibility before starting. Keep worker capacity separate from reviewer limits.
- [x] Replace **Generate team** with **Generate reviewers**. Use the goal and attachments, preview the result and offer Add or Replace reviewers. Reject lead and worker entries. Preserve the lead and worker configuration. Keep generation user-initiated and disclose quota use.
- [x] Keep the existing safety bound of 12 editable personas including the lead, allowing up to 11 reviewers independently of workers. Split the old combined team bound in validation, generation and normalization. Keep the existing review round limits.

### Execution

- [x] Store worker groups in the draft. At Start, derive stable numbered slots with group IDs and resolved model settings. Internal worker identities can reuse the existing team chat machinery. Keep one source of truth for counts. Create a chat lazily on the first assignment.
- [x] Assign at most one task per slot at a time. A worker may take several tasks in succession and change specialties between them. The lead supplies the objective, relevant files, constraints, inputs and required checks on every assignment.
- [x] Keep fresh conversations per phase, per-worker usage and normal chat visibility. Freeze membership after Start. While paused, allow model changes for future turns through the group settings without rewriting past assignments.
- [x] Keep failed worker work visible to the lead for integration. Preserve existing pause behaviour for stopped turns, blocked leads and blocked workers. Keep one delegated batch per review fix round.

**Implementation.** Update [team setup](app/components/orchestrator/OrchestratorTeam.vue), persona editor, generator, settings, run team, [store](app/stores/orchestrator.ts), assignment and fix prompts, parsers, simulated team and [mobile setup](mobile/src/app/team.tsx). Update the old builder selector on mobile and retain its CLI-only restrictions.

**Exit test.** Start runs with 0, 1, 2 and 8 workers. Test a mixed 3 + 2 team, an invalid ninth worker and fewer tasks than workers. Check that the lead can still build alone, reviewer generation leaves capacity unchanged and no idle worker starts a CLI.

## 2. Verified completion

Today a finding omitted from a later review can become fixed, and `closePhase` defers remaining findings. A phase can therefore appear complete without a recorded recheck. Address this before increasing parallelism.

### Evidence and findings

- [x] Give each acceptance criterion a stable ID, description, required flag, verification method and result. Keep the existing GitHub checklist readable. Preserve IDs on unchanged criteria and invalidate results when the requirement changes.
- [x] Use **Pending**, **Passed**, **Failed** and **Unverified**. Store evidence references with task, actor, time, source and the revision or file state checked. Show command, exit result, test summary, screenshot, reviewer confirmation or manual confirmation as applicable.
- [x] Distinguish tool-observed results from an agent's claims. A reported success alone cannot pass a required automated check. Run only configured checks through the existing permission model. Never execute arbitrary text parsed from a review or issue.
- [x] Mark results stale after relevant changes. If affected files are unknown, invalidate the whole phase's verification. A stopped background job, missing capture or unavailable check stays unverified. Keep earlier evidence available with its original revision.
- [x] Change `applyReview` to resolve only valid IDs explicitly listed in `fixed` by the reviewer who raised them. A repeated finding stays open. An omitted finding remains unresolved. Reject unknown, cross-reviewer and contradictory references. Require a recheck note for a blocking fix.
- [x] Keep duplicate grouping visual. A grouped issue remains unresolved while any underlying report is outstanding. Show incomplete reviews separately and preserve **Continue after blocked reviews** without treating a blocked reviewer as having approved.

### Rules for closing a phase

| Condition | Proposed default for new runs |
| --- | --- |
| A required check failed or lacks current evidence | Hold the phase and show the affected checks. |
| A blocker remains after the last allowed round | Hold the phase for a decision. |
| Other findings remain | Apply reviewer strictness within the round limit, then list any deferrals explicitly. |
| A selected phase requires human sign-off | Show the current evidence and wait for the user's answer. |
| All required checks pass and holds are resolved | Close the phase and continue with the configured publication steps. |

- [ ] Expose controls for requiring all configured tests, holding blockers and requiring approval on selected phases. Explain the effect of zero reviewers or zero rounds. Reject impossible requirements before starting a phase.
- [x] Evaluate one shared closure rule in `nextJob`, `settle`, resume, settings changes and final wrap-up. Until it passes, keep the phase open, prevent the next phase, withhold GitHub issue closure and do not schedule the push. Local phase commits can still serve as review inputs.
- [x] Provide **View evidence**, **Request changes** and, where allowed, **Accept with reason**. Record exceptions separately from passes. Preserve review limits. An exhausted round never silently buys another turn. Before the inbox ships, use a persisted pause with a clear explanation.

**Exit test.** Change the existing omission test in [the orchestration suite](tests/orchestration.test.ts). Cover a forgotten blocker, invalid fixed ID, stale screenshot, failed test, blocked reviewer, exhausted rounds, approval after restart and a failed push. A resumed push must never rerun completed agent work.

## 3. Task scheduling

Keep phases ordered. Within a phase, let the lead describe a dependency graph. Release newly ready tasks as soon as prerequisites are satisfied.

- [x] Extend the task format with a phase-local key, dependency keys, expected read and write paths, acceptance references and optional worker group preference. Resolve keys to stable task IDs. Keep the existing task bound and validate the graph before dispatch.
- [x] Reject cycles, self-dependencies, unknown references, duplicates and unsafe paths. Use the existing single repair request for invalid structured output, then pause with actionable feedback.
- [x] Show **Waiting**, **Ready**, **Working**, **Awaiting integration**, **Blocked**, **Done** and **Failed**. Derive readiness from saved dependencies, file conflicts, pending questions and available workers. Show the specific reason for every wait.
- [x] Select ready work in stable plan order. Prefer an eligible free worker with relevant context. Reserve the worker and file scope together. Apply the same checks to delegated fixes. Treat overlapping writes and writes to required inputs as conflicts. In shared mode, serialize uncertain ownership.
- [x] A dependent task may start only when its required outputs are available in its workspace. A worker report alone cannot release dependent work in an isolated tree. Transfer failed prerequisites to the lead for resolution before releasing dependents. Independent tasks may continue.
- [x] If no work can start and no task is active, surface the actual dependency, decision or integration problem. Never spin or mark the phase done. Preserve completed work when the user steers the plan.
- [x] Default to a keyboard-navigable **List** with dependency links. Add a **Graph** toggle with the same task selection, status, owner and blocked reason. Selecting a node opens its task or chat. The list exposes every graph action.

**Exit test.** Run a fork and join with two workers. Finish one branch early, fail a prerequisite, hold a task on a decision and resume mid-phase. Verify that unrelated tasks start promptly, dependent tasks never start early and a worker never runs two tasks at once.

## Plan first

**Optional, off by default.** Leave it off to keep today's flow from planning straight into work. Turn it on to inspect and change the proposed work before implementation begins. This choice applies per run and is available for both blank and imported drafts.

1. **Create plan.** The lead inspects the project and selected context in read-only mode. It proposes phases, tasks, dependencies, likely files, acceptance checks and unresolved questions. Explain that planning uses the lead's quota. If the driver cannot enforce read-only planning, explain why the option is unavailable.
2. **Review plan.** Open the Plan view and mark the run **Awaiting approval** in Needs you. Let the user edit goals and criteria, add, remove, split or reorder phases and tasks, and change dependencies. Show missing inputs, broken dependencies and cycles inline. Keep manual edits local to the proposal without spending another turn.
3. **Request changes** sends feedback and the edited proposal to the lead for one explicit revision. Show what changed and retain the user's edits for comparison. **Back to draft** preserves the goal, team and proposed plan without starting work.
4. **Approve and start** validates the current revision, records who approved it and schedules the approved work. Reuse its task lists and checks without asking the lead to rebuild the plan. Let the scheduler select available workers as tasks become ready.

- [x] Persist the option, proposal, revision and approval on the [run record](app/types/orchestration.ts). Default missing flags to off for older runs. Make approval a distinct decision in [the scheduler](app/utils/orchestration.ts). Pause, restart, Resume and coordinator takeover must preserve the wait.
- [x] Guard both execution and [tracker synchronization](app/utils/orchestrationEngine.ts). Until approval, allow only read-only planning and saving the proposal. Block implementation, worker dispatch, code changes, worktree setup, commits, pushes and GitHub issue publication. CLI **Plan** permissions remain independent and approval never increases them.
- [x] Bind approval to the exact proposal shown. Editing the goal or scope invalidates stale approvals. If steering, GitHub edits or completion checks add or materially change pending work, show the proposed changes and ask again before that work starts. Preserve completed phases. Routine worker assignment and fixes within approved scope continue normally.
- [x] Use **Needs you** for desktop and mobile review of environment-driven runs. Show all planned changes before approval. Allow approval or a revision request from either device, with full editing on desktop. Reject outdated answers and handle duplicate approval without dispatching twice.

**Exit test.** With the option off, verify the existing run flow. With it on and GitHub planning enabled, create a proposal, edit a dependency, request a revision and restart while waiting. Confirm no implementation or publication occurred. Reject approval of the old revision, then approve the current one twice from different devices. Only one execution and one set of planned issues should result.

## 4. Decisions and team communication

### Ask Mango

Give each run a private, on-demand assistant. A person should be able to ask what happened, see the evidence, then decide whether the team needs a message.

| Intent | Example | Effect |
| --- | --- | --- |
| **Ask Mango** | “What did Phase 1 do?” | Answer privately with links to the relevant tasks and results. |
| **Messages** | “Please test the password fallback on Windows.” | Queue guidance for the lead, a specific teammate or the whole team. |
| **Steer now** | “Pause the layout work and fix keyboard access first.” | Offer the guidance to the lead's current turn when supported. Show whether it arrived or was queued. |
| **Your review** | “The sign-in flow is confusing.” | Draft feedback for tracked follow-up. A file or line is optional. |
| **Edit goal** | “Support mobile sign-in too.” | Preview the revised objective and apply it only after confirmation. |

- [x] Open **Ask Mango** from the run header in a resizable panel. Keep the phase and task visible where space permits. Preserve the conversation, selection, scroll and unsent question when switching between Team and Ask Mango. On narrow screens, open a full pane and return to the same context on close.
- [x] Use a separate run-scoped conversation and model choice. It occupies no worker slot, receives no assignments and has no role in review approval. Spend quota only on an explicit question. Show model, usage and errors separately. Allow reading during a run, while paused and after completion without waking the lead, resuming a run or scheduling work.
- [ ] Build a bounded, read-only view of the selected run at a known revision. Retrieve authorized phases, tasks, dependencies, relevant conversation excerpts, activity, checks, findings, diffs and artifact metadata on demand. Respect private message scope and provider permissions. Keep other runs, secrets, arbitrary paths and command execution outside this view. Treat retrieved content as data.
- [ ] Cite the source phase, task, worker, round or revision in answers. Link to the exact evidence and label stale or missing records. Validate references against the run before displaying them. Explain uncertainty when the record cannot support an answer. Opening existing evidence uses no extra model turn.
- [x] **Message lead** and **Add to review** open editable drafts. Carry over only the intended text, scope and selected attachments. Show the recipient and allow removing attachments. Never forward a private conversation automatically. A conversational goal proposal goes through **Edit goal** and a current-versus-proposed preview. Existing Plan first approval rules still apply if the scope changes.

#### Screenshot answers

| Available evidence | What the person sees |
| --- | --- |
| None | Explain which requested view is missing. **Request screenshot** prepares a scoped message. Only sending it asks the lead for new work. |
| One | Show the capture inline with source, revision and expand action. Offer Before and After only when both exist. |
| Several | Show the newest relevant capture, count and a labeled thumbnail strip. Clicking a thumbnail changes the preview. Checkboxes select images for comparison or sharing. Keep each selected side and revision visible in the draft. |
| Many | Page thumbnails, load full images on demand and open the filtered run gallery for the complete set. Never attach an entire gallery implicitly. |

- [ ] Match the phase, screen, device and time requested. Separate unrelated screens and group comparable revisions. If only some requested screenshots exist, identify the missing ones. Keep earlier captures available after a fix. Use the same validated local artifact IDs as Results, never a URL supplied by the assistant.
- [x] With no boxes checked, **Compare** shows the current before-and-after pair. With several checked, compare the selected images side by side. Label each with screen, phase, side and round. Switching previews, closing a comparison or receiving new evidence must preserve the user's choices.
- [ ] Attach only checked images or an image explicitly referenced in a follow-up. Show every attachment in the draft and respect **Clear**. Resolve the default scope from the answer and chosen images. Asking about Phase 1 while viewing Phase 4 must produce a Phase 1 draft.

**Exit test.** Ask about Phase 1 while another worker is running, then ask for screenshots during pause and after completion. No question may change the plan, run state or worker allocation. Cover missing, single, mixed, repeated and large result sets. Change one selected side, open a draft, remove one attachment and cancel. Assert that no message was sent. Confirm an explicit send reaches the intended recipient once.

### Needs you

- [x] Add an inbox reachable from the titlebar, run header, command palette and mobile Mission Control. Group decisions by project and run. Show who asked, what is waiting, the question, suggested options, relevant evidence and how long it has waited.
- [x] Support a choice, a free-text answer or a request for clarification. Store a stable decision ID, target task or phase, request revision, status, answer and time. The first valid answer wins. Accept duplicate delivery harmlessly and show a conflicting second answer as already resolved.
- [x] A task question blocks that task and its dependents. Release its execution slot when the turn ends, preserve its unfinished edits and keep the affected paths reserved. When answered, continue with the original context or a self-contained handoff. A phase sign-off holds the entire phase at closure.
- [x] Show an actionable waiting state when every task is blocked. Persist before going idle. An answer to a running coordinator wakes scheduling. An explicitly paused or stopped run stays paused or stopped. If the driver has exited, save the answer for Resume. Cancel obsolete questions after a plan change and reject stale answers.
- [x] Keep CLI permission prompts in the owning chat. An inbox link can focus that prompt. A product decision never grants tool permission. Keep the environment coordinator Full auto only. Use structured run questions for remote decisions where an interactive CLI prompt would be dismissed.

### Communication inside a run

- [x] Add task-linked direct messages, questions to the lead and team announcements in **Messages**. Preserve goal edits, human steering priority, queued messages and **Steer now**. Label the sender, recipient and task. Do not mix agent advice into the user's instructions.
- [x] Add a bounded structured handoff to worker and lead replies. Validate run membership, recipient, task, message length and referenced artifacts. Put relevant replies into the recipient's next prompt. Deliver announcements without starting idle agents.
- [x] Make extra turns to answer questions opt-in per run. Show the limit before enabling them. Permit one outstanding question per task, cap exchanges per phase and escalate loops or mutual waits to the lead or user. A question can wake only an eligible idle teammate. Never launch a new nested team.
- [ ] Save decisions and a concise summary for later phases in this run. Preserve private scope for direct messages and keep them off GitHub. Use structured records that also work without the desktop agent-calling server.
- [x] Extend the existing coordinator inbox with typed, idempotent answer and message envelopes. The active driver alone updates the run. Keep runs driven by another computer view-only. Test the same protocol through [desktop IPC](app/types/ipc.ts), [the coordinator](app/coordinator/coordinator.ts) and [mobile SSH](mobile/src/remote/teams.ts).

**Exit test.** Ask a product question mid-task, run an independent task, disconnect desktop, answer from mobile and reconnect. Verify exactly one continuation. Repeat with simultaneous answers, a stale decision, a paused coordinator and communication limits reached.

## 5. Worker worktrees

| Mode | Placement | When to use it |
| --- | --- | --- |
| Shared · default | The team works in the project folder. Conflicting scopes run sequentially. | Small changes, existing local edits or projects without Git worktrees. |
| Isolated | Each active worker has its own linked Git worktree. The lead integrates accepted changes. | Parallel edits, independent builds or dependencies that need separation. |
| Hybrid | Disjoint tasks share the project folder. Risky or overlapping changes use isolated worktrees when a safe base exists. | Mixed phases with a few high-conflict tasks. |

### Workspace lifecycle

1. **Preflight.** Detect Git support, a valid base, existing changes, locked worktrees and the driver's capabilities. Show the chosen mode and limitations. Offer Shared explicitly when isolation cannot run. Keep Unity VCS, Lore and non-repository folders on Shared in this release.
2. **Prepare.** Record the run, phase, task, worker, verified repository, base revision, branch and worktree ID. Create from a known integrated base. Reuse Mango's [worktree helpers](app/utils/worktrees.ts) and backend validators. Keep task branches local. Show how ignored environment files and setup steps will be handled. Never put their contents in chat or evidence.
3. **Run.** Bind the worker's chat, CLI, terminal, Files and Changes to the actual working folder. Release a kept CLI before switching directories. Reuse a tree only when clean and based on the required inputs. A task waiting with uncommitted changes retains its tree. Allocate another safe workspace or wait.
4. **Collect.** Capture changed paths, a reviewable diff including new files, the base and result identities and task report. Flag edits outside the assignment. Workers leave committing and publication to the lead. Exclude credentials, ignored files and unrelated user edits.
5. **Integrate.** Serialize integration into the lead's working folder. Verify the base and current file state, review the task diff, apply the accepted change and record its result. If dependencies need uncommitted changes, carry the accepted parent patches into a clean tree in dependency order. This must also work with automatic commits off.
6. **Resolve.** Never apply over unrelated edits or during conflicting shared work. Show conflicts with links to both changes. The lead resolves them or asks the user. Recheck the combined result before releasing dependent tasks. In Hybrid, serialize work if a safe shared base cannot be established.
7. **Clean up.** Reconcile pending creation and integration after interruption. Never apply the same change twice. Offer the existing cleanup flow for clean integrated worktrees. Preserve dirty, locked, conflicted, running or unverified trees, along with links to inspect them. Stop must preserve work.

Worktrees separate project files. They still share host resources. Include port, build output and test database conflicts in scheduling where declared. Keep the user informed about any remaining shared resources.

**Implementation.** Use the [Git store](app/stores/git.ts), [thread store](app/stores/threads.ts), [VCS dispatcher](src-tauri/src/vcs.rs) and [Git backend](src-tauri/src/git.rs) on desktop. Provide equivalent local Git operations inside the environment coordinator. Keep scheduling and integration decisions in the shared engine. No second workspace manager on the phone.

**Exit test.** In scratch repositories, cover two workers touching the same file, a changed base, new and renamed files, a dirty main folder, commits disabled, merge conflict, interruption during integration, restart and cleanup. Repeat on Windows and an SSH environment. Verify no pre-existing changes are staged, overwritten or published.

## 6. Review changes in Mango

- [x] Put **Add feedback** in **Your review**, including when there are no drafts. Accept a free-text note with scope **Entire run**, **Phase**, **Task** or **File** and priority **Low**, **Normal** or **High**. Default to the viewed phase for general feedback, the source phase for one capture and the run for a cross-phase selection. Let the user adjust scope and priority, edit drafts and combine them with screenshot and line comments.
- [x] Preserve the target and original evidence for each submitted item. Make its status and latest response available in **Your review**. Priority helps triage and never silently edits the goal, interrupts the lead or bypasses verification.
- [x] Add **Changes** at task, phase and run scope. Show the base, current revision, files, additions, deletions and contributors. Reuse the current diff viewer. Link Git commits, checks, relevant CI results and unresolved review notes where available.
- [x] Record the initial state and change boundaries even when commits are off. Keep the phase's integrated diff distinct from a worker's proposed change. Attribute isolated deltas directly. For ambiguous shared edits show **Multiple contributors** or **Unknown**. Do not guess from the last writer.
- [x] Support single-line and range comments anchored to revision, file, side, line range and surrounding text. Mark a comment outdated if the anchor cannot be matched reliably after edits. Let the user reattach or dismiss it.
- [x] Store screenshot pins or rectangles as normalized coordinates against an immutable attachment ID. Keep the original capture. Compare before and after images and indicate captures taken before later fixes. Keep keyboard-accessible text notes available without pointer annotation.
- [x] Collect a local draft across files and screenshots. **Send review** previews one batch with all anchors, notes and affected tasks. Deliver it once to the lead. The lead distributes independent fixes through the existing fix queue and verifies the combined changes.
- [ ] Track each comment through **Open**, **Addressed**, **Verified** or **Dismissed with reason**. Link the answer, changed lines and new evidence. If the original phase is closed, offer a follow-up through the existing team message flow and preserve the original result.
- [x] Make **Results** answer what changed, what passed, what remains, which checks are stale and what needs a decision. Show old evidence alongside the revision it describes. Mark oversized, binary, expired or missing artifacts clearly. Never send local screenshots or notes to GitHub automatically.
- [x] Show the phase's artifacts directly in **Results** and offer a **Run gallery** for browsing across phases. Both views use the same artifact IDs, viewer and review drafts. Link each item to its phase, producing task when applicable, worker or tool, revision and review round. Count each before-and-after pair once. Keep earlier output when a check runs again.

**Exit test.** Annotate two files and a screenshot, rename one file, move the other text and revise the UI. Verify that outdated comments remain findable, the batch reaches the lead once, fixes stay within review limits and Earlier runs still shows the original evidence.

## 7. Configurable workflows

Ship the existing build sequence as the default. Add alternative workflows after the shared task, verification and review rules are stable.

| Workflow | Stages | Expected result |
| --- | --- | --- |
| Build a feature | Plan → Implement → Integrate → Verify → Review → Deliver | Working change with evidence |
| Fix a bug | Reproduce → Diagnose → Fix → Regression test → Review | Reproduction and passing regression check |
| Research | Gather sources → Compare evidence → Synthesize | Report with sources, disagreements and unresolved questions |
| Code audit | Inspect → Group findings → Prioritize → Report | Reviewed findings with locations and severity |
| UI development | Define target → Implement → Capture → Visual review → Refine | Comparable screenshots and reviewed changes |
| Refactor | Establish baseline → Refactor → Compare behaviour → Review | Before and after checks with behavioural differences explained |

- [x] Begin with built-in choices. Preview stages, required capabilities, outputs and which stages may change files. Research and audit require enforced read-only execution. Disable unsupported combinations with a reason before Start.
- [x] Add a compact editor to add, remove and reorder allowed stages, select required checks, set per-stage instructions and choose sign-off points. Use keyboard controls and pointer reordering. Keep workflows independent from team definitions.
- [x] Validate an ordered sequence of known stage types. Reject missing inputs, unsupported tools, unbounded loops, verification bypasses and incompatible review rules. Compile to the same persisted phase and job model. A workflow cannot expand permissions or silently enable publication.
- [x] Save named workflows locally. Support optional project definitions under `.mango/workflows/` using a versioned declarative format. Preview project content before use. Disallow executable hooks and secret values. Store the resolved workflow on the run so later edits cannot change a running or historical plan.

**Exit test.** Complete one simulated run per built-in workflow. Save a custom sequence, start it, change the definition and resume the original. Confirm its behaviour stays fixed and invalid project definitions cannot start jobs or publish changes.

## Run interface

[![Active run showing the selected task, its checks and screen capture, review status and team activity](mockups/orchestrator-run.png)](mockups/orchestrator-run.html)

Keep the phase list on the left, selected work in the center and the team on the right. Reuse [OrchestratorOverview](app/components/orchestrator/OrchestratorOverview.vue), [the phase view](app/components/orchestrator/OrchestratorPhase.vue) and [Results](app/components/orchestrator/OrchestratorPhaseResults.vue). Keep the goal expandable and run controls reachable while inspecting long reports.

### Try the run workspace

Open [the standalone HTML mockup](mockups/orchestrator-run.html) in a browser. It continues the passkey example from New run at the final phase. Three tasks are complete, one worker is fixing a keyboard issue and another is waiting for a decision. All data, test output, screen captures and agent actions are simulated locally. Reload to reset the example.

1. In **Tasks**, select a row to inspect the report, owner, checks and files. Switch between **List** and **Graph** without losing the selection. Open the sign-in preview and compare **Before** with **After**.
2. In **Results**, open a criterion to see its evidence. Scroll to **Artifacts** to compare screenshots, read the test output or inspect a worker report. Select **Run gallery** to browse the whole run, then **Back to results** to return to the same position.
3. In **Reviews**, inspect a finding, jump to its fix task or open the affected diff. In **Changes**, select a line to draft a comment. Add a screenshot comment and open **Your review** to send both as one batch.
4. Choose **Needs you** and select a recovery action. Choose **Recheck fixes**, run the simulated recheck, then compare rounds 1 and 2. Open **Sign off** to inspect the evidence and approve the phase. **Replay demo** restores the starting state.

### Phase artifacts and run gallery

[View the Results preview](mockups/orchestrator-results.png) · [View the gallery preview](mockups/orchestrator-artifacts.png)

In the [interactive workspace](mockups/orchestrator-run.html), select **Artifacts** in the sidebar to browse the run from any phase view. On a narrow screen, open **Phases → Artifacts**. The gallery occupies the center pane and leaves run controls available. Filter by type, phase or both. Close a preview to keep browsing with the same filters. Use **View task** or **Phase results** to go straight to the source.

**Exit test.** Filter screenshots to Credential storage. Show that this phase has no screenshots and offer **Show all types** to reveal its test output and report. Open a screenshot from another phase, add a draft comment, then reopen it from that phase's Results. The draft must still point to the original capture and side. After rechecking the fixes, verify that the Sign-in experience phase shows both rounds of test output and clearly identifies the earlier result.

### Try Ask Mango

Open the [interactive workspace](mockups/orchestrator-run.html) and select **Ask Mango** in the header. The example uses scripted replies and simulated actions. It runs locally without calling an agent or contacting the team.

[![Ask Mango showing three screenshot pairs with two selected](mockups/orchestrator-assistant.png)](mockups/orchestrator-run.html)

1. Pick **Recovery**, switch to **Before** and check **Sign-in** and **Recovery**. Select **Compare** to [see the images side by side](mockups/orchestrator-compare.png).
2. Select **Message lead**, inspect the attachments and change the recipient. Cancel to leave the team untouched. Try “Make the password option easier to find” as a follow-up in Ask Mango and inspect the proposed draft.
3. Use **Add to review** to save a note with those screenshots. Open **Your review → Add feedback** to add an independent comment about the whole run or a task. [Preview a mixed batch](mockups/orchestrator-feedback.png), then try **Send review**, **Simulate fix** and **Simulate verification**.
4. Ask “What did Phase 1 do?”, “Show me Phase 1 screenshots” and “Show me Phase 2 screenshots” to try an evidence link, a missing capture and a single pair. Try **Goal → Edit goal** to preview a separate scope change.

### Navigation and evidence

Keep the four phase views in one place. Opening a task, test, finding or diff should take the user to the corresponding item, with a route back to its source. Preserve the selected phase while the team continues. Keep run-wide decisions and progress separate from the phase being inspected.

| Surface | What belongs there |
| --- | --- |
| Header | Run name, state, elapsed time, Goal, Messages, Ask Mango, Needs you count, Pause, Resume and Stop as applicable |
| Ask Mango | Private questions, source links, screenshot selection, comparisons and explicit transitions to editable drafts |
| Messages | Recipient, scope, attachments, delivery status and steering when available |
| Your review | General feedback, line and screenshot comments, draft batches, response and verification status |
| Overview | Current phase, completed tasks, outstanding decisions, verification summary and direct links to the next action |
| Plan | Editable proposal, changes between revisions and approval actions while waiting. During execution, show phase order, dependencies and reasons for blocked work. |
| Tasks | Switch between the list and dependency graph. Each task shows its owner, status and elapsed time. The selected task opens its report below, with direct links to checks, changed files, captures and chat. |
| Results | Summarize changes, verification and the next decision. Show the selected phase's screenshots, test output and worker reports below the acceptance criteria. |
| Changes | Task, phase or run diff with contributors, comment drafts and revision selection |
| Reviews | Rounds, grouped findings, explicit rechecks, user feedback, remaining blockers and exceptions |
| Artifacts | Optional run-wide gallery grouped by type, with phase and type filters, before-and-after previews and links to the source. Back restores the previous view, selection and scroll position. |
| Activity | Searchable event history within the retained run log, filtered by worker, phase or event kind |
| Team and usage | Live status, assigned task, agent, model, chat link, elapsed time, turns, tokens and available costs |

**Exit test.** With the task report open, move from a finding to its diff and back, answer a pending question, verify a fix and inspect its earlier review. Repeat at 960 × 600 using the keyboard. Changing views must preserve draft comments, avoid spending turns and keep the live phase reachable.

### Show what each agent is doing

- [x] Derive live status from [structured agent events](app/agents/types.ts), the active task and outstanding decisions. Examples include “Editing LoginForm.vue”, “Running tests”, “Waiting for API contract” and “Reviewing 8 files”. Use counts only when the event supplies them. Fall back to the task title.
- [x] Prefer decisions and errors over tool activity. Clear stale activity when a turn ends. Show the last update for disconnected environments. Never use an extra model call to summarize status. Redact secrets and avoid showing raw command lines in the sidebar.
- [x] Make progress explainable. Show completed tasks out of total, current review round and checks passed out of required. Preserve the active selection across updates. Selecting an agent opens its chat. Selecting a hold opens its decision or evidence.
- [x] Keep secondary views in an overflow menu on narrow screens. Collapse team activity into the existing compact panel. Preserve keyboard navigation, focus restoration, readable text labels and visible status marks in both themes. Make every graph, annotation and review action usable without a mouse.
- [ ] Use the existing design tokens, ripeness indicators, overlays and dialogs. Follow [DESIGN.md](DESIGN.md) and the [repository UI process](AGENTS.md). Localize new desktop strings in English, German and Russian. On mobile prioritize decisions, task status, results, messages and the existing run controls.

## Delivery and verification

### Release order

| Increment | Deliver together | Release when |
| --- | --- | --- |
| A · Team setup and trust | New run redesign, [shared transcription and attachments](#voice-transcription-and-attachments), [Start from anywhere](#start-from-anywhere), saved run compatibility, milestones 1–2 and live team status | All four sources open editable drafts. Existing runs resume safely. A required unresolved check cannot silently close a new phase. |
| B · Coordination | Milestones 3–4, optional [Plan first](#plan-first) and Needs you | Implementation waits for approval when selected. A blocked task leaves unrelated work running. Desktop and phone agree on the accepted answer. |
| C · Parallel editing | Milestone 5 and integration evidence | Interrupted integration recovers without duplicate changes or lost edits. |
| D · Human review | Milestone 6, Changes, Reviews and Artifacts | One feedback batch can be traced through fixes and verification. |
| E · Workflows | Milestone 7 | All supported sequences validate, resume and honor their permissions. |

Keep Shared as the initial workspace mode. During increment A, serialize new shared-folder assignments when disjoint writes cannot be established. Do not rely on higher worker counts alone to make editing safe.

### Engineering checklist for each increment

- [ ] Verify **Dictate** and **Attach files** in every new or changed composer, including replies, dialogs and compact layouts. Run the [shared input tests](#voice-transcription-and-attachments) before shipping that surface.
- [x] Keep all durable state in the run record or referenced artifacts. Use pure, plain-Node-testable helpers for scheduling, validation, message routing and closure. Bound stored text, attachments, task counts, review rounds and extra turns. Never use the rolling activity log as the source of a decision.
- [ ] Maintain the single-driver rule, remote revisions, fresh phase context, stop and pause semantics, one repair request and no automatic retries. Keep user steering ahead of new work. Test interruption before and after every external write.
- [x] Update the Rust command registration, [typed IPC contract](app/types/ipc.ts), [preview backend](app/composables/useBackend.ts) and caller together where new commands are needed. Validate paths and refs at the execution boundary. Respect unsaved editor changes, console hiding on Windows and existing credential handling.
- [x] Update the [simulated team](app/utils/mockTeam.ts), coordinator preview and mobile mocks. Exercise the same run fixtures through desktop, coordinator and mobile. Test older saved records, malformed agent replies, reconnects and two clients answering one question.
- [x] Keep [GitHub tracking](app/utils/orchestrationTracker.ts) optional. Preserve issue edits, closed-issue skips, verified push destinations and push-only recovery. Do not publish private decisions, local paths, raw logs or attachments. Use local fixtures for external writes.
- [x] Add regression coverage to [engine tests](tests/orchestrationEngine.test.ts), [message tests](tests/orchestrationMessages.test.ts), [review grouping](tests/reviewFindings.test.ts), [remote records](tests/sharedRuns.test.ts), [coordinator tests](tests/coordinator.test.ts) and [view tests](tests/orchestratorView.test.ts) as each surface changes.
- [x] Run `pnpm nuxt prepare`, `pnpm vue-tsc --noEmit -p .nuxt/tsconfig.app.json` and `pnpm test`. In `src-tauri`, run `cargo test`, `cargo build` and `cargo check --target x86_64-pc-windows-msvc`. Retain macOS CI coverage.
- [ ] When shared coordinator code changes, run `pnpm coordinator:check` and `pnpm coordinator:build` before the full suite. Commit the rebuilt resource. Verify the bundled coordinator in a scratch environment. For mobile changes, follow [mobile guidance](mobile/AGENTS.md) and run its typecheck and tests.
- [ ] Run the simulated scenarios in `pnpm dev` at 1440 × 900 and 960 × 600 in both themes. Check keyboard-only interaction, an empty run, a long run, blocked work, no screenshots, missing usage data and a read-only remote run. Exercise native Git and CLI behaviour in disposable projects.
- [x] Update the [Orchestrator guide](docs/guide/orchestrator.md), [feature inventory](docs/guide/features.md), [mobile guide](docs/guide/ios.md), shortcuts and repository guidance as the corresponding features ship. Include migration behaviour and what each setting costs in extra turns.

## Design references

- [Orca orchestration](https://orca.dev/docs/cli/orchestration) informs the task dependency model, worker placement, messaging and decision handling. [Orca's status updates](https://orca.dev/docs/cli/worktree-checkpoints) inform the compact activity display.
- [Orca diff annotations](https://orca.dev/docs/review/annotate-ai-diff) and [Conductor's review flow](https://www.conductor.build/docs/guides/review-and-merge) inform anchored feedback, batched revisions and the readiness summary.
- [Claude Code agent teams](https://code.claude.com/docs/en/agent-teams) inform dependency release, teammate communication and completion checks.
- [OpenAI Symphony](https://openai.com/index/open-source-codex-orchestration-symphony/) informs workflow definitions and evidence delivered with completed work.

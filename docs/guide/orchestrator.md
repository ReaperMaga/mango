# Orchestrator

Give Mango a goal. One lead plans the work in phases, assigns tasks, integrates changes and owns the result. Add workers for parallel tasks and reviewers for independent checks. You can ask about progress, steer the lead, or require your approval before the team edits files.

Use **Expand goal** in the top right of the goal field for more writing space. **Collapse goal** restores the original height. You can also drag the bottom-right corner. If you try to start with an empty goal, Mango focuses the field and explains what to enter.

## The team

The starting draft has just the **lead**. With zero workers the lead does the work. **Enable workers** proposes two. Choose 0–8 in total. The count is also the maximum number of concurrent worker assignments. Idle workers use no turns.

Workers are generalists. A numbered worker takes one task at a time and can take another when its work is ready. Its first assignment creates its chat. Set the agent, model and effort once, or split the count into groups under **Advanced**. This lets you mix models without writing job descriptions for individual workers.

Add up to eleven **reviewers** independently of that count. Each has a name, focus, instructions, agent and model. **Generate reviewers** uses an agent turn to propose reviewers from the goal and attachments. Inspect the suggestions before adding them to the list or replacing existing reviewers. The lead and workers stay as configured.

Each reviewer has five **strictness** levels. Higher levels ask for more scrutiny and can lead to more fix rounds and higher usage.

- **Relaxed**: raises only what breaks the phase's goal or loses data; only a blocker holds the phase for a fix.
- **Fair**: real defects and a few useful minors; blockers and majors hold the phase.
- **Strict** (the default): everything wrong within its focus, edge cases included, and it runs the build, the tests and the app; blockers and majors hold the phase.
- **Very strict**: as strict, and every finding of its own holds the phase, minors too; it does not approve while one is open.
- **Relentless** adds isolated tests for invalid input, simulated failures, concurrency and boundary values. Anything the reviewer cannot verify is a finding.

**Review rounds** limits review and fix cycles per phase. Zero skips automated review. A finding at the reviewer’s threshold overrides an approval. For example, a Strict reviewer who approves a phase while reporting a major defect still requests changes. Only that reviewer can mark the finding fixed by explicitly rechecking its ID after a repair. Omitting the finding or lowering its severity leaves it open.

At the round limit, Mango checks the phase requirements. In a standard run, you can increase the limit while paused or record an exception when the decision offers it. An exception applies only to the current revision. Deferring a finding leaves it unresolved.

Required workflows pause on unresolved findings, even when the option to continue after blocked reviews is on.

## Set up a run

Open the Orchestrator from **New chat ▾ > Orchestrator** in the sidebar, the project's menu, the command palette (**Open the Orchestrator**) or <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd>. It opens as a tab beside the chats, one per project. A new draft starts with only the lead.

During setup, close the tab or use the **×** on the sidebar row to hide the draft. Reopen the Orchestrator in that project to pick up where you left off. Once the run starts, closing the tab leaves the team in the sidebar.

1. Give the run an optional name. In **Goal**, describe the outcome and how to check it. Attach examples or screenshots.
2. Choose a workflow, a lead, workers and reviewers. Select the workspace and check the branch. Decide whether to commit after each phase.
3. Choose permissions. In **Ask first**, open the relevant chat for tool approvals. **Full auto** lets agents edit files and run commands unattended. Running inside the environment needs Full auto.
4. Choose required tests, how blockers affect completion, and any sign-off points. Enable **Plan first** if you want to review the plan before implementation.
5. Select **Start** or **Create plan**. The setup shows any missing requirements. Starting uses the chosen agents’ quota.

### Start from existing work

Create a draft from a chat message, a linked issue, a failed CI job or a Planner item. Check the preview, project and branch. Importing keeps a snapshot and a link back to its source. It leaves branches, source items, CI and GitHub publishing settings alone. Selected CI output becomes a redacted text attachment. Check the preview for private information before sharing it with an agent.

If there is a draft, preview the combined goal before appending. Appending replaces the previous source link. If work is already running, open the active run or copy the proposed goal. Nothing is sent to that team automatically.

### Dictation and attachments

Drag the bottom-right corner of a goal or message field to give the text more room. The attachment and dictation controls stay below the text.

Use **Dictate** or <kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>Shift</kbd> <kbd>Space</kbd> in a focused composer. Set up the local model in **Settings → Voice**. Stop to insert editable text at the selection, or press <kbd>Esc</kbd> to discard the recording. Audio stays on the device. Read the transcript before submitting. Dictating never starts a run or sends a message.

Use **Attach files**, paste a screenshot, drop files or choose available captures. Review the recipient and remove anything unnecessary before sending. Wait for preparation to finish. Remote attachments are copied to the environment. Removing an attachment from a draft leaves its prepared copy there. Goal files are available to the team. Files attached to a question, message or review travel with that item.

### Plan first

With **Plan first** off, the lead can include worker tasks in its initial plan. Mango checks file scopes, worker groups, dependencies and acceptance criteria before using them. A phase with a valid split can start without another lead turn. An empty list means the lead chose to do the work alone. Missing or invalid assignments go back to the lead for that phase.

Before dispatch, Mango checks the saved split against the current requirements, trusted issue edits and earlier changes. It keeps independent assignments where possible and asks the lead to replace affected tasks and their dependents. A missing or truncated workspace diff can require a new split. Tasks already started keep their reports and worktrees. A question that leaves the plan unchanged does not, by itself, trigger a new split. Mango rechecks queued assignments before asking for another split. Editing a tracked issue can refine the scope, but it cannot remove mandatory workflow checks, instructions or sign-off. An explicit requirement to use workers still applies to diagnostic stages.

Turn **Plan first** on with a Codex lead for read-only planning. In **Needs you**, review the phases, checks, planned edits and dependencies. Approve the exact revision, request changes, or edit the proposal on desktop. Plan revisions can cost another planning turn. While approval is pending, the lead handles steering and corrects unreadable planning replies in read-only mode. Implementation, worker worktrees and publishing wait for approval. Approving leaves the run’s permission mode untouched.

A changed scope can require a new approval. Mango asks the lead to refresh affected assignments in a read-only turn before presenting the revised plan. Completed work stays in the record. Feedback follows a matching task key or stays with its phase if the task is removed. A stale answer cannot approve a newer proposal. Closing the window and resuming cannot skip the decision.

### Workflows

Choose **Build a feature**, **Fix a bug**, **Research**, **Code audit**, **UI development** or **Refactor**. Research and audit require Codex in every role and disable edits and publication. Preview the stages and required outputs, reorder stages, add instructions and checks, or request sign-off at particular stages. Changes need a verification stage before delivery.

For small changes, the lead can plan one phase. Diagnostic stages such as reproducing a bug, identifying the cause or synthesizing research normally go straight to the lead unless the plan or stage calls for workers. Investigation reports cite sources and uncertainties. Implementation reports describe changes, verification reports give observed results, and review reports account for findings. Required stages, checks, reviewer rounds and sign-offs still apply.

Save named workflows locally or preview JSON definitions under `.mango/workflows/`. A definition has `version` set to 1, an `id`, a `name`, a `readOnly` flag and an ordered `stages` array. Each stage has a known `type` and optional `instructions`, `checks` and `signOff`. Mango validates the definition and saves a copy with the run. Editing the definition later leaves that run intact.

### Worker workspaces

**Team** shows active workers and why a slot might be free. Expand a waiting task in **Tasks** to see why it waits: a pending decision, a prerequisite, overlapping files, a shared resource or no free worker. When the record names the task that holds the files, the resource or the prerequisite, the reason links to that task, also in another phase. In the graph, a step waiting for files or a resource links the step that holds them. Mango prioritizes longer dependency chains and fills free slots as work finishes, including during a GitHub phase. GitHub runs recheck issues and the active branch before dispatching more work.

With a Codex lead, turn on **Review reports during work** to let the lead check completed reports while other workers finish. It can prepare checks and suggest how to divide the next phase. This costs up to one additional read-only turn per phase. Mango saves the notes for integration and planning. All required checks and reviewer rounds still apply.

**Shared** uses the project folder. Mango schedules independent tasks together and serializes overlapping or unknown file scopes. Use Shared with existing edits, non-Git projects, Unity Version Control or Lore.

**Isolated** uses a linked Git worktree per worker task. **Hybrid** shares independent work and isolates risky scopes where possible. Both need Node.js 20 or newer and a clean Git repository root with a commit. Ignored files such as a local `.env` stay in the original folder. Prepare any required dependencies separately.

For independent phases, choose **Isolated**, **Plan first** and at least two workers. In the proposed plan, review which phases may start alongside their predecessor. Use **Edit** to change that choice before approving. Spare workers can start the next phase in separate worktrees when both phases declare disjoint file scopes and resources. A sign-off between phases, an ordered workflow, GitHub tracking or an enforced delivery policy keeps phases sequential.

Mango integrates and reviews phases in order. An early task stays on its original commit. Before applying it, Mango checks the preceding phase’s saved checkout and rejects changes to the task’s declared inputs or outputs.

Mango records the base and proposed changes, then applies compatible changes one at a time without staging them. Dependent tasks receive integrated inputs even with automatic commits off. A changed base, external edits or a conflict can pause the run. Worktrees are retained for inspection. Use the existing Git worktree controls to remove a tree when you no longer need its edits.

For overlapping changes, compare the worker’s proposal with the project in **Changes**. Resolve the conflict in the project folder and save your files. In the blocked task, choose **Check saved files**, then **Use these files**. Resume verifies the exact snapshot and leaves the worker patch unapplied. Set aside unrelated edits first. A changed branch or commit requires restoring the original base.

## Blocked Codex reviews

Mango asks reviewers to check project code and use isolated local tests with synthetic data. If Codex flags a turn for possible cybersecurity risk, Mango pauses by default. Open the affected chat for the provider's Daybreak guidance.

For runs without workflow requirements, to keep a run moving without those reviews, turn on **Settings → Continue after blocked reviews** for that run. You can do this before starting or while paused. If already paused, select **Resume**. Mango records each blocked review as **Incomplete (Daybreak)** without retrying it or granting approval. Other reviewers still finish their checks. Earlier unresolved findings can still hold the phase open. This option also works for runs driven in an environment. A blocked lead or worker still pauses the run.

## While it runs

Select a phase to inspect it. The **Back** arrow beside the phase title returns to the previous view.

**Tasks** shows one progress segment per task. Each row lists the owner and status. Expand it to read the brief, see what’s holding up the work or open the worker’s report. Switch between **List** and **Graph** without losing your selection. A free worker can take an independent task while another waits for a decision. A dependent task waits for its inputs to be integrated.

Open the worker’s chat to see its tools and permission prompts. **Team** shows live activity when available. Run usage lists elapsed time, turns, reported tokens and costs. Missing usage stays unknown. Compact windows put secondary views in the view menu.

New runs keep a bounded history of attempts on both desktop and environment drivers. A worker reservation alone does not start an agent timer. Wall time includes pauses between the start and end of a run. Active time excludes pauses. Agent time adds up observed turns, so two agents working together for a minute can account for two minutes of agent time. Overlap counts that shared minute once. Operations such as integration and CI are timed separately.

The history keeps at most 512 attempts within 128 KiB. Earlier runs can have no timing history, and long or interrupted runs can have gaps. You can still inspect individual measured intervals when history is partial. Whole-run agent time, turns, usage and time to first implementation remain unknown in that case. An interrupted attempt with no known end contributes no duration. A stale remote copy freezes at the last confirmed snapshot. Reading it leaves ownership with the driver.

**Reviews** lists open findings first. When findings have different statuses, select a status to filter the list. Expand a finding to see the reviewer’s explanation, linked files, follow-up tasks and rechecks. Below the findings, open a review round to read the verdicts and the lead’s reply. The latest round appears first.

When the lead fixes or rewrites a phase, Mango counts it as a material change. Earlier evidence in the phase becomes stale and its checks go back to unverified. Each reviewer who asked for changes reviews again, and tests must run again to count. Reviewers who approved are called back only if you turn on **Settings → Recheck approvals after fixes** (off by default), because nearly every fix changes a file they saw and each recheck is another review turn.

Reviewers check their own findings. A missing finding in a later reply stays unresolved until the reviewer explicitly confirms its fix. If a reviewer requests changes in the first round and also lists their own deferred findings from earlier phases as fixed, Mango keeps the new findings and leaves the earlier ones deferred. Ambiguous references trigger a request for correction. Duplicate reports are grouped for display. A group stays open while any report remains open. The lead can fix issues directly or delegate one batch of repairs per round.

Lowering a reviewer’s strictness leaves existing blockers in place. If a Strict reviewer approves a phase but reports a major defect, the defect still blocks it. If a review stalls below five rounds, open **Settings**, raise **Review rounds**, then select **Resume** to authorize another repair and review. Requesting a rewrite at sign-off invalidates the previous approval. The new revision needs a fresh review within the same round limit. After five rounds, Mango disables rewrites that would require a sixth review. Approve only if the requirements are met. Where the run allows an exception, record why you accept it. Otherwise start a new run for the remaining work. Mandatory reviews cannot be waived.

**Needs you** is available in the titlebar, run header and command palette. Open a question, choose an option, answer in your own words or ask for clarification. An answer can unblock a task or sign off a phase. For a tool permission, choose **Review permission in chat** to open the original prompt. An explicitly paused run waits for Resume even after a decision.

**Pause** lets current turns finish. **Stop** interrupts them. **Resume** continues saved work after a pause, failure or restart. While paused you can change models for future turns. The team’s membership remains fixed.

Before opening a worker folder, integrating changes or publishing, Mango checks the assignment or delivery revision again after waiting for saves. A pause, stop, lost ownership, pending feedback or revoked approval can prevent dispatch. Commands already sent can still finish. On restart, Mango checks recorded revisions before continuing. A sign-off rewrite may keep the verified commit if the implementation is unchanged.

### Decide for me

New runs have **Settings → Decide for me** on. The run then does not wait for you. Turn it off to be asked, or turn it on for a paused run and choose **Resume**.

- **Plans and sign-offs** are approved. A worker's question goes back to the worker, who picks an option and says why. The overview marks these decisions **Decided by Mango**.
- **A failed turn** is sent again up to three times, from the second time on in a new conversation. A worker's failed task goes to the lead instead. After a usage limit Mango waits, first 5 minutes and later an hour at a time for about ten hours in all. The header shows when it tries again.
- **A turn that hangs** is stopped and treated as failed after 20 minutes without any sign of life, or an hour while a command runs.
- **A change that cannot be integrated** is tried once more, then handed to the lead.
- **Unmet checks and open findings** go back to the team, with up to five review rounds in a phase. If a check still has no proof, an ordinary run closes the phase with an exception that names it and ends as **Done with exceptions**. A run with a required GitHub workflow never does that: it pauses.
- **Closing Mango** no longer ends the work for good. If you reopen the project within a day, the run goes on by itself. The same goes for a coordinator that stopped in an environment.

Repairs use extra turns, at most 60 in a run. **Pause** and **Stop** always work. A run still pauses when nothing is left to try, when an agent is not signed in, or when Mango cannot tell whether GitHub created an issue. In **Ask first** and the other asking modes, agents still ask you for permission. Choose **Full auto** to avoid that.

### Run graph

Choose **Graph** beside **Overview** to follow the whole run. In a narrow window, open the view menu next to the phase picker. To inspect an archived run, choose **History**, **View**, then **Graph**. The graph inside **Tasks** still shows just the selected phase.

![The run graph of a finished sample run: the Foundation phase expanded with two worker tasks, an early review by the lead and the lead's implementation, and the inspector showing the early review's owner, timing, usage and report](/orchestrator-graph-dark.png){.dark-only}
![The run graph of a finished sample run: the Foundation phase expanded with two worker tasks, an early review by the lead and the lead's implementation, and the inspector showing the early review's owner, timing, usage and report](/orchestrator-graph-light.png){.light-only}

The graph and the graph inside **Tasks** read the same record. Use **Tasks** to work on one phase's assignments. Use **Graph** to see how planning, work, reviews, CI and delivery connect across the run.

The first card is the goal and the last is the outcome. The goal card never shows success by itself; the outcome card says how the run ended and why, for example **No progress** when a check found the goal not met and added no work, or **Limit reached** when the checks ran out. A completion check card reads **Check 1 of 2** in its inspector, and its verdict is the lead's report.

A phase reads **Unverified** in the graph when its checks rest on reports only, even in a run that is done. **Done** in the overview means the phase finished. **Unverified** means no observed or reused evidence backs its checks. The inspector names the step that decides this.

Read from left to right. Solid arrows connect prerequisites to the steps that need them. Dashed arrows show recorded sequence and dotted arrows show planned work. Expand a phase with its chevron to see parallel assignments, review rounds and retries. A ready step can still be waiting for dispatch. Mango marks work as running once it observes dispatch, including on a resumed legacy run in this window. A permission request changes that step to waiting. Remote snapshots can be stale and older runs may lack timing history.

Select a step to see its owner, timing, evidence, file scope and links to related steps or the original task, results, review, decision or chat where available. **View decision** focuses the selected pending question in the inbox. For a conflicted integration, **View changes** opens the worker’s saved proposal when available. If a revised issue fails to sync, the blocked phase links to the recorded update when available. A reported check is a claim by the team. An observed success requires recorded evidence. The inspector labels each piece of evidence the same way as **Results**, with its exit code and measured duration where recorded. Reused evidence links to the phase it came from.

![A review finding selected in the graph: the reviewer's round with three findings, each leading to a fix, and the inspector listing the finding's description, its fix, the file scope, and the recheck in round 2 that came after it](/orchestrator-graph-review.png)

Each retry is a separate attempt. A card shows **Attempt 2** after its status, and its inspector names the retry. Earlier attempts stay in the graph and keep their own timing. A finding links its fix and the reviewer's recheck, so a review loop reads as finding, fix, recheck.

The toolbar says how fresh the graph is. A run this computer drives reads from its own record. A copy of a remote run is a **Remote snapshot** while it is current. It reads **Remote data may be outdated** when the environment could not be read, the copy is behind the saved one, or a running run has sent nothing new for a while. It reads **Freshness unknown** when Mango cannot tell. A copy that may lag shows the last saved state and marks running steps as unknown instead of guessing. **Partial history** means some attempts of an older or long run were not recorded.

**Timing** lists the longest measured steps and the estimated critical path, counted in steps. Durations come from recorded attempts. Where they are missing, the estimate uses dependencies only, and totals that would undercount are left out.

The graph filters credential labels and common disclosures in English, German and Russian before shortening excerpts for nodes, search and the inspector. The run title is read-only while Graph is open. Switch back to Overview to rename it. Filtering leaves the saved text unchanged and can miss unusual phrasing. Keep secrets out of team messages and reports. The graph leaves out private Ask Mango conversations.

- Drag empty space or scroll to pan. Hold **Ctrl** or **Cmd** while scrolling to zoom. **Fit graph** shows the whole run if the labels fit. On wider runs it shows a readable area around the selected or active step. Choose **Fit whole run** or press **0** again for an overview. **Reset view** returns to the start at actual size.
- Search by title, step type, status or owner. Press **Enter** to reveal a match even inside a closed phase. **Outline** lists the visible steps and their inputs.
- The active and blocked counters cycle through current steps. Earlier attempts stay visible after a retry without counting as current blockers. **Follow active work** keeps active work in view until you pan or zoom manually. If it moves the focused node off screen, keyboard focus follows the active step.
- Use **Highlight** to trace inputs, dependents or the estimated critical path. For a closed phase, inputs and dependents include the connections crossing its boundary. The estimate uses recorded durations when available and otherwise uses dependencies. **Timing** links back to the longest measured steps. If history is partial, Mango omits totals that would undercount the work. **Tab** stays in Timing until you close it. **Esc** returns focus to the button.
- With the keyboard, **Tab** reaches the toolbar, then one step of the graph. Arrow keys move between steps, **Home** and **End** go to the first and last, and **Enter** or **Space** opens the inspector with focus on its heading. **Esc** closes it and returns focus to the step. **/** jumps to search.
- Press **Esc** to close the inspector. Use **Back** to return to the previous view. See [graph shortcuts](./shortcuts.md#orchestrator-run-graph).

![The Orchestrator at the minimum window size of 960 by 600: the phase picker and view menu above the graph, and the inspector beside the selected step](/orchestrator-graph-narrow.png)

Graph is read-only. Viewing a run never starts a job, takes ownership or saves your camera position to the run. Make decisions in **Needs you** and use the run header for pause, resume or stop.

### Completion and recovery

After the phases finish, the lead checks the goal. A positive check can supply the final summary in the same turn if it covers the result, how to try it, checks and limitations. With **Commit after each phase** enabled, an ordinary run keeps the wrap-up turn to commit any remaining work before the final push. Managed workflows have a separate delivery audit. Mango also requests a separate summary if the report is insufficient, findings remain open or verified pull request links are missing. Pending messages still take priority. A report alone never proves a test passed.

If the lead reports missing work without adding a phase, Mango pauses as **Incomplete**. The overview shows the reason and the lead’s explanation when available. Mango withholds the final summary, final push and run issue closure.

![An incomplete sample run in the graph: the completion check leads to the outcome card, and the inspector reads Incomplete, No progress, and the lead's report of what remains unverified](/orchestrator-graph-incomplete.png)

If the last allowed check adds work, no check remains to verify it. An ordinary run finishes the added work and pauses. A managed run pauses before publishing the first added phase. Later phases in that batch stay pending because they depend on delivery of the first. Earlier publications can already exist. **Resume** alone leaves the hold in place. Revise the goal or request a new phase to start a new check cycle. The team must still meet all review and delivery requirements.

If you fixed the problem yourself, or a paused older run lacks a verdict, **Recheck goal** uses the one remaining check when available. The check costs one lead turn. A pass can cost a further summary turn if the report is insufficient or a final commit is needed. On the phone, confirm the recheck on the team screen. The check cannot add phases. If it proposes work, the run stays incomplete and shows the proposed titles so you can request a follow-up. A failed or unreadable reply leaves the goal unverified. Review the failure details before continuing.

A message during a check takes priority. The team handles it before checking again if a check remains. A check that already started counts toward the limit. Mango saves which revision passed, so changed work cannot use the old verdict after a restart. A pending push survives a temporary hold such as a new sign-off requirement.

For more work, edit the goal or use **Messages** to request a specific change, for example “Add a phase to test saved quantities after reload.” Then choose **Resume**. On the phone, send the follow-up to the paused environment run and confirm Resume. A changed goal or an added follow-up phase starts a fresh cycle of up to two checks. A question alone cannot reset the limit. Each new turn uses quota. Reopening the run leaves it paused, unless **Decide for me** is on. With **Plan first**, a follow-up phase approved without worker assignments stays with the lead.

Mango reserves the manual recheck before sending it. If preparation fails before dispatch, the authorization remains available. If the turn may have started, a stop or a lost driver consumes that authorization. Resume cannot replay it. Unreadable saved verdicts cannot restore spent checks. If the last check was consumed, start a new run or send revised requirements.

**Done with exceptions** identifies an accepted exception or a skipped phase alongside completed work. If every phase was skipped, the run ends unverified. **Ended unverified** flags missing proof, such as an incomplete review, a deferred finding at the reviewer’s threshold or an old run without a reliable final check. **Earlier runs** keeps these outcomes separate from pauses, stops, interruptions and failures. Start a new run to verify work from a closed record.

### Phase results

**Results** starts with the phase status and a short summary. Use **Show all** to read a longer summary. Deferred work, accepted exceptions and changes after review appear just below it. Expand a check, test or report for its evidence. **Open task** takes you to the assignment. Use **Compare results** to inspect another completed phase without leaving this one.

A required automated test needs a matching command and an explicit successful process exit from the agent tool. An agent's report, a background launch or a command that allows no tests cannot establish a pass. A narrower command with extra arguments cannot satisfy a broader requirement. Interrupted or partial evidence stays unverified after a restart. If the agent's tool leaves the exit unclear, Mango cannot verify a pass. The check must run as its own command in the project folder, and it must be the last thing the turn runs: an edit or another command after it, or a chained or piped command, does not count. Mango tells the lead this when a check is required. A manual check needs human confirmation.

### Evidence and reuse

Each check lists its evidence with a label:

- **Observed**: a test command the agent ran in the foreground, with a successful exit.
- **Failed**: the same, with a failing exit.
- **Reused**: an earlier successful observation of the same command, recorded with a fingerprint of its inputs. **Reused from** opens its source phase.
- **Reported**: the team says it checked, without a recorded run. A report never counts as a pass.
- **Confirmed by a person**: a manual check you confirmed.
- **Stale**: recorded before the phase changed, or replaced by a newer run of the same command.
- **Interrupted**: the command was stopped before it ended.
- **Unavailable**: no exit was recorded, the command does not match the check, or the check is gone.

Mango never runs a check itself. Reuse only saves a repeat: when a test command already passed in a foreground run, Mango tells the next job about it only if the content it ran against is provably identical, by a fingerprint taken right before the job. If the fingerprint is missing or differs, nothing is offered. The earlier pass is recorded as **Reused** only when the agent did not run the command again and the fingerprint right after the job is still the same. A reviewer told about an earlier pass may still reproduce it. A newer run of the same command replaces the earlier evidence, whether it passes or fails.

Only observed and reused evidence gets a pass mark. Each row shows who recorded it, when, the revision, the command with its exit code and duration, and a summary. Mango masks credentials in commands and summaries before showing them. Test runs without a check appear under **Other observations**.

If a requirement is unmet, inspect its evidence, request changes or accept with a reason where allowed. An exception stays visible separately from a pass. A held phase prevents the next phase, issue closure and push.

In **Changes**, choose a task, the phase or the entire run to see changed files and line counts. Expand a file to read its diff and feedback. A file link from a finding opens the matching diff when available.

Select a recorded source or base commit to open the Git log. For a run imported from CI or an issue, the source link returns to that job or issue. Isolated proposals and integrated changes have separate bases. Shared changes may have several contributors. Missing, binary or oversized diffs can have limited detail. Snapshot capture requires Git and Node.js 20 or newer.

Artifacts are files and evidence produced by a run. Open a capture in **Results** or browse phases in **Run gallery**. Compare a before-and-after pair or select multiple images. Earlier captures keep their original revision when available. The run can show an unavailable capture if saving or loading it failed.

### Give feedback

Use **Your review → Add feedback** for a general note about the run, phase, task or file. Choose a priority. You can also select a line or range in a diff, or mark a point or rectangle on a screenshot. Preview and send the drafts together. The lead receives one batch. Follow each item from open to addressed, then verify it or dismiss with a reason. If the original anchor is outdated, attach a new draft to the current evidence. A closed phase keeps its original result.

To revisit a previous run, open **Earlier runs**, choose **View**, then select **Results** on a phase. Older runs show the reports they already saved.

### Steering a run

Use **Ask Mango** for a private question such as “What is Phase 1 doing?” or “Show me the screenshots from Phase 2.” The local view uses saved reports and captures without an agent turn. An optional Claude Code or OpenCode model uses quota when you ask (OpenCode's, its provider's). It receives a bounded run summary, recent exchanges with that model and the attachments you choose. It cannot run commands or change the run. Private history lasts for this window. Select **Message lead** or **Add to review** to prepare a draft. Check the text, recipient and selected files before sending.

Use **Messages** to give the lead instructions, message a particular teammate or address the whole team. Attach a task for context. A direct message reaches the recipient on their next turn. Team announcements leave idle agents idle. The optional extra-turn limit allows bounded questions between agents and can spend additional quota. Unresolved questions come back to you.

**Send** queues an instruction. **Steer now** can also reach the lead’s active turn when supported. A note to the lead can change priorities while keeping the goal intact. Use **Edit goal** for a changed outcome and review the proposed text before saving. Sending a follow-up to a finished run can restart work and spend quota. Archived runs stay available for reading.

## Required GitHub workflow

Put workflow instructions on separate lines in **Goal**. For example, the following goal requests an issue for each phase and delegated task, plus one pull request per phase.

```text
Build the notification service.
Create GitHub issues before committing changes.
Divide all work into individual issues.
Commit and push all completed changes.
Always create pull requests.
Never push directly to main.
```

Mango stores the original instructions and the workflow choices with the run. The lead, workers and reviewers receive them with each job, including after a conversation resets. Replacing the goal keeps existing workflow requirements. Explicit switches in team messages such as “Do not push” update the saved policy. Issue edits and agent replies cannot authorize publication.

For German goals, use explicit commands on separate lines. For example, `GitHub Issues erstellen`, `Committen und pushen` and `Immer einen PR erstellen` request the same publication steps. Use `Nicht pushen` to handle publication yourself. Questions and descriptions do not grant permission. Use English for the additional options below.

- `Repository: owner/name` checks the project against the named repository. `Base branch: develop` selects the starting branch. Otherwise the first PR targets the repository's default branch.
- `Use dedicated branches` requests a new branch for each phase. Requiring PRs also requires phase issues and dedicated branches. Asking only to push does not turn on issue creation.
- `Do not commit` leaves commits to you. `Do not push` leaves pushes to you. When a PR still requires that step, the run pauses until you perform it on the indicated branch and choose **Resume**.
- `Require code review` requires a reviewer on the team and review rounds above zero. `Tests must pass` requires a successful report with evidence from the lead. `CI must pass` additionally checks GitHub check runs on the submitted commit. Missing, pending or failed check runs pause the phase.
- `Enable automatic merging` lets Mango merge the verified PR at its reviewed commit. Merging is off by default. `Never auto-merge` switches it off.

Start with a clean checkout and a GitHub repository with an initial commit. Mango verifies the open issue and the project's fetch and push URLs, creates `feat/mango-<issue>` at the base commit and checks the active branch before work starts. A later phase builds on the previous unmerged phase's branch. Review fixes stay on the phase branch. Work added after completion gets new phases, issues and PRs.

For these workflows, all findings need explicit resolution by the reviewers. If the review limit is reached, Mango pauses with the issue open. Increase **Review rounds** if another round is needed. A blocked review cannot count as approval. A lead's report alone cannot establish that a commit, push or PR exists.

Mango verifies each integration commit, checks the destination and publishes the exact commit to the dedicated branch. It creates or recovers the PR and checks its repository, source branch, base and commit before closing the issues. **Resume** repeats the outstanding checks. Final success requires a positive completion check and another verification of every phase. An older run that already started work without this evidence needs a new run.

### Waiting for CI

When the goal asks for CI or GitHub checks, the run's **Settings** offer **Wait for CI**: off (the default), 5, 10, 20 or 30 minutes. With the wait off, Mango reads the commit's checks once, and anything but a full pass pauses the phase.

With a wait set, Mango reads the checks of the pushed commit until they pass or the time is up:

- A failed check, or checks that belong to another commit, end the wait at once and pause the run.
- Pending checks, no checks yet and an incomplete listing from GitHub are read again until the deadline, because checks often appear a little after a push.
- If checks are still pending at the deadline, the wait ends as timed out and the commit stays unverified. No checks at all, or a listing that stayed incomplete, also pause the run with that reason.

The deadline is fixed when the wait starts and saved with the run, so a restart does not extend it. Pause, Stop, a message to the team or a revoked plan approval interrupt the wait; **Resume** goes on waiting for the same commit until the same deadline. A pass is checked again against the commit, the branch and the pull request before anything goes on. Waiting never publishes or merges anything and spends no agent turns.

The phase's **Results** show the wait under **Delivery**: its state, the time waited out of the limit, the short commit, how many checks are pending and the names of failed checks. The CI step in the graph and its inspector show the same. A wait recorded for an older commit is marked as such and does not decide the current step.

These checks govern Mango's own actions. Agents retain the shell access allowed by their permission mode. Use GitHub branch protections to restrict independent pushes by agents or people.

## Planning on GitHub

**Plan on GitHub** is optional. Only enable it for material you intend to publish. The goal and plan are public to people with repository access. Check them for sensitive content. Approval in Plan first precedes publication.

- Mango opens one issue per phase and a plan issue with the goal and a linked checklist of phases. Only GitHub titles use Conventional Commits. For example, **Navigation** in Mango might appear as **fix(nav): restore keyboard focus** on GitHub. The lead proposes a title for the whole plan even when the goal starts with a URL.
- Each phase issue has a **Goal** section and, when supplied, an **Acceptance criteria** checklist. The team uses these checks when building and reviewing the phase. You can edit the checks before the phase starts.
- Mango requests two labels when it opens an issue, one for its role (`orchestrator: plan` or `orchestrator: phase`) and one for the work (`enhancement` for `feat`, `bug` for `fix`, `documentation` for `docs`, otherwise the commit type). GitHub requires push access to set labels. Later plan edits leave labels alone.
- Before a phase starts, Mango reads its issue again: an edited title or goal is what the lead works to, comments from people with write access to the repository go to the lead as notes (shown under **Notes from the issue** in the phase), and an issue you closed skips the phase.
- Once a phase meets its completion requirements, Mango comments on its issue and closes it. Private conversations, attached files and screenshot annotations stay out of issue comments. If creation was interrupted, check GitHub for the proposed issue. Enter its number in **Needs you** to reconnect a matching issue, or type `retry` only after confirming the issue was never created.

It is chosen in the setup and fixed once the run starts. It needs a GitHub repository among the project's remotes and the GitHub CLI signed in (**Settings > Version control**); the setup says which is missing. A repository on GitLab or another host is not supported yet.

A project with no repository on GitHub yet (no remote, or not a git repository at all) is offered one right under the switch: choose **where** (your account or one of its organisations), the **name** (the folder's name to begin with) and whether it is **Private** (the default) or **Public**, then **Create repository**. A public repository asks once more first. Nothing is made except by that click. The repository becomes the project's `origin`; when the folder already has a commit, the current branch is pushed to it. In a remote project the push happens inside the environment; if git there is not signed in to GitHub, the repository is still made and the setup says what is missing for the push. A project whose `origin` is on another host is not offered one. In the overview the selected phase links its issue (`#12`), the header names the repository and links the run's issue, and when a write to GitHub fails the run goes on and the header says what failed.

### Push the team's commits

Turn on **Commit after each phase** and **Plan on GitHub** to see **Push to GitHub**. Pushing is off by default. Without a required workflow in the goal, enabling this setting publishes all commits on the current branch after each phase and again after the final summary. That includes any commits you made before the run. In this mode, the Orchestrator initializes new Git repositories on `main` and asks the lead to use `main` for the first commit. A project with history keeps its current branch.

Git needs write access in the project's environment. Mango checks that `origin` has a single push URL for the same repository as the plan. It never force-pushes. If a push fails, the run pauses before closing the corresponding issue. Fix the problem and choose **Resume** to retry the push without repeating the team's work. You can also turn off **Push to GitHub** in the paused run's settings to continue locally.

## The team's chats

Each persona works in a chat of its own. The sidebar groups active team chats under the run. Use the arrow to fold the team or the filter to find a chat. A team chat names its persona in the tab strip, and the messages Mango sent read "Task from the Orchestrator". You can open any of them and write in it.

To put away a single chat, right-click its tab and choose **Mark as settled**. It moves to **Settled**. Archived chats go to **Archived**.

When the team is idle, use the check mark on the run in the sidebar to settle all its unarchived chats and close their tabs. Once the last chat is settled, the whole team appears together under **Settled**. Use the same check mark there to bring the team back. This keeps the run's progress and review findings intact. A paused run stays paused until you resume it.

In focus mode the rail has an Orchestrator button with the run's state in its corner; the team's chats stay off the rail, except the one on screen.

## Earlier runs

**New run** puts the current run under **Earlier runs** in the header and starts a new draft. There you can look at an earlier run, restore it (the current one is put away in its place) or delete it, with or without its chats. A run that is deleted leaves its chats as ordinary chats unless you delete them with it.

## Good to know

- A run uses each persona's own account, for every turn. With **Decide for me** off, nothing retries by itself: a turn that fails or is stopped pauses the run with the reason, and **Resume** sends that job again. A worker's failed task is the exception: the lead finishes it when it integrates the phase or its fixes.
- You set the review rounds per phase. The lead can add up to three phases across all completion checks in a run. Each [completion cycle](#completion-and-recovery) allows at most two checks.
- Mango stops a dev server or watcher a few seconds after a reply. For other background work, such as a long build, the agent gets one reminder after 5 minutes. Mango stops work still running 30 minutes after the reply and marks its result unverified.
- Shared workspaces use the current project branch. Isolated task branches remain local. See [Worker workspaces](#worker-workspaces).
- Reviewers are instructed to inspect the work. Use the enforced read-only workflows for research and audit.
- **New conversation each phase** keeps a long run cheaper: each persona starts the phase with a summary of what the earlier phases built instead of its whole history, so its context stays small and costs fewer tokens. The cost is that it re-reads code it would otherwise remember. Switch it off and each persona keeps one conversation for the whole run.
- A run is saved on this computer with the chats (with **Plan on GitHub**, its plan and progress are also on GitHub as issues, but Mango goes on from its own record). In a remote project the run is also kept in the environment, with its team's chats (see below).
- Only the window that has the project drives its run.

## In a remote project

Everything works in a remote project too: the team, **Plan on GitHub**, making the repository, and asking other agents. A provider can be on the team, or be asked, only when **Use in remote environments** is on for it (Settings > Agents, on the provider's page; off by default). Its key then goes over the SSH connection each time an agent starts in the environment and is never stored there, but anyone who shares that environment can read it from the running process: turn it on only for servers of your own.

The run's record travels with the environment, like the chats, so another computer that opens the project sees the run and its progress.

### Where a run runs

A remote project's setup asks **Where it runs**:

- **From this computer**: Mango on this computer drives the run, and the team works while Mango is open here. With Mango closed no new job starts (a turn already under way may finish in the environment), and **Resume** goes on.
- **In the environment** keeps the team working when Mango is closed. The coordinator requires Full auto, Node.js 20 or newer, and each team CLI installed in the environment. GitHub publishing also needs the GitHub CLI signed in there. The setup checks these requirements. Structured questions and messages work through the run itself. Desktop browser tools, the desktop agent-calling service and the user’s MCP servers are unavailable.

The choice can be changed while the run is paused (**Settings** on the paused run).

A run driven in the environment can receive messages, decisions, Pause and Stop from connected devices. Its chats remain read-only during execution. The first valid decision wins. If your connection drops, refresh before resending. Update the desktop and phone together before sharing new runs.

If the coordinator exits unexpectedly, the desktop shows **Interrupted** once it can reach the environment, both coordinator processes are gone and the heartbeat and last save are at least 90 seconds old. The overview shows any remaining completion requirements. **Resume** continues from the last saved run, including queued messages. A completed phase stays complete. The lead may still need to check the goal and write the final summary.

On Linux, if the default temporary folder uses RAM, the coordinator sets `TMPDIR` to `~/.cache/mango/tmp` when that folder is writable and disk-backed. Tools that use a fixed path such as `/tmp` can still consume RAM. Mango leaves existing temporary files alone.

New runs use a versioned format. Started legacy runs keep their original worker assignments and limits. When opening an older unstarted draft with custom workers, review the proposed groups before accepting conversion. Individual worker instructions are replaced by the lead’s task briefs. Earlier reports remain readable.

A run driven from a computer reads **Running on another computer** on the others and can only be looked at there. When that computer has gone quiet for a while, the run shows as paused and **Resume** takes it over from this computer.

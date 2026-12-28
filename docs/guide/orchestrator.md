# Orchestrator

Give Mango a goal. One lead plans the work in phases, assigns tasks, integrates changes and owns the result. Add workers for parallel tasks and reviewers for independent checks. You can ask about progress, steer the lead, or require your approval before the team edits files.

The Orchestrator is a tab beside the chats, named after its run. It has two faces: a page where you set the run up, and the run itself, drawn from top to bottom in the same reading column as a chat. The **Run** tool window beside it shows the team and whatever you select.

## From a chat

**Settings > Agents > Mango Orchestrator in chats** starts off. It applies across projects without a project configuration file. Use a top-level chat in the project window.

- **Ask** creates a draft. Choose **Review and start** in chat to open the setup, check the goal, files, recent conversation and team, and press **Start**.
- **Automatic** starts on direct requests in the composer, including `/orchestrator Add a search field`, “Use the Mango Orchestrator to test the checkout” and “Mach einen Orchestrator für die Suche”. The team uses agent quota. Plan mode and worktree chats still require review because runs operate in the project folder.
- **Off** disables chat access. Existing runs continue.

Mango recognises a small set of direct phrases in English, German and Russian. Use `/orchestrator` for guaranteed routing. With no goal, the command refers to the previous discussion. Mango passes up to six recent text messages to the lead for context, stopping at `/clear`. Remove the source from a draft to remove this context. Attach files to the request itself.

The initial team uses the chat's model and permission mode with one lead, one worker and a UI or code reviewer. An existing draft or unfinished run stays in place. The original chat shows progress and the final summary, which its agent can read on the next turn.

For other wording, an agent can use the built-in `orchestrator_create` tool to propose a draft for review and `orchestrator_status` to check its own current run. Tools cannot choose another project or authorise an automatic start. Subagents, called chats and team members cannot start nested runs.

## The team

Under **Each phase runs like this** the setup draws the team in the order it works: workers side by side, the lead that puts their work together, the reviewers, and the lead again for the fixes. Select a card to change who it is. The dashed cards add someone.

The starting draft has just the **lead**. Without workers the lead does the work. **Add a worker** adds one, up to eight. The number of workers is also the largest number of tasks that run at the same time. Idle workers use no turns.

Workers are generalists. A worker takes one task at a time and can take another when its work is ready. Its first task creates its chat. Each worker card has its own agent, model and effort, so you can mix models without writing job descriptions.

**Add a reviewer** offers ready-made reviewers, a **Domain expert** for a field you name and a blank one, up to eleven in total. Each has a name, an agent and model, a strictness, what to look for and optional instructions. **Suggest reviewers for this goal…** uses an agent turn to propose reviewers from the goal and attachments. Inspect the suggestions before adding them to the list or replacing existing reviewers. The lead and workers stay as configured.

Each reviewer has five **strictness** levels. Higher levels ask for more scrutiny and can lead to more fix rounds and higher usage.

- **Relaxed**: raises only what breaks the phase's goal or loses data; only a blocker holds the phase for a fix.
- **Fair**: real defects and a few useful minors; blockers and majors hold the phase.
- **Strict** (the default): everything wrong within its focus, edge cases included, and it runs the build, the tests and the app; blockers and majors hold the phase.
- **Very strict**: as strict, and every finding of its own holds the phase, minors too; it does not approve while one is open.
- **Relentless** adds isolated tests for invalid input, simulated failures, concurrency and boundary values. Anything the reviewer cannot verify is a finding.

The last card, **The lead fixes what they find**, sets how many review and fix rounds a phase may take. **No reviews** skips automated review. A finding at the reviewer’s threshold overrides an approval. For example, a Strict reviewer who approves a phase while reporting a major defect still requests changes. Only that reviewer can mark the finding fixed by explicitly rechecking its ID after a repair. Omitting the finding or lowering its severity leaves it open.

At the round limit, Mango checks the phase requirements. In a standard run, you can increase the limit while paused or record an exception when the decision offers it. An exception applies only to the current revision. Deferring a finding leaves it unresolved.

Required workflows pause on unresolved findings, even when the option to continue after blocked reviews is on.

## Set up a run

Open the Orchestrator from a project's menu in the sidebar (**New Orchestrator run**), the command palette (**Open the Orchestrator**) or <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd>. There is one run per project at a time. A new draft starts with only the lead.

During setup, close the tab or use the **×** on the sidebar row to hide the draft. Reopen the Orchestrator in that project to pick up where you left off. Once the run starts, closing the tab leaves the run in the sidebar.

1. In the box at the top, describe the result and how to tell that it works. Attach examples or screenshots. The project's name in the heading is a menu: use it to build in another project.
2. In the same box, choose a [workflow](#workflows) and the permissions. In **Ask first**, open the relevant chat for tool approvals. **Full auto** lets agents edit files and run commands unattended. Running inside the environment needs Full auto.
3. Under **Each phase runs like this**, choose the lead, workers and reviewers.
4. Under **How it runs**, decide what Mango settles without you, whether you see the plan first, whether each phase is committed, whether a passing test is required and what workers share. **More options** holds the review rounds, sign-offs, waiting for CI and new conversations.
5. Select **Start**. It creates the plan first when you asked to see it. Anything missing is listed under the box, and selecting a line takes you there. Starting uses the chosen agents’ quota.

The **⋯** beside the heading names the run, imports an issue as the goal and opens **Earlier runs**. A run without a name is named after its goal.

### Start from existing work

Create a draft from a chat message, a linked issue, a failed CI job or a Planner item. Check the preview, project and branch. Importing keeps a snapshot and a link back to its source. It leaves branches, source items, CI and GitHub publishing settings alone. Selected CI output becomes a redacted text attachment. Check the preview for private information before sharing it with an agent.

If there is a draft, preview the combined goal before appending. Appending replaces the previous source link. If work is already running, open the active run or copy the proposed goal. Nothing is sent to that team automatically.

### Dictation and attachments

The box grows with its text. The attachment and dictation controls stay below the text.

Use the microphone or <kbd>Ctrl</kbd>/<kbd>⌘</kbd> <kbd>Shift</kbd> <kbd>Space</kbd> in a focused box. Set up the local model in **Settings → Voice**. Stop to insert editable text at the selection, or press <kbd>Esc</kbd> to discard the recording. Audio stays on the device. Read the transcript before submitting. Dictating never starts a run or sends a message.

Use the paperclip, paste a screenshot or drop files. In a running team's box the paperclip also offers **Pictures of this run**. Review the recipient and remove anything unnecessary before sending. Wait for preparation to finish. Remote attachments are copied to the environment. Removing an attachment from a draft leaves its prepared copy there. Goal files are available to the team. Files attached to a question, message or review travel with that item.

### Plan first

With **Show me the plan first** off, the lead can include worker tasks in its initial plan. Mango checks file scopes, worker groups, dependencies and acceptance criteria before using them. A phase with a valid split can start without another lead turn. An empty list means the lead chose to do the work alone. Missing or invalid assignments go back to the lead for that phase.

Before dispatch, Mango checks the saved split against the current requirements, trusted issue edits and earlier changes. It keeps independent assignments where possible and asks the lead to replace affected tasks and their dependents. A missing or truncated workspace diff can require a new split. Tasks already started keep their reports and worktrees. A question that leaves the plan unchanged does not, by itself, trigger a new split. Mango rechecks queued assignments before asking for another split. Editing a tracked issue can refine the scope, but it cannot remove mandatory workflow checks, instructions or sign-off. An explicit requirement to use workers still applies to diagnostic stages.

Turn **Show me the plan first** on with a Codex lead for read-only planning. When the plan is ready, the run shows its phases and the box says **The plan is ready**. Select a phase or a task to see its checks, planned edits and dependencies in the Run tool window, and change them there on the desktop. **Approve** accepts the exact revision. To ask for something else, write it in the box. Plan revisions can cost another planning turn. While approval is pending, the lead handles steering and corrects unreadable planning replies in read-only mode. Implementation, worker worktrees and publishing wait for approval. Approving leaves the run’s permission mode untouched.

A changed scope can require a new approval. Mango asks the lead to refresh affected assignments in a read-only turn before presenting the revised plan. Completed work stays in the record. Feedback follows a matching task key or stays with its phase if the task is removed. A stale answer cannot approve a newer proposal. Closing the window and resuming cannot skip the decision. **Earlier versions of the plan** in the **⋯** menu keeps what changed.

### Workflows

Choose **Build a feature**, **Fix a bug**, **Research**, **Code audit**, **UI development** or **Refactor**. Research and audit require Codex in every role and disable edits and publication. Preview the stages and required outputs, reorder stages, add instructions and checks, or request sign-off at particular stages. Changes need a verification stage before delivery.

For small changes, the lead can plan one phase. Diagnostic stages such as reproducing a bug, identifying the cause or synthesizing research normally go straight to the lead unless the plan or stage calls for workers. Investigation reports cite sources and uncertainties. Implementation reports describe changes, verification reports give observed results, and review reports account for findings. Required stages, checks, reviewer rounds and sign-offs still apply.

Save named workflows locally or preview JSON definitions under `.mango/workflows/`. A definition has `version` set to 1, an `id`, a `name`, a `readOnly` flag and an ordered `stages` array. Each stage has a known `type` and optional `instructions`, `checks` and `signOff`. Mango validates the definition and saves a copy with the run. Editing the definition later leaves that run intact.

### Worker workspaces

A task that cannot start yet says why on its card: a pending decision, a prerequisite, overlapping files, a shared resource or no free worker. When the record names the task that holds the files, the resource or the prerequisite, select the waiting task and follow the link in the Run tool window, also into another phase. The team list there shows how many workers are active and why a slot might be free. Mango prioritizes longer dependency chains and fills free slots as work finishes, including during a GitHub phase. GitHub runs recheck issues and the active branch before dispatching more work.

With a Codex lead, turn on **More options → Review reports during work** to let the lead check completed reports while other workers finish. It can prepare checks and suggest how to divide the next phase. This costs up to one additional read-only turn per phase. Mango saves the notes for integration and planning. All required checks and reviewer rounds still apply.

**Workers share** decides where tasks are worked on:

- **The project folder**: Mango schedules independent tasks together and serializes overlapping or unknown file scopes. Use it with existing edits, non-Git projects, Unity Version Control or Lore.
- **Nothing, each has its own worktree**: a linked Git worktree per worker task.
- **The folder where it is safe**: independent work shares the folder, and tasks that overlap get a worktree each when they start together. A task that overlaps one already at work in the folder waits for it, so a worktree never starts from half-finished edits.

Worktrees need Node.js 20 or newer and a clean Git repository root with a commit. Ignored files such as a local `.env` stay in the original folder. Prepare any required dependencies separately.

For independent phases, choose **Nothing, each has its own worktree**, **Show me the plan first** and at least two workers. In the proposed plan, select a phase to see whether it **May start while the one before runs**, and change that before approving. Spare workers can start the next phase in separate worktrees when both phases declare disjoint file scopes and resources. A sign-off between phases, an ordered workflow, GitHub tracking or an enforced delivery policy keeps phases sequential.

Mango integrates and reviews phases in order. An early task stays on its original commit. Before applying it, Mango checks the preceding phase’s saved checkout and rejects changes to the task’s declared inputs or outputs.

Mango records the base and proposed changes, then applies compatible changes one at a time without staging them. Dependent tasks receive integrated inputs even with automatic commits off, and what the team itself left uncommitted in the project folder is part of what a new worktree starts from. A changed base, edits of your own made while no one worked in the folder, or a conflict can pause the run. Worktrees are retained for inspection. Use the existing Git worktree controls to remove a tree when you no longer need its edits.

For overlapping changes, select the blocked task and compare **Worker proposal** with **Integrated changes**. Resolve the conflict in the project folder and save your files. Then choose **Check saved files** and **Use these files**. Resume verifies the exact snapshot and leaves the worker patch unapplied. Set aside unrelated edits first. A changed branch or commit requires restoring the original base.

## Blocked Codex reviews

Mango asks reviewers to check project code and use isolated local tests with synthetic data. If Codex flags a turn for possible cybersecurity risk, Mango pauses by default. Open the affected chat for the provider's Daybreak guidance.

For runs without workflow requirements, to keep a run moving without those reviews, turn on **Run settings… → More options → Continue after blocked reviews** for that run. You can do this before starting or while paused. If already paused, select **Resume**. Mango records each blocked review as **Incomplete (Daybreak)** without retrying it or granting approval. Other reviewers still finish their checks. Earlier unresolved findings can still hold the phase open. This option also works for runs driven in an environment. A blocked lead or worker still pauses the run.

## While it runs

**Overall progress** appears above the graph, timeline and results, and in the chat that created the run. It shows the last completed work, active assignments, pending work, failed tasks and open findings. A short paragraph names the most recent completed work, up to two active assignments and a pending item. Choose **Details** for the full list of active assignments. The timestamp comes from the run record. Click the heading to collapse the details.

The percentage estimates progress across phases, including work and review within each phase. It can change when the plan changes. Mango hides the percentage if a record claims completion without meeting the completion checks. The report uses local run data and makes no model calls.

The box at the bottom of the run always says where it is and offers the one thing to do about it: **Pause**, **Resume**, the answers to a question, or **New run** once it is done. Select that line to jump to the step it talks about. The switch beside it changes how you look at the run:

- **Graph**: [the run, step by step](#run-graph).
- **[Office](#office)** shows each member of the team at a desk.
- **Timeline**: one line for each member of the team, with [where the time went](#where-the-time-went).
- **Results**: [pictures, checks, reports and changed files](#phase-results).

In a narrow window the switch becomes a menu. When a question or plan approval takes its place, the views are in **⋯**.

The **Run** tool window starts with the team. Each row says what that member does right now. Select one to go to the step it works on, or use the buttons on the row to edit it while the run is paused or to open its chat, where you see its tools and permission prompts. Below the team are open findings, what the team made so far and the run's numbers: elapsed time, turns, reported tokens and costs. Missing usage stays unknown. Select a step, a phase or a finding to see its details there; the back arrow **Team** returns.

New runs keep a bounded history of attempts on both desktop and environment drivers. A worker reservation alone does not start an agent timer. Wall time includes pauses between the start and end of a run. Active time excludes pauses. Agent time adds up observed turns, so two agents working together for a minute can account for two minutes of agent time. Overlap counts that shared minute once. Operations such as integration and CI are timed separately.

The history keeps at most 512 attempts within 128 KiB. Earlier runs can have no timing history, and long or interrupted runs can have gaps. You can still inspect individual measured intervals when history is partial. Whole-run agent time, turns, usage and time to first implementation remain unknown in that case. An interrupted attempt with no known end contributes no duration. A stale remote copy freezes at the last confirmed snapshot. Reading it leaves ownership with the driver.

A review step lists its findings. Select a finding for the reviewer’s explanation, linked files, follow-up tasks and rechecks. Each round of a review is a step of its own, so the first look, the fix and the second look follow each other.

When the lead fixes or rewrites a phase, Mango counts it as a material change. Earlier evidence in the phase becomes stale and its checks go back to unverified. Each reviewer who asked for changes reviews again, and tests must run again to count. Reviewers who approved are called back only if you turn on **More options → Recheck approvals after fixes** (off by default), because nearly every fix changes a file they saw and each recheck is another review turn.

Reviewers check their own findings. A missing finding in a later reply stays unresolved until the reviewer explicitly confirms its fix. If a reviewer requests changes in the first round and also lists their own deferred findings from earlier phases as fixed, Mango keeps the new findings and leaves the earlier ones deferred. Ambiguous references trigger a request for correction. Duplicate reports are grouped for display. A group stays open while any report remains open. The lead can fix issues directly or delegate one batch of repairs per round.

Lowering a reviewer’s strictness leaves existing blockers in place. If a Strict reviewer approves a phase but reports a major defect, the defect still blocks it. If a review stalls below five rounds, pause the run, open **⋯ → Run settings…**, raise **Review rounds per phase** under **More options**, then select **Resume** to authorize another repair and review. Requesting a rewrite at sign-off invalidates the previous approval. The new revision needs a fresh review within the same round limit. After five rounds, Mango disables rewrites that would require a sixth review. Approve only if the requirements are met. Where the run allows an exception, record why you accept it. Otherwise start a new run for the remaining work. Mandatory reviews cannot be waived.

**Questions** show up in the box. Answer with one of its buttons or write your own words. **Show** opens the step it belongs to, with the evidence, where you can also ask for clarification or accept with a reason. **Needs you** in the title bar and the command palette collects what waits in all projects. An answer can unblock a task or sign off a phase. When an agent waits for a tool permission, **Open chat** takes you to the original prompt. An explicitly paused run waits for Resume even after a decision.

**Pause** lets current turns finish. **⋯ → Stop now** interrupts them and asks once more before it does. **Resume** continues saved work after a pause, failure or restart. While paused you can change models for future turns and open **Run settings…**. The team’s membership remains fixed.

Before opening a worker folder, integrating changes or publishing, Mango checks the assignment or delivery revision again after waiting for saves. A pause, stop, lost ownership, pending feedback or revoked approval can prevent dispatch. Commands already sent can still finish. On restart, Mango checks recorded revisions before continuing. A sign-off rewrite may keep the verified commit if the implementation is unchanged.

The **⋯** menu also has the goal, the run's name, your review, the **Activity log** (everything that happened, by person, phase and kind), folding or unfolding all phases, a new run and **Earlier runs**.

### Keep going without me

New runs have **Keep going without me** on. The run then does not wait for you and never pauses by itself: only **Pause**, **Stop now** or stopping a turn in its chat does that. Turn it off under **How it runs** to be asked, or turn it on for a paused run in **Run settings…** and choose **Resume**.

- **Plans and sign-offs** are approved. A worker's question goes back to the worker, who picks an option and says why. The run marks these decisions: **Mango approved the plan** in the graph and **Decided by Mango** on the step.
- **A failed turn** is sent again up to three times, from the second time on in a new conversation. A worker's failed task goes to the lead instead. If it still fails, or an agent is not signed in or at its usage limit, Mango waits and tries again, first after 5 minutes and later once an hour, for as long as it takes. The line above the message box says when it tries again and why it waits. Sign in, and the run goes on by itself.
- **A turn that hangs** is stopped and treated as failed after 20 minutes without any sign of life, or an hour while a command runs.
- **A change that cannot be integrated** is tried once more, then handed to the lead, who finishes it in the project folder. The same goes for a worker whose worktree cannot be opened or read.
- **Unmet checks and open findings** go back to the team, with up to five review rounds in a phase. If a check still has no proof, or a reviewer cannot answer, the phase closes with an exception that names it and the run ends as **Done with exceptions**.
- **Pull requests** of a phase that could not be proven stay open, say so in their text, and are never merged by Mango. Later phases build on them.
- **GitHub trouble** is tried again for about two hours, and a failing check goes to the lead first. If delivery still does not work, the team finishes the work in your project folder, nothing more is pushed, and the run says why. Tell the team again to create pull requests to give it another try.
- **An issue GitHub may have created** is looked up by Mango's marker in its text, so it is never created twice.
- **A goal check that cannot confirm the goal** ends the run as **Ended unverified** and names what is missing.
- **Closing Mango** no longer ends the work for good. If you reopen the project within a week, the run goes on by itself. The same goes for a coordinator that stopped in an environment.

Repairs use extra turns. After 60 of them in a run, each few more need a longer wait first. In **Ask first** and the other asking modes, agents still ask you for permission. Choose **Full auto** to avoid that.

### Office

Choose **Office** beside **Graph** to see the run as a 3D office. The lead sits by the lounge. Workers and reviewers have separate sections. The floor fits the team you set up, from a lead working alone to eight workers and eleven reviewers alongside the lead.

![A paused invoice export run with the lead by the lounge, two workers, three reviewers and recent activity in the Run tool window](/orchestrator-office-dark.png){.dark-only}
![A paused invoice export run with the lead by the lounge, two workers, three reviewers and recent activity in the Run tool window](/orchestrator-office-light.png){.light-only}

Select a robot, name tag or member of the **Run** tool window to focus that desk. You can inspect the current or most recent step and open the member’s chat. When **Message** is available, it addresses the composer to that person. You still choose what to send. **All desks** returns to the whole team.

Drag the floor to rotate it, scroll or pinch to zoom, and hold <kbd>Shift</kbd> while dragging to pan. A zoomed-in view also pans when you drag. The upper controls hide names, show the team or enter focus mode. At small sizes, point at a status mark to see the name. See [Office shortcuts](./shortcuts.md#orchestrator-office).

Office uses the same run record and actions as the other views. A document moving between desks shows a change of owner along a dependency. Reduced motion keeps the office still. If WebGL 2 is unavailable, you can still select team members from a list or switch back to Graph.

### Run graph

**Graph** draws the run from top to bottom: your goal, who planned it, one line for each phase, the goal check and the result.

![The run graph of a sample run in its third phase: the goal, the plan, two finished phases on one line each, and the phase under way unfolded into two worker tasks, the lead that puts them together with its pictures, three reviews and the fixes. The Run tool window beside it lists the team, the open findings and what was made so far](/orchestrator-graph-dark.png){.dark-only}
![The run graph of a sample run in its third phase: the goal, the plan, two finished phases on one line each, and the phase under way unfolded into two worker tasks, the lead that puts them together with its pictures, three reviews and the fixes. The Run tool window beside it lists the team, the open findings and what was made so far](/orchestrator-graph-light.png){.light-only}

A folded phase is one line: its state, how it went, its newest picture and how long it took. Select it to unfold its steps. Tasks that ran side by side sit side by side, and the lines show what fed into what. Below them come the step that puts the work together, the reviews, the fixes and **Checks and commit**. The phase under way is unfolded for you. **⋯ → Unfold all phases** and **Fold all phases** do it for the whole run.

A card names the step, who did it and how it went. A review shows how many findings it had and whether they are fixed, and a retry or a second look is a step of its own. Messages you sent to the team appear where the team took them in. Pictures the team took sit on the step that made them.

Select a step to see it in the Run tool window: its task and report, pictures, findings, checks, the files it changed, what it **Needed first**, what it **Leads to**, and its numbers. **Open chat** opens the conversation behind it and **Comment** starts a note about it. Select it again, or press <kbd>Esc</kbd> in the graph, to return to the team.

![A review selected in the graph of a sample run: its finding, the lead's fix and the reviewer's second look follow each other, and the Run tool window shows the review's picture, finding, report and the steps before and after it](/orchestrator-graph-review.png)

The last line says how the run ended and why, for example that the check found the goal not met and added no work. Below a finished run you read the lead's summary, see its newest pictures, and can copy the summary or open its pull request.

A phase reads as unverified when its checks rest on reports only, even in a run that is done. A reported check is a claim by the team. An observed success requires recorded evidence. The step's checks say which it is.

A run this computer drives reads from its own record. A copy of a remote run says so in the line above the message box once it may be out of date: when the environment could not be read, the copy is behind the saved one, or a running run has sent nothing new for a while. A copy that may lag shows the last saved state instead of guessing.

**Find in this run** (the search icon in the tab bar, or the shortcut you use to find in a chat) searches the steps, their people and their findings. <kbd>Enter</kbd> and <kbd>Shift</kbd> <kbd>Enter</kbd> go through the matches and unfold a closed phase for them.

The graph filters credential labels and common disclosures in English, German and Russian before showing excerpts. Filtering leaves the saved text unchanged and can miss unusual phrasing. Keep secrets out of team messages and reports. The graph leaves out private questions to Mango.

![The Orchestrator at the minimum window size of 960 by 600: the graph and the message box in the middle, with the view switch as a menu, and the team in the Run tool window](/orchestrator-graph-narrow.png)

Looking at a run never starts a job, takes ownership or changes the run. With the keyboard, <kbd>Tab</kbd> reaches one step of the graph and the arrow keys move between steps. See [graph shortcuts](./shortcuts.md#orchestrator-run-graph).

### Where the time went

**Timeline** has one line for each member of the team and a bar for each step. The brighter steps decided how long the run took: making any other one faster changes nothing. Select a bar to see its step. Below it are the longest steps that counted, the time spent waiting and the time by kind of work.

Durations come from recorded attempts. Where they are missing, the estimate uses dependencies only, and totals that would undercount are left out.

### Completion and recovery

After the phases finish, the lead checks the goal. A positive check can supply the final summary in the same turn if it covers the result, how to try it, checks and limitations. With **Commit after each phase** enabled, an ordinary run keeps the wrap-up turn to commit any remaining work before the final push. Managed workflows have a separate delivery audit. Mango also requests a separate summary if the report is insufficient, findings remain open or verified pull request links are missing. Pending messages still take priority. A report alone never proves a test passed.

The holds in this section are for runs with **Keep going without me** off. With it on, the run ends unverified instead (see [Keep going without me](#keep-going-without-me)).

If the lead reports missing work without adding a phase, Mango pauses and the graph ends with **Goal not met**. Select it for the reason and the lead’s explanation when available. Mango withholds the final summary, final push and run issue closure.

![An incomplete sample run in the graph: the last step reads Goal not met with its reason, and the message box offers to check again or to add a phase for it](/orchestrator-graph-incomplete.png)

If the last allowed check adds work, no check remains to verify it. An ordinary run finishes the added work and pauses. A managed run pauses before publishing the first added phase. Later phases in that batch stay pending because they depend on delivery of the first. Earlier publications can already exist. **Resume** alone leaves the hold in place. Revise the goal or request a new phase to start a new check cycle. The team must still meet all review and delivery requirements.

If you fixed the problem yourself, or a paused older run lacks a verdict, **Check again** uses the one remaining check when available. The check costs one lead turn. A pass can cost a further summary turn if the report is insufficient or a final commit is needed. On the phone, confirm the recheck on the team screen. The check cannot add phases. If it proposes work, the run stays incomplete and shows the proposed titles so you can request a follow-up. A failed or unreadable reply leaves the goal unverified. Review the failure details before continuing.

A message during a check takes priority. The team handles it before checking again if a check remains. A check that already started counts toward the limit. Mango saves which revision passed, so changed work cannot use the old verdict after a restart. A pending push survives a temporary hold such as a new sign-off requirement.

For more work, select **Add a phase for it** and finish the sentence in the box, for example “Add a phase that tests saved quantities after reload.”, or edit the goal with **⋯ → Edit goal…**. Then choose **Resume**. On the phone, send the follow-up to the paused environment run and confirm Resume. A changed goal or an added follow-up phase starts a fresh cycle of up to two checks. A question alone cannot reset the limit. Each new turn uses quota. Reopening the run leaves it paused, unless **Keep going without me** is on. With **Show me the plan first**, a follow-up phase approved without worker assignments stays with the lead.

Mango reserves the manual recheck before sending it. If preparation fails before dispatch, the authorization remains available. If the turn may have started, a stop or a lost driver consumes that authorization. Resume cannot replay it. Unreadable saved verdicts cannot restore spent checks. If the last check was consumed, start a new run or send revised requirements.

**Done with exceptions** identifies an accepted exception or a skipped phase alongside completed work. If every phase was skipped, the run ends unverified. **Ended unverified** flags missing proof, such as an incomplete review, a deferred finding at the reviewer’s threshold or an old run without a reliable final check. **Earlier runs** keeps these outcomes separate from pauses, stops, interruptions and failures. Start a new run to verify work from a closed record.

### Phase results

**Results** collects what the team made: the summary once the run is done, pictures, checks, test runs, reports and documents, and the changed files and commits. The menu beside the title narrows it to one phase. Select a check to go to the step that closed its phase, a report to go to its task, and a test run or document to unfold it.

Pictures are screenshots and images the team recorded. Several of the same view count as one, with how it looked before and after. Select a picture to see it large, go through the others and compare. Drag over it to mark what should change and say what it is; the marks go to the lead with your next message. Earlier pictures keep their original revision when available. The run says so if saving or loading one failed.

A required automated test needs a matching command and an explicit successful process exit from the agent tool. An agent's report, a background launch or a command that allows no tests cannot establish a pass. A narrower command with extra arguments cannot satisfy a broader requirement. Interrupted or partial evidence stays unverified after a restart. If the agent's tool leaves the exit unclear, Mango cannot verify a pass. The check must run as its own command in the project folder, and it must be the last thing the turn runs: an edit or another command after it, or a chained or piped command, does not count. Mango tells the lead this when a check is required. A manual check needs human confirmation.

### Evidence and reuse

Each check of a phase says how it was proven:

- **Mango saw it pass**: a test command the agent ran in the foreground, with a successful exit.
- **Failed**: the same, with a failing exit.
- **Passed earlier, nothing changed since**: an earlier successful observation of the same command, recorded with a fingerprint of its inputs. **Reused from** names its source phase.
- **Only reported by the agent**: the team says it checked, without a recorded run. A report never counts as a pass.
- **Confirmed by you**: a manual check you confirmed.
- **Out of date**: recorded before the phase changed, or replaced by a newer run of the same command.
- **Was interrupted**: the command was stopped before it ended.
- **No result recorded**: no exit was recorded, the command does not match the check, or the check is gone.

Mango never runs a check itself. Reuse only saves a repeat: when a test command already passed in a foreground run, Mango tells the next job about it only if the content it ran against is provably identical, by a fingerprint taken right before the job. If the fingerprint is missing or differs, nothing is offered. The earlier pass is recorded as reused only when the agent did not run the command again and the fingerprint right after the job is still the same. A reviewer told about an earlier pass may still reproduce it. A newer run of the same command replaces the earlier evidence, whether it passes or fails.

Only observed and reused evidence gets a pass mark. Each row shows who recorded it, when, the revision, the command with its exit code and duration, and a summary. Mango masks credentials in commands and summaries before showing them. Test runs without a check appear under **Other observations**.

If a requirement is unmet, inspect its evidence, request changes or accept with a reason where allowed. An exception stays visible separately from a pass. A held phase prevents the next phase, issue closure and push.

**Changed files** opens the changes of the run, a phase or a task, with line counts. Expand a file to read its diff and feedback. A file link from a finding opens the matching diff when available.

Select a recorded source or base commit to open the Git log. For a run imported from CI or an issue, the source link returns to that job or issue. Isolated proposals and integrated changes have separate bases. Shared changes may have several contributors. Missing, binary or oversized diffs can have limited detail. Snapshot capture requires Git and Node.js 20 or newer.

### Give feedback

Use **Comment** on a step or a phase, or **⋯ → Your review → Add feedback**, for a note about the run, a phase, a task or a file. Choose a priority. You can also select a line or range in a diff, or mark a point or rectangle on a screenshot. Notes wait as drafts until you send them together. The lead receives one batch. Follow each item from open to addressed, then verify it or dismiss with a reason. If the original anchor is outdated, attach a new draft to the current evidence. A closed phase keeps its original result.

To revisit a previous run, open **Earlier runs** and select it, then use **Results**. Older runs show the reports they already saved.

### Steering a run

The box under the run writes to the team. The first menu in it chooses who reads the message:

- **The lead** can change the plan and passes it on. This is the default.
- **A worker or reviewer** reads it with its next task or review.
- **Entire team**: everyone, with their next step. Idle agents stay idle.
- **Ask Mango** is private: it asks about the run, and only you see the answer.

A message to the lead waits until **After this step**, so nothing under way is disturbed. **Steer now** also reaches the lead’s active turn when supported. A note to the lead can change priorities while keeping the goal intact. Use **⋯ → Edit goal…** for a changed outcome and review the proposed text before saving. Sending a follow-up to a finished run can restart work and spend quota. Archived runs stay available for reading.

**Ask Mango** is a private conversation with a model about the run, in the Run tool window. Ask “What is Phase 1 doing?”, “Is the approach in Phase 2 sound?” or “Show me the screenshots from Phase 2.” Choose a Claude Code or OpenCode model in the box; Mango remembers it. Each question uses quota (OpenCode's, its provider's). The model receives the run's goal, team, phases, reports, checks, reviews and open questions, your last four questions and answers and the attachments you choose, but not your messages to the team. In a very long run it gets full reports only for the phase you ask about. It cannot run commands or change the run. Private history lasts for this window. Select **Message lead** or **Add to review** to prepare a draft. Check the text, recipient and selected files before sending.

**More options → Extra turns per phase for teammate replies** allows bounded questions between agents and can spend additional quota. Unresolved questions come back to you.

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
- `Do not commit` leaves commits to you. `Do not push` leaves pushes to you. On their own they do not make this a GitHub workflow: the run stays an ordinary one. When a PR still requires that step, the run pauses until you perform it on the indicated branch and choose **Resume**. With **Keep going without me** on it goes on without the PR.
- `Require code review` requires a reviewer on the team and review rounds above zero. `Tests must pass` requires a successful report with evidence from the lead. `CI must pass` additionally checks GitHub check runs on the submitted commit. Missing, pending or failed check runs pause the phase.
- `Enable automatic merging` lets Mango merge the verified PR at its reviewed commit. Merging is off by default. `Never auto-merge` switches it off.

Start with a clean checkout and a GitHub repository with an initial commit. Mango verifies the open issue and the project's fetch and push URLs, creates `feat/mango-<issue>` at the base commit and checks the active branch before work starts. A later phase builds on the previous unmerged phase's branch. Review fixes stay on the phase branch. New commits there are accepted while a phase is under way and covered by its next review. A commit made after the review stops the run before anything is published. You can also ask for pull requests while a run is under way: what was built until then goes out with the phase under way, or with the last phase when all are done. Work added after completion gets new phases, issues and PRs.

For these workflows, all findings need explicit resolution by the reviewers. If the review limit is reached, Mango pauses with the issue open (with **Keep going without me** on, it goes on and leaves the PR unmerged). Increase **Review rounds** if another round is needed. A blocked review cannot count as approval. A lead's report alone cannot establish that a commit, push or PR exists.

Mango verifies each integration commit, checks the destination and publishes the exact commit to the dedicated branch. It creates or recovers the PR and checks its repository, source branch, base and commit before closing the issues. **Resume** repeats the outstanding checks. Final success requires a positive completion check and another verification of every phase. An older run that already started work without this evidence needs a new run.

### Waiting for CI

When the goal asks for CI or GitHub checks, **More options** in the setup and in **Run settings…** offers **Wait for CI**: off (the default), 5, 10, 20 or 30 minutes. With the wait off, Mango reads the commit's checks once, and anything but a full pass pauses the phase. With **Keep going without me** on, off means 30 minutes.

With a wait set, Mango reads the checks of the pushed commit until they pass or the time is up:

- A failed check, or checks that belong to another commit, end the wait at once and pause the run.
- Pending checks, no checks yet and an incomplete listing from GitHub are read again until the deadline, because checks often appear a little after a push.
- If checks are still pending at the deadline, the wait ends as timed out and the commit stays unverified. No checks at all, or a listing that stayed incomplete, also pause the run with that reason.

The deadline is fixed when the wait starts and saved with the run, so a restart does not extend it. Pause, Stop, a message to the team or a revoked plan approval interrupt the wait; **Resume** goes on waiting for the same commit until the same deadline. A pass is checked again against the commit, the branch and the pull request before anything goes on. Waiting never publishes or merges anything and spends no agent turns.

Select the phase or its **Checks and commit** step to follow the wait in the Run tool window: its state, the time waited out of the limit, the short commit, how many checks are pending and the names of failed checks. A wait recorded for an older commit is marked as such and does not decide the current step.

These checks govern Mango's own actions. Agents retain the shell access allowed by their permission mode. Use GitHub branch protections to restrict independent pushes by agents or people.

## Planning on GitHub

**Plan on GitHub** is optional. Only enable it for material you intend to publish. The goal and plan are public to people with repository access. Check them for sensitive content. With **Show me the plan first**, your approval comes before anything is published.

- Mango opens one issue per phase and a plan issue with the goal and a linked checklist of phases. Only GitHub titles use Conventional Commits. For example, **Navigation** in Mango might appear as **fix(nav): restore keyboard focus** on GitHub. The lead proposes a title for the whole plan even when the goal starts with a URL.
- Each phase issue has a **Goal** section and, when supplied, an **Acceptance criteria** checklist. The team uses these checks when building and reviewing the phase. You can edit the checks before the phase starts.
- Mango requests two labels when it opens an issue, one for its role (`orchestrator: plan` or `orchestrator: phase`) and one for the work (`enhancement` for `feat`, `bug` for `fix`, `documentation` for `docs`, otherwise the commit type). GitHub requires push access to set labels. Later plan edits leave labels alone.
- Before a phase starts, Mango reads its issue again: an edited title or goal is what the lead works to, comments from people with write access to the repository go to the lead as notes (shown under **Notes from the issue** in the phase), and an issue you closed skips the phase.
- Once a phase meets its completion requirements, Mango comments on its issue and closes it. Private conversations, attached files and screenshot annotations stay out of issue comments. If creation was interrupted, check GitHub for the proposed issue. Enter its number in **Needs you** to reconnect a matching issue, or type `retry` only after confirming the issue was never created.

It is chosen in the setup and fixed once the run starts. It needs a GitHub repository among the project's remotes and the GitHub CLI signed in (**Settings > Version control**); the setup says which is missing. A repository on GitLab or another host is not supported yet.

A project with no repository on GitHub yet (no remote, or not a git repository at all) is offered one right under the switch: choose **where** (your account or one of its organisations), the **name** (the folder's name to begin with) and whether it is **Private** (the default) or **Public**, then **Create repository**. A public repository asks once more first. Nothing is made except by that click. The repository becomes the project's `origin`; when the folder already has a commit, the current branch is pushed to it. In a remote project the push happens inside the environment; if git there is not signed in to GitHub, the repository is still made and the setup says what is missing for the push. A project whose `origin` is on another host is not offered one. In the run a selected phase links its issue (`#12`), the **⋯** menu links the run's issue and names the repository, and when a write to GitHub fails the run goes on and the line above the message box says what failed.

### Push the team's commits

Turn on **Commit after each phase** and **Plan on GitHub** to see **Push to GitHub**. Pushing is off by default. Without a required workflow in the goal, enabling this setting publishes all commits on the current branch after each phase and again after the final summary. That includes any commits you made before the run. In this mode, the Orchestrator initializes new Git repositories on `main` and asks the lead to use `main` for the first commit. A project with history keeps its current branch.

Git needs write access in the project's environment. Mango checks that `origin` has a single push URL for the same repository as the plan. It never force-pushes. If a push fails, the run pauses (or tries again by itself, with **Keep going without me** on) before closing the corresponding issue. Fix the problem and choose **Resume** to retry the push without repeating the team's work. You can also turn off **Push to GitHub** in the paused run's settings to continue locally.

## The team's chats

Each persona works in a chat of its own. The sidebar shows the run as one row under its project; the team's chats stay off it. Open one from the team in the Run tool window or with **Open chat** on a step. A team chat names its persona in the tab strip, and the messages Mango sent read "Task from the Orchestrator". You can open any of them and write in it. The command palette finds them too.

To put away a single chat, right-click its tab and choose **Mark as settled**. When the team is idle, the check mark on the run in the sidebar settles all its unarchived chats at once and closes their tabs. Use the button in the same place to bring the team back. This keeps the run's progress and review findings intact. A paused run stays paused until you resume it.

In focus mode the rail has an Orchestrator button with the run's state in its corner; the team's chats stay off the rail, except the one on screen.

## Earlier runs

**New run** puts the current run under **Earlier runs** in the **⋯** menu and starts a new draft. There you can look at an earlier run, restore it (the current one is put away in its place) or delete it, with or without its chats. A run that is deleted leaves its chats as ordinary chats unless you delete them with it.

## Good to know

- A run uses each persona's own account, for every turn. With **Keep going without me** off, nothing retries by itself: a turn that fails or is stopped pauses the run with the reason, and **Resume** sends that job again. A worker's failed task is the exception: the lead finishes it when it integrates the phase or its fixes.
- You set the review rounds per phase. The lead can add up to three phases across all completion checks in a run. Each [completion cycle](#completion-and-recovery) allows at most two checks.
- Mango stops a dev server or watcher a few seconds after a reply. For other background work, such as a long build, the agent gets one reminder after 5 minutes. Mango stops work still running 30 minutes after the reply and marks its result unverified.
- Shared workspaces use the current project branch. Isolated task branches remain local. See [Worker workspaces](#worker-workspaces).
- Reviewers are instructed to inspect the work. Use the enforced read-only workflows for research and audit.
- **New conversation each phase** keeps a long run cheaper: each persona starts the phase with a summary of what the earlier phases built instead of its whole history, so its context stays small and costs fewer tokens. The cost is that it re-reads code it would otherwise remember. Switch it off and each persona keeps one conversation for the whole run.
- A run is saved on this computer with the chats (with **Plan on GitHub**, its plan and progress are also on GitHub as issues, but Mango goes on from its own record). In a remote project the run is also kept in the environment, with its team's chats (see below).
- Only the window that has the project drives its run.

## In a remote project

Everything works in a remote project too: the team, **Plan on GitHub**, making the repository, and asking other agents. A provider can be on the team, or be asked, only when **Use in remote environments** is on for it (Settings > Agents, on the provider's page; off by default). Its key then goes over the SSH connection each time an agent starts in the environment and is never stored there, but anyone who shares that environment can read it from the running process: turn it on only for servers of your own.

The run's record travels with the environment, like the chats, so another computer that opens the project sees the run and its progress. Opening the Orchestrator there looks in the environment first, and sets up a new run only when there is none. An empty setup never takes the place of a run.

### Where a run runs

A remote project's setup asks **Where it runs**:

- **From this computer**: Mango on this computer drives the run, and the team works while Mango is open here. With Mango closed no new job starts (a turn already under way may finish in the environment), and **Resume** goes on.
- **In the environment** keeps the team working when Mango is closed. The coordinator requires Full auto, Node.js 20 or newer, and each team CLI installed in the environment. GitHub publishing also needs the GitHub CLI signed in there. The setup checks these requirements. Structured questions and messages work through the run itself. Desktop browser tools, the desktop agent-calling service and the user’s MCP servers are unavailable.

The choice can be changed while the run is paused (**⋯ → Run settings…**).

A run driven in the environment can receive messages, decisions, Pause and Stop from connected devices. Its chats remain read-only during execution. The first valid decision wins. If your connection drops, refresh before resending. Update the desktop and phone together before sharing new runs.

If the coordinator exits unexpectedly, the desktop shows **Interrupted** once it can reach the environment, both coordinator processes are gone and the heartbeat and last save are at least 90 seconds old. The end of the graph shows any remaining completion requirements. **Resume** continues from the last saved run, including queued messages. A completed phase stays complete. The lead may still need to check the goal and write the final summary.

On Linux, if the default temporary folder uses RAM, the coordinator sets `TMPDIR` to `~/.cache/mango/tmp` when that folder is writable and disk-backed. Tools that use a fixed path such as `/tmp` can still consume RAM. Mango leaves existing temporary files alone.

New runs use a versioned format. Started legacy runs keep their original worker assignments and limits. When opening an older unstarted draft with custom workers, review the proposed groups before accepting conversion. Individual worker instructions are replaced by the lead’s task briefs. Earlier reports remain readable.

A run driven from a computer reads **Running on another computer** on the others and can only be looked at there. When that computer has gone quiet for a while, the run shows as paused and **Resume** takes it over from this computer.

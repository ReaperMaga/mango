# Orchestrator

A team of agents builds a piece of software from a goal you write. The team is yours: you decide who is on it, what each one looks after and which agent and model each one runs on. Mango coordinates them in phases, with reviews and fix rounds, and you can watch every step and step in at any point.

## The team

Every team has one **lead**. It plans the work in phases, briefs the others, builds what is left, oversees review fixes and commits. Beside it you can add:

- **Workers**, who take the tasks the lead hands out in each phase.
- **Reviewers**, who inspect each phase and never change files. Each looks after one concern: security, the interface, the accounting rules of an invoicing app, whatever matters for this product.

Each persona has a name, a one-line focus, a brief (its instructions, in plain sentences) and its own agent, model and effort, so one team can mix Claude Code, Codex, OpenCode and providers. Providers run only on this computer, so a remote project's team uses the CLIs.

A reviewer also has a **strictness**, set with a slider in five steps; the team list and the overview show it with the reviewer's role:

- **Relaxed**: raises only what breaks the phase's goal or loses data; only a blocker holds the phase for a fix.
- **Fair**: real defects and a few useful minors; blockers and majors hold the phase.
- **Strict** (the default): everything wrong within its focus, edge cases included, and it runs the build, the tests and the app; blockers and majors hold the phase.
- **Very strict**: as strict, and every finding of its own holds the phase, minors too; it does not approve while one is open.
- **Relentless** adds isolated tests for invalid input, simulated failures, concurrency and boundary values. Anything the reviewer cannot verify is a finding.

A stricter reviewer means more fix rounds, more turns and more tokens. **Review rounds** still caps it: when the rounds run out, what is open is deferred and the next phase starts.

## Set up a run

Open the Orchestrator from **New chat ▾ > Orchestrator** in the sidebar, the project's menu, the command palette (**Open the Orchestrator**) or <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd>. It opens as a tab beside the chats, one per project, with a new draft that has only the lead.

1. Write what you want the team to build in **Goal**. Use **Attach files**, drop files onto the goal, or paste a screenshot. You can add up to 10 files, each up to 25 MB. Click an image to preview it. Hover over a file and click **×** to remove it before you start.
2. Build the **team**. Expand **Team defaults** to choose the agent, model and effort for new personas. **Apply to all** updates the whole team and asks for confirmation before replacing different choices. **Add persona** adds a blank worker or reviewer, one from a template (Builder, UI and UX, Security, Code quality, QA and testing, Performance, Accessibility) or a domain expert for a field you name. Nothing is added for you. Click a persona to edit it; the arrows (or <kbd>Alt</kbd> <kbd>↑</kbd> / <kbd>Alt</kbd> <kbd>↓</kbd>) reorder the team.
3. Or **Generate…**: an agent of your choice designs personas for a description (the goal, to begin with), 1 to 8 of them, replacing the team or adding to it. It uses that agent's quota. The personas it writes start on the team's defaults, and the result is an ordinary team you can edit.
4. Choose the **settings**: the permission mode the team's chats run in (in Ask first, every approval waits for you in the persona's chat), review rounds per phase (0 to 5), how many tasks run at once (1 to 4), whether the lead commits after each phase, whether each persona starts a **new conversation each phase** (on by default), and whether the run **plans on GitHub** (see below).
5. Select **Start** in the header. If anything is missing, check the list above the settings and the highlighted persona rows.

Files stay with the draft. **Generate…** includes them with the description, and each persona gets them when it starts a conversation, including at the start of a fresh phase. You can still see the files under **Goal** after you start. Changing the goal text keeps the original files.

In a remote project, Mango copies files into the environment when you attach them. Removing a file from the goal leaves that copy in the environment.

## Blocked Codex reviews

Mango asks reviewers to check project code and use isolated local tests with synthetic data. If Codex flags a turn for possible cybersecurity risk, Mango pauses by default. Open the affected chat for the provider's Daybreak guidance.

To keep a run moving without those reviews, turn on **Settings → Continue after blocked reviews** for that run. You can do this before starting or while paused. If already paused, select **Resume**. Mango records each blocked review as **Incomplete (Daybreak)** without retrying it or granting approval. Other reviewers still finish their checks. Earlier unresolved findings remain open until the phase closes, when Mango defers them. This option also works for runs driven in an environment. A blocked lead or worker still pauses the run.

## While it runs

The lead plans the phases first. Then, phase by phase: the lead splits the phase into tasks, the workers do them (several at once, in the same folder), the lead integrates and builds the rest, and the reviewers check it. When findings require changes and another round is left, the lead decides how to fix them. The reviewers who asked for changes check the result again. What is still open when the rounds run out is deferred, and the next phase starts. Once every phase is done, the lead checks the goal is met (and may add a few phases), then writes a final summary.

The lead can fix the findings directly or give workers one batch of independent fixes per round. It groups duplicate findings and favors the worker who built the affected part or a specialist. Small changes and fixes that span several areas stay with the lead. Workers get specific findings and files, work in their existing phase chats, and follow the same parallel task limit. Mango checks for overlapping file assignments. Workers share a folder and must follow their file assignments. Mango does not lock the files.

You can follow each delegated fix in the phase's task list. The lead checks the actual changes, finishes failed or unassigned fixes, runs the build and tests, then commits if enabled. Only the lead's final report goes to the reviewers. Delegation adds worker turns and a final integration turn without using another review round.

The header keeps the run name, state and controls in view while you read a report. Select **Goal** to expand the full text and see attachments. Select it again to return to the one-line preview.

Click the run name to rename it. For unnamed runs, Mango uses a short first line from the goal. If that line is long, the header and sidebar use the GitHub plan title when available, or the project folder name.

- **Phases** shows progress through the plan. Select a phase or use the up and down arrow keys in the list. Mango follows the active phase until you choose another. Select the active phase to follow it again.
- The center shows the selected phase’s tasks, reports, reviews and findings. The message field stays at the bottom.
- **Team** shows each persona’s model and status. Select a persona to open its chat. **Activity** shows the newest events first. In a narrow pane, open **Team and activity** to see both.
- Open **Run usage** for elapsed time, turns, input and output tokens, reported costs, tasks, review rounds and findings. The breakdown includes each persona’s usage.

Each round groups likely duplicates from different reviewers using the titles and any reported locations. The round and the run show both the unique issue count and the original report count. A group shows the highest reported severity and stays open while any report is open. Expand it to compare each reviewer's wording, severity, status and evidence. Grouping only affects the display. Each reviewer still verifies their own findings.

Task reports, review summaries and finding details start collapsed. Click a row or focus it and press <kbd>Enter</kbd> or <kbd>Space</kbd> to show or hide its full text. Each row opens independently. Long phase goals, issue notes, the lead's summaries and replies to reviewers also start collapsed.

**Pause** lets the turns under way finish, then stops. **Stop** ends them now (asked twice). **Resume** goes on from where it was, also after a failure or a restart of Mango. While a run is paused (or failed), **Settings** in its header opens the same settings as the setup, and you can change them and edit the personas' names, focus, briefs and models; the team's make-up stays as it was planned.

### Phase results

Select a task to open its report as soon as the worker finishes. The report shows what changed, the checks the worker ran and a screenshot when available. The lead can specify which screen to show in the task brief. Mango also asks each worker directly, including workers handling review fixes.

Select a completed phase and choose **Results** to see what the lead built, when the phase finished, what changed after review and which findings the team deferred. Under **Compare results**, expand other phases to read their reports together. Choose **Tasks** to return to the selected phase’s tasks and reviews.

Under **Task reports**, open the workers' reports alongside the lead's summary. Each worker's screenshot shows its own task at the time it finished. The lead can capture a separate picture after integrating the work.

The lead reports what it checked, such as a command and its output, an API response or a test result. For visible changes, Mango also asks for a screenshot when the lead has a capture tool. Click the picture to enlarge it. Mango keeps the latest successful capture for each phase and marks it if further fixes followed. If capture fails, the text is still available.

Mango copies the image into its attachment storage, so reusing the original filename in the next phase keeps the earlier picture intact. Remote projects keep a copy in the environment. Mango leaves screenshots out of GitHub issue comments.

To revisit a previous run, open **Earlier runs**, choose **View**, then select **Results** on a phase. Older runs show the reports they already saved.

### Steering a run

Select **Messages** in the run header to ask a question or change priorities. The count covers the whole run. The newest message appears first, with the lead’s reply beneath it. Tags mark goal changes and show which messages are waiting, in progress or answered. Press <kbd>Esc</kbd> to return to the phase. Your draft stays in the dialog while you switch phases.

You can still write when the run says **Done**. Sending a message or saving a changed goal resumes the same run. The lead can answer without repeating any work. If it adds phases, the team runs those phases, checks the result and writes a new summary. For an archived run, restore it from **Earlier runs** first.

**Send** (<kbd>Enter</kbd>) queues your message. Once the current turns finish, the lead answers under your message before any new work starts. It can reword the current phase and revise, reorder, drop or add upcoming phases. Your messages then go with the later jobs (to the workers, the reviewers, and the lead in a new conversation), and they outrank the original goal where the two differ. A message sent while the run is paused waits until **Resume**. One sent before the plan goes into the plan.

**Steer now** (<kbd>Ctrl</kbd> <kbd>Enter</kbd>) appears while the lead is working. It also hands the message to the lead's turn under way, without stopping it, so the lead can act on it at once. The lead is still asked about the plan once that turn ends. When the lead has no turn going, or its turn cannot take a message, the message just waits as with **Send**.

Select the pencil beside the goal to edit it. The new goal holds at once, and the lead hears of it like a message and revises the plan before the next job. Every persona's standing instructions carry the goal, so each one's agent starts its next turn afresh (it keeps the conversation).

When the run plans on GitHub, the issues follow a revised plan: a changed phase's issue is rewritten, a dropped phase's issue gets a comment and is closed as not planned, a new phase gets an issue, and the run's issue lists the phases again.

## Planning on GitHub

Switch on **Plan on GitHub** in the setup and the plan lives on the project's GitHub repository as well as in Mango:

- Mango opens one issue per phase and a plan issue with the goal and a linked checklist of phases. Only GitHub titles use Conventional Commits. For example, **Navigation** in Mango might appear as **fix(nav): restore keyboard focus** on GitHub. The lead proposes a title for the whole plan even when the goal starts with a URL.
- Each phase issue has a **Goal** section and, when supplied, an **Acceptance criteria** checklist. The team uses these checks when building and reviewing the phase. You can edit the checks before the phase starts.
- Mango requests two labels when it opens an issue, one for its role (`orchestrator: plan` or `orchestrator: phase`) and one for the work (`enhancement` for `feat`, `bug` for `fix`, `documentation` for `docs`, otherwise the commit type). GitHub requires push access to set labels. Later plan edits leave labels alone.
- Before a phase starts, Mango reads its issue again: an edited title or goal is what the lead works to, comments from people with write access to the repository go to the lead as notes (shown under **Notes from the issue** in the phase), and an issue you closed skips the phase.
- A finished phase gets a comment with what the lead built and any findings left open, and its issue is closed. The lead's commits for a phase name its issue. When the run is done, its issue gets the final summary and is closed.

It is chosen in the setup and fixed once the run starts. It needs a GitHub repository among the project's remotes and the GitHub CLI signed in (**Settings > Version control**); the setup says which is missing. A repository on GitLab or another host is not supported yet.

A project with no repository on GitHub yet (no remote, or not a git repository at all) is offered one right under the switch: choose **where** (your account or one of its organisations), the **name** (the folder's name to begin with) and whether it is **Private** (the default) or **Public**, then **Create repository**. A public repository asks once more first. Nothing is made except by that click. The repository becomes the project's `origin`; when the folder already has a commit, the current branch is pushed to it. In a remote project the push happens inside the environment; if git there is not signed in to GitHub, the repository is still made and the setup says what is missing for the push. A project whose `origin` is on another host is not offered one. In the overview the selected phase links its issue (`#12`), the header names the repository and links the run's issue, and when a write to GitHub fails the run goes on and the header says what failed.

### Push the team's commits

Turn on **Commit after each phase** and **Plan on GitHub** to see **Push to GitHub**. Pushing is off by default. When you enable it, Mango publishes all commits on the current branch after each phase and again after the final summary. That includes any commits you made before the run. The Orchestrator initializes new Git repositories on `main` and asks the lead to use `main` for the first commit. A project with history keeps its current branch.

Git needs write access in the project's environment. Mango checks that `origin` has a single push URL for the same repository as the plan. It never force-pushes. If a push fails, the run pauses before closing the corresponding issue. Fix the problem and choose **Resume** to retry the push without repeating the team's work. You can also turn off **Push to GitHub** in the paused run's settings to continue locally.

## The team's chats

Each persona works in a chat of its own. While the run exists, those chats are listed under the run in the sidebar (fold them with the arrow), not among the project's chats; the filter still finds them. A team chat names its persona in the tab strip, and the messages Mango sent read "Task from the Orchestrator". You can open any of them and write in it.

In focus mode the rail has an Orchestrator button with the run's state in its corner; the team's chats stay off the rail, except the one on screen.

## Earlier runs

**New run** puts the current run under **Earlier runs** in the header and starts a new draft. There you can look at an earlier run, restore it (the current one is put away in its place) or delete it, with or without its chats. A run that is deleted leaves its chats as ordinary chats unless you delete them with it.

## Good to know

- A run uses each persona's own account, for every turn. Nothing retries by itself: a turn that fails or is stopped pauses the run with the reason, and **Resume** sends that job again. A worker's failed task is the exception: the lead finishes it when it integrates the phase or its fixes.
- The work is bounded: review rounds per phase are what you set, the lead may add at most three phases when it checks the goal, and it checks at most twice. A persona that replies while something it started still runs in the background never holds the run up for long: a dev server or a watcher is stopped a few seconds after the reply, since it never ends by itself. Anything else, such as a long build, gets one reminder after 5 minutes asking the agent to stop what it doesn't need and wait for what its report needs; whatever still runs 30 minutes after the reply is stopped, and the report the lead reads says its result is unverified.
- The whole team works in the project folder, on the branch it is on. Workers running at once are told to keep to their own files; set **Workers at once** to 1 if their tasks tend to overlap.
- Reviewers are told never to change files; nothing stops an agent that ignores it, so with **Commit after each phase** on, each phase is one commit you can look at or revert.
- **New conversation each phase** keeps a long run cheaper: each persona starts the phase with a summary of what the earlier phases built instead of its whole history, so its context stays small and costs fewer tokens. The cost is that it re-reads code it would otherwise remember. Switch it off and each persona keeps one conversation for the whole run.
- A run is saved on this computer with the chats (with **Plan on GitHub**, its plan and progress are also on GitHub as issues, but Mango goes on from its own record). In a remote project the run is also kept in the environment, with its team's chats (see below).
- Only the window that has the project drives its run.

## In a remote project

Everything works in a remote project too: the team, **Plan on GitHub**, making the repository, and asking other agents. A provider can be on the team, or be asked, only when **Use in remote environments** is on for it (Settings > Agents, on the provider's page; off by default). Its key then goes over the SSH connection each time an agent starts in the environment and is never stored there, but anyone who shares that environment can read it from the running process: turn it on only for servers of your own.

The run's record travels with the environment, like the chats, so another computer that opens the project sees the run and its progress.

### Where a run runs

A remote project's setup asks **Where it runs**:

- **From this computer**: Mango on this computer drives the run, and the team works while Mango is open here. With Mango closed no new job starts (a turn already under way may finish in the environment), and **Resume** goes on.
- **In the environment**: a small coordinator Mango starts inside the environment drives the run, so the team keeps working with Mango closed. It runs in **Full auto** (nobody is there to answer an approval; the setup offers to switch), and without the browser tools, without agents asking each other and without your MCP servers. It needs Node.js 20 or newer there, the CLI of every agent on the team installed there, and, when the run plans on GitHub, the GitHub CLI signed in there. The setup checks these and says what is missing, with the way to the environment's components or its sign-in; the same things stop a start.

The choice can be changed while the run is paused (**Settings** on the paused run).

A run driven in the environment reads **Running in the environment** on every computer. **Pause**, **Stop** and messages to the team (with **Steer now** and a changed goal) work from any of them; nothing else can be changed while it runs. A message shows as "Sending…" until the environment's copy of the run has it, usually within a few seconds. Its team's chats are read-only meanwhile: the coordinator is in the middle of their conversations, so the message box gives way to a line saying so; pause the run to write in one. If the server restarts, or the coordinator stops for another reason, the run shows as paused with the reason, and **Resume** starts the coordinator again.

A run driven from a computer reads **Running on another computer** on the others and can only be looked at there. When that computer has gone quiet for a while, the run shows as paused and **Resume** takes it over from this computer.

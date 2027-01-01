# Changelog

All notable changes to Mango. Versions follow [semantic versioning](https://semver.org); installers for each version are on its [GitHub release](https://github.com/ReaperMaga/mango/releases).

## 0.75.1

### Fixes

- Switch projects when opening a run that needs you.

## 0.75.0

### Orchestrator

- Once building starts, [the page of a run](./guide/orchestrator#the-page-of-a-run) shows a map of its slices: which can run together and which wait for others. Drag and zoom it, or move between slices with the keyboard. The **…** menu still has the list and the Office.
- Click a slice to see its details beside the map. **Overview** has its problems, checks and dependencies, **Files** opens its changes, and **Chat** shows the latest replies.
- **Activity** under the map shows the latest events, for the whole run or only for the slice you opened.

### Fixes

- An answer you are typing stays with the builder that asked, also when you open another slice before you send it.

## 0.74.0

### Orchestrator

- The [page of a run](./guide/orchestrator#the-page-of-a-run) is much simpler: a list of slices, and one box that asks you one question at a time. Press a button or type your answer. Click a slice to see its problems, what must be true, its changed files and its chats beside the list.
- One line under each slice of a plan says what you have from it. The titles of new runs are shorter.
- Write [review rules](./guide/orchestrator#review-rules) for a project, one per line, under **Review rules …** in the **…** menu. Every review follows them, and the builders know them too. They are in the project's `REVIEW.md`, and what you wrote there yourself stays as it is.
- Mango can suggest rules: **Suggest more** asks a model, and a run may suggest one at its end. Only you make a rule of it.
- From its second look on, a reviewer is shown what changed since the last one. At the end the page says how many problems were fixed.

### Fixes

- An answer that reaches the Orchestrator's planner while it is at work is no longer lost, and **Build it** starts only the plan that you read.
- A remote machine is asked to stay awake while a chat works there.
- Pictures that Codex saves in a remote environment now appear in the chat.

## 0.73.0

### New

- Choose the model, effort and permissions from three simple menus under the message box. Models stand newest first, and the one your CLI uses by itself is marked **Default**.
- The Planner keeps your changes safe while its server is away, also when Mango closes, and sends them when it is back. It shows whether changes are saved and who else is online.
- Use the Planner in German and Russian. It follows the language you chose for Mango.
- Ask Codex too, in the planner's **Create with AI** and **Ask AI** and in Ask Mango. This needs Codex 0.158 or newer.
- Install the GitHub CLI on Linux and macOS without Homebrew.

### Fixes

- Choose files from remote projects in the Planner.
- Say why Claude Code or OpenCode did not answer, in the planner's AI and in Ask Mango, such as a usage limit or a missing sign-in.
- Line the account row in the sidebar up with the bottom of the right pane.

## 0.72.1

### Fixes

- On Windows, you can start remote chats and reconnect to running chats again. This fixes the `mango-chat` shell syntax error in 0.72.0.

## 0.72.0

### Orchestrator

- The [Orchestrator](./guide/orchestrator) works in a new way. Say what you want to have at the end, and an agent writes a plan of small slices with the commands that prove each point. Change any line by hand, or say what should be different and get an answer.
- Up to four slices are built side by side, each in its own copy. Mango runs the checks itself, a second model reviews every change, and what passes lands on your branch one commit at a time.
- A slice that gets stuck waits for you with the reason and the buttons for it, while the others go on. Leave it out, let it land on your word, or take it out again later.
- A finished run lists what is still open. **Have them fixed** makes one more slice of it.
- Write to the whole run or to one slice at any time. Watch the slices in the list or in the Office.
- In a remote project a run works in its environment, also with Mango closed, and the phone can start and steer it.
- New runs no longer have teams of personas, workflows, planning on GitHub issues or a pull request for each phase. A run on its own branch ends with one pull request. New runs need Git: they do not work with Unity Version Control, Lore or folders without Git.
- Runs you already have [finish as before](./guide/orchestrator-teams).

### New

- Start from a template or reopen a recent page from Planner Home.
- Remote chats keep running when you close Mango.

### Fixes

- Voice input keeps the microphone available for calls on Mac and protects dictated drafts.

## 0.71.0

### New

- Dictate with **[Parakeet](./guide/features#voice-input)**, a new speech model that is faster and more accurate than the Whisper models. It knows 25 European languages, including English, German and Russian, and runs on your computer like they do.
- If you already use voice input, download Parakeet in **Settings > Voice** and choose **Use** if it isn't in use yet. Whisper stays for all other languages.

## 0.70.0

### Orchestrator

- Choose **[Office](./guide/orchestrator-teams#while-it-runs)** beside Graph to see your team at work in a live 3D office. Workers and reviewers have separate sections, and the room grows with the team.
- Select a desk to see recent activity, inspect a step, open a chat or address a message to that person.

### Planner 1.3.0

- Move a folder and its contents to a Planner server in one step.
- Preview an AI draft as a formatted page. Edit headings, lists, tables and databases in place, then apply the draft as one undoable change.

### Asset Browser 1.1.1

- Folder names now appear in full when they fit on one line.

Update [Planner and Asset Browser](./guide/features#plugins) in **Settings > Plugins**.

## 0.69.0

### Planner

- Organize documents and databases in nested folders. Write with blocks, link pages with `@`, and embed live database views in a document.
- See the same records as a table, board, list, calendar, gallery or timeline. Add attachments, relations, formulas and rollups.
- Use **Ask AI** on a page, a selection or database rows. Type or dictate a request, review the proposed edits and choose what to apply. Undo the whole change in one step.
- Transcribe your microphone, desktop audio or both with a local speech model. Keep the transcript as a page or use it to draft notes and linked tasks.

Install or update [Planner](./guide/features#plugins) to **1.1.0** in **Settings > Plugins**. For transcription, download a speech model in **Settings > Voice**. Sending text to an AI model is optional.

## 0.68.0

### Asset Browser

- See [Unity prefabs](./guide/features#plugins) (`.prefab`) in 3D, put together from the models, materials and textures they use, and materials (`.mat`) on a lit ball. Files are found by the ids in Unity's `.meta` files, so add a project's folders with these. Models wear the materials their `.meta` gives them, too.
- Agents can look at prefabs and materials. Saving one into the project brings along the files it uses.
- Upload many small files much faster: they share requests now, and the folders they need are made in one go.
- Keep the search always in view.
- The second line under a file's name is no longer cut off with larger text.

For faster uploads and prefabs in collections on [Mango Cloud](./guide/mango-cloud#assets), update the server too.

## 0.67.0

### Asset Browser

- Add the Asset Browser plugin for a team's game files: models, textures, sounds, videos and text. One click shows a file beside the list, and opening it gives it the whole tab. Install it in **Settings > Plugins**.
- Share collections on [Mango Cloud](./guide/mango-cloud#assets): add people who can view, edit or manage them, in Mango or on the dashboard's new **Assets** page. Update the server to get it. Its daily backup does not contain these files.
- Keep collections in folders on your computer, without a server.
- Import Unity packages (`.unitypackage`) into a collection and choose which files to take.
- Let [agents find assets](./guide/features#assets-for-agents) in your collections, look at pictures and models, and copy files into the project.

### New

- Plugins can give agents tools, take dropped files and open the system's file dialog.

### Fixes

- Fold a chat's sub-agents again from the row that opened them. Mango remembers the choice after a restart.
- Mango Cloud: call the Lore server just "Lore" on the dashboard.

## 0.66.0

### New

- Mango Cloud: check for a new version from the dashboard, with **Check now** in its settings.

## 0.65.0

### New

- See what is in your Lore repositories on [Mango Cloud](./guide/mango-cloud#lore)'s dashboard: browse the files of any branch, read them, see who changed what and when, open a change with its diffs, and look at the files as they were then. Update the server to get it.

## 0.64.0

### Environments

- An environment on Mango Cloud is private to whoever added it, admins included. Its owner gives other people [access](./guide/mango-cloud#give-someone-access) one by one, plain members too, from **Settings > Mango Cloud**, the dashboard or with an invite. Update the server first, then the apps. What was shared on 0.63 belongs to whoever changed it last, and admins whose computers already use it keep their access.

### New

- Give every agent the screenshot tool in environments with a desktop.

## 0.63.0

### New

- Add [Mango Cloud](./guide/mango-cloud), an optional server of your own with a dashboard. It shares environments, a Lore server and the Planner's boards between your computers, your phone and your team. Connect in **Settings > Mango Cloud**.
- Install new Lore servers on Mango Cloud, no longer from the desktop. Servers already set up in an environment or on a machine keep working from their pages.
- Set the environment's tab apart from the tools, with its icon.

## 0.62.1

### Fixes

- Show a picture at full size every time it is opened.

## 0.62.0

### New

- Choose agent, model and effort in one picker, the same everywhere: in the composer, in settings and in the Orchestrator.
- Open a folder in an environment from its own menu entry, **Open folder in environment…**. It replaces the "Projects go to" setting: **Open folder** now always means this computer.

## 0.61.0

### New

- Sign in to Lore from an environment's Lore row.

### Fixes

- Say when an environment is out of storage, and never leave a failed run going there.
- Center the account row in the sidebar when it has no second line.

## 0.60.2

### Fixes

- Show a remote project's run on every computer.
- Keep long model menus short, searchable and readable.

## 0.60.1

### Fixes

- Never pause a run that keeps going without you.

## 0.60.0

### New

- Start an Orchestrator run from a chat with `/orchestrator` and your goal, and follow its progress and summary there. This is off until you choose Ask or Automatic in Settings > Agents.
- See a run's overall progress in its tab and in the chat that started it, with a short note on who is doing what.
- Ask Mango anything about a run: a model that knows the whole run now answers every question. This replaces the answers from saved reports, so each question uses quota.
- Set the default model and effort for new chats, for each agent, in Settings > Chats.
- See a progress bar for every usage limit. It turns amber from 80% and red once the limit is used up.
- Collapse the plugin list in the sidebar. Mango remembers your choice.

## 0.59.2

### Fixes

- Stop pausing a run over changes its own team left in the project folder.

### Performance

- Open the window at once with a large chat history.

## 0.59.1

### Fixes

- Read the phases of an Orchestrator workflow by their proper names, such as "Visual review" instead of "visual review", in your interface language.

## 0.59.0

### New

- Work in a redesigned app: one sidebar with your projects as folders, named tabs in the tool window, and the same fields, buttons and menus everywhere.
- Show one project on its own from its row in the sidebar. This replaces the separate project view.
- Follow an Orchestrator run as a live graph, with a timeline and its results, pictures included. One box holds its questions and your messages to the team, and the team's chats open from the run.
- Let a run keep going without you. It settles its own questions and repairs failed steps, but never grants a permission. This is on in new runs, and you can turn it off in the run's settings.
- See when a run did not reach its goal: it now ends as Incomplete instead of Done.
- Set up an environment from one page that shows what to do next. Each tool installs, updates and signs in on its own row.
- Pick a color scheme by name from small previews, with solid colors and gradients in separate groups.
- Show a project's settled and archived chats from its menu.
- Find plugins such as Planner in their own section of the sidebar.

## 0.58.0

### New

- See which machine or instance hosts each remote project in the Workspace sidebar. The server icon turns red when Mango can't reach it.
- Filter files by name or path in Changes and stage or unstage just the matches.
- Use the redesigned text fields and dropdowns across the desktop app.

### Fixes

- Resume interrupted Orchestrator runs in remote environments with saved progress and queued messages intact.
- Hide closed Orchestrator drafts from the sidebar and keep them for when you reopen the project’s Orchestrator.
- Remove worktrees with long paths on Windows. If Git leaves files behind, review the folder before confirming cleanup.

### Performance

- Switch chats faster from the sidebar, especially with long conversations.
- Reduce memory use during remote builds by using disk space for temporary files when available.

## 0.57.0

### New

- Keep workers busy across independent tasks and approved phases.

### Fixes

- Enforce GitHub requirements and move settled teams out of the active sidebar.
- Honor German requests for issues and pull requests.
- Refresh the tracker repository when a run resumes.

## 0.56.0

### New

- Share a single machine over Tailscale while Tailscale SSH is on.

### Fixes

- Leave a machine already on the tailnet as it is when signing in to Tailscale.

## 0.55.0

### New

- Ask OpenCode models in Ask Mango.

## 0.54.2

### New

- Show the Ask Mango model with its mark and what it costs.

### Fixes

- Keep runs driven in the environment from going back to older copies.
- Answer Ask Mango questions with Claude again.

## 0.54.1

### Fixes

- Show personas working while the environment drives the run.

## 0.54.0

### New

- Start an Orchestrator draft from a chat message, linked issue, failed CI job or Planner item. Choose a workflow and, with a Codex lead, turn on **Plan first** to approve the plan before anyone edits files.
- Assign up to eight workers to independent tasks. Open **Tasks** and switch to **Graph** to see which tasks depend on others.
- Review changes and test results by phase. Open **Needs you** to answer questions or sign off on a phase.

### Fixes

- Click a link in chat to preview a text file outside the project, including logs, Markdown and source code up to 5 MB. The preview is read-only.

## 0.53.0

### New

- Open **Messages** in the Orchestrator run header to see the team conversation across all phases. Tags show goal changes and the status of each message. You can close the dialog and switch phases without losing your draft.

### Fixes

- Long run titles now stay compact in the header and sidebar. Expand **Goal** to read the full text and see attachments.
- Each team member’s edit button now lines up with their name.
- Dropdown arrows now sit farther from the edge of the field.

## 0.52.0

### New

- Select a phase in the Orchestrator to see its tasks, reports, reviews and findings together. Use the up and down arrow keys to switch phases, or select the active phase to follow progress again.
- Use **Compare results** to read reports from completed phases together. Open **Run usage** to see token counts and reported costs for each persona.

### Fixes

- Each review round now groups likely duplicates and shows both the number of unique issues and the total reports. Expand a finding to compare reviewers’ evidence.
- Turn on **Continue after blocked reviews** to let a run proceed when Codex blocks a review. Mango marks the review incomplete. Runs still pause by default.

## 0.51.0

### New

- Send a follow-up or change the goal to resume a finished Orchestrator run. Collapse **Messages to the team** without losing your draft.
- Open **Report** as soon as a worker finishes a task, or use **Results** to compare completed phases. Both show screenshots when available.

## 0.50.1

### Fixes

- Restore goal edits and team messages for runs in the environment.

## 0.50.0

### New

- Attach files or paste screenshots into an Orchestrator goal to share them with the team.

### Fixes

- The Orchestrator now pushes commits after each phase when **Push to GitHub** is enabled. If a push fails, **Resume** retries it without repeating the team's work.

## 0.49.0

### New

- Format GitHub plans, delegate review fixes and collapse long reports.

### Fixes

- Clear the failure mark after a newer release succeeds.

## 0.48.0

### New

- Message the team and change the goal while a run goes on.

### Fixes

- Go on when a reply leaves background work running.

## 0.47.0

### New

- Orchestrate a team of agents on a project and ask another agent from a chat.
- Plan on GitHub, run teams inside remote environments, and set each reviewer's strictness.

## 0.46.0

### New

- Open markdown links in the editor.
- Group chats by open project in workspace view.
- Save approval rules for one or all projects.
- Jump to earlier prompts and copy long code blocks from either end.
- Reply to earlier messages and steer the active turn.

### Fixes

- Preview Blender files and offer to open binary files in their default app.

## 0.45.0

### New

- View images, video and sound in diffs and the file tree.
- Steer, queue or send now while the agent works.
- Link OpenCode usage to settings and console.

### Fixes

- Allow force cleanup after worktree removal fails.
- Follow a worktree the agent adds with git in its shell.

## 0.44.0

### New

- Copy a project's untracked `.env` files into a new worktree.
- Remove a worktree once its work is merged (Settings > Version control > After merging).
- Pick the branch a new worktree starts from before the first send.
- Manage worktrees from a dropdown beside the branch.
- Use the Ripe mango logo throughout the desktop and mobile apps.

## 0.43.0

### New

- Switch to the base branch and pull after merging.

## 0.42.1

### Fixes

- Notify when a reply is ready while background tasks run.

## 0.42.0

### New

- Show agent activity only for chats that need you.
- Choose where each file type opens.

### Fixes

- Show the red Stop button while a chat runs.

## 0.41.0

### New

- Show color schemes as named previews in groups.

### Fixes

- Keep stacked settings rows at their content's height.

## 0.40.1

### Fixes

- Open local file links in the browser view.

## 0.40.0

### New

- Add a layout builder and optional status bar widgets.

### Fixes

- Run Codex in full auto without a sandbox.

## 0.39.0

### New

- Keep the Codex app-server between turns.
- Add muted gradient color schemes.

### Fixes

- Keep the local Lore service running.

## 0.38.0

### New

- Add file context menus and open local HTML in the browser.

## 0.37.0

### New

- Show background tasks and sub-agents in OpenCode and Codex.

## 0.36.0

### New

- Pick several changed files and act on all of them.

## 0.35.5

### New

- Highlight .env files.

### Fixes

- Keep .env files visible when excluded files are hidden.

## 0.35.4

### Fixes

- Let mcp tools run in full auto.

## 0.35.3

### Fixes

- Pass the chat's approval policy and sandbox as flags.

## 0.35.2

### Fixes

- Show the context percentage from a chat's first turn.

## 0.35.1

### Fixes

- No accent outline around the composer on focus.

## 0.35.0

### New

- Widen the chat column by half.

## 0.34.0

### New

- Simplify the chat with one run menu, named steps and a quieter layout.
- Update installed language servers.

### Fixes

- Offer models the CLI's list lacks.
- Run configurations in the chat's worktree.

## 0.33.1

### Fixes

- Keep reasoning effort level names from overlapping in the run menu.

## 0.33.0

### New

- Show a branch's commits to push and pull, and its changed files, as icon pills in the titlebar.

## 0.32.0

### New

- Update an installed CLI from its settings page.

## 0.31.0

### New

- Give a command several ports to forward.

### Fixes

- Show every model Codex offers, including the ones it hides from its own picker.

## 0.30.0

### New

- The Pull requests window leads with a merge verdict: whether it can merge, its checks and review, and the merge button; the checks list sits under the description, and Open on GitHub, Refresh and Unlink stay pinned at the foot.
- Give the composer more room in an ongoing chat.
- Remove worktrees from the branch popup.

## 0.29.0

### New

- Default agent, model and reasoning effort per environment, set on its page: new chats there start with them, and a project can still set its own.
- Open a terminal on an Incus server itself, as your SSH user, from the server's page.

### Fixes

- An environment Mango cannot read, such as a single machine whose setup failed or was stopped, no longer leaves an empty page; it still offers Check again and Remove.

## 0.28.0

### New

- Pick OpenCode's reasoning effort per chat (the levels its model accepts), and see the OpenCode Go allowance and Console budgets in Usage limits once an OpenCode account is connected.

### Fixes

- Thoughts stay collapsed while they stream; a click opens them.

## 0.27.2

### Fixes

- Show whether the agents are signed in inside an environment.

## 0.27.1

### Fixes

- Show the terminal when signing in to OpenCode in an environment.

## 0.27.0

### New

- Add OpenCode as an agent.

### Fixes

- Changes: files move between groups as soon as they are staged or unstaged.
- Usage leaves out agents that are signed out or could not be reached.

## 0.26.0

### New

- Share single machines with a link.
- Show screenshots from remote desktops in the chat.

## 0.25.0

### New

- Add a GPU desktop and Unity for single machines.

## 0.24.0

### New

- Editor: click the language server status to see what the server is working on.

### Fixes

- The editor header shows the whole file name.
- A tab's close button stays at its right edge.
- Tabs with short file names no longer leave empty room.

## 0.23.0

### New

- Editor: a Java language server for hover, completion and go to definition in Java files.

### Fixes

- File tabs show the whole file name.

## 0.22.0

### New

- Drag files and tabs into the tab bar, and open clicked files in their own tabs.

## 0.21.0

### New

- Save plugin repositories and browse every plugin in them.

## 0.20.5

### Fixes

- Space a menu row's aside icon from its text.

## 0.20.4

### Fixes

- Changes: a file's checkbox ticks the moment it is clicked, and quick clicks on several files are no longer lost.

## 0.20.3

### Fixes

- Even more room between the icon and the text in the start screen's recent project chips.

## 0.20.2

### Fixes

- More room between the icon and the name in the start screen's recent project chips.

## 0.20.1

### Fixes

- Settled chats sit in one group in the sidebar, and the sidebar no longer scrolls sideways.
- Top-level branches line up with folders in the branch popup.

## 0.20.0

### New

- Islands layout, redesigned menus, dialogs, tool windows and settings.

## 0.19.0

### New

- Right-click a file in Changes for its menu: open the diff or the file, stage, unstage or discard it, show it in the file manager, copy its path, delete it, or add a new file to `.gitignore`.

## 0.18.0

### New

- Run Claude Code on other model providers beside your Claude subscription: DeepSeek, the GLM Coding Plan, Kimi Code, MiniMax or a custom Anthropic-compatible endpoint, set up with your key in Settings > Agents > Other providers.

## 0.17.1

### Fixes

- The sidebar's right-click menu is wide enough for its full labels.

## 0.17.0

### New

- Right-click the sidebar's empty area for Mango's own menu.
- The branch popup shows the project's worktrees.
- Hover, go to definition and errors in Vue files.

### Fixes

- The editor's right-click menu has its background and border again.

## 0.16.1

- The Focus timer, Scratchpad, CSV preview, Turn chime and Copy as Markdown plugins are no longer in the official catalog. Installed copies keep working but get no updates.

## 0.16.0

### New

- Settings merges Git and Lore into one Version control system section.
- Run several commands in one run configuration, and move a run off a port that is already taken.

### Fixes

- The new chat menu shows its rows in full.

## 0.15.0

### New

- Add single machines without Incus, set up with the same components, and move the Lore server setup into them.
- The Git hosting section of Settings is now called just Git.
- Preview Markdown files beside the editor, as in JetBrains IDEs.

### Fixes

- Live dictation no longer invents words.

## 0.14.0

### New

- Run configurations in the titlebar, detected per sub-project, with ports forwarded from remote projects.

## 0.13.3

### Fixes

- The Releases window lists Android apps (`.apk`, `.aab`) under Android instead of Linux.

## 0.13.2

### Fixes

- Show pulled revisions with their message and date in the log.

## 0.13.1

### Fixes

- Fetch and Update now drop remote branches that were deleted on the remote (merged pull requests, say): they no longer stay listed under Remote.

## 0.13.0

### New

- An Actions tool window shows the project's recent GitHub Actions runs or GitLab pipelines, for all branches or the current one, with each run's jobs.
- The commit button can commit and push in one step: pick Commit or Commit and push from its menu (git and Lore), and Mango remembers the choice.

## 0.12.3

### Performance

- Large Unity and Lore projects no longer make the window lag: the Git log's file list and the Files tree draw only the rows in view, and Lore reads status, history and branches from the local copy instead of asking the server each time.
- A large chat history no longer slows the app down: only the chats that changed are saved, and a streaming reply redraws only what changed.
- An open browser tab no longer keeps the app busy while nothing happens.

## 0.12.2

### Fixes

- On Windows, a Lore server's sign-in actions (set up, add or remove a user, the GitHub secret, turn off) and the actions on a Lore server on an SSH machine start again: they failed with "The filename or extension is too long" before reaching the server.

## 0.12.1

### Fixes

- `lore login` finishes again on a Lore server whose sign-in was set up or changed with 0.12.0: the sign-in page said "Unregistered redirect_uri". To repair such a server, open its sign-in and choose Change…, then Apply.

## 0.12.0

### New

- Open settings from the welcome screen.

### Fixes

- A Lore server's sign-in no longer stops answering after a token refresh (`lore login` failed with exit code 28). Mango now installs Dex 2.45.1 and a watchdog that restarts Dex if it hangs; to update a server, open its sign-in and choose Change…, then Apply.

## 0.11.0

### New

- Resolve merge conflicts in a three-pane merge editor, for git and Lore: accept yours, theirs or both per block, then mark the file resolved.
- Changes shows a merge, rebase, cherry-pick or revert in progress, with Continue, Skip and Abort, and can hand the conflicts to the chat's agent ("Solve with agent").
- Create a Lore repository in an existing folder, with a `.loreignore` suggested from `.gitignore`, Unity VCS or a Unity template. "Initialize repository" in Changes offers Git or Lore.
- Changes and the titlebar show which version control a folder uses (Git, Unity VCS or Lore).
- Lore can be installed from Get started.
- The Git log opens on all branches.

### Fixes

- The Git log works for Lore repositories instead of showing "Detached HEAD".
- Changes stays responsive with tens of thousands of changed files, in Lore and git.

## 0.10.3

### New

- Sign in to a Lore server from its environment page.

### Fixes

- A Lore server with sign-in that was saved without its port (`lores://domain`) gets port 41337 back by itself.

## 0.10.2

### Fixes

- Lore servers with sign-in are reached at their own port (`lores://…:41337`): without it the Lore CLI used port 443 and failed with "invalid compression flag: 84". Press "Use as Lore server" again to update a saved one.

## 0.10.1

### Fixes

- Requiring sign-in for a Lore server no longer stops with exit code 2 on its first setup.

## 0.10.0

### New

- Add /handoff to go on in a new chat from a short handoff.
- Require sign-in for Lore servers Mango sets up.

## 0.9.0

### New

- Add Epic Games' Lore, its servers, and servers Mango sets up.

## 0.8.0

### New

- Transcribe voice input live while recording.

## 0.7.0

### New

- GitLab in remote projects: `glab` runs inside the environment, signed in there, and falls back to this computer's sign-in when the environment has none.

## 0.6.0

### New

- Planner server: each space has people, and everyone can rename themselves (`POST /v1/me`, `planner-server person rename`).
- Assign people in planner collections, Notion-style.

### Fixes

- Show a planner server's collections when Mango starts.

## 0.5.0

### New

- Add the Planner plugin: boards and tables for tasks and notes.
- Sync Planner collections through a self-hosted planner server.

## 0.4.1

### Fixes

- Keep Claude Code running through attachments, Stop and passing errors.

## 0.4.0

- Choose from how many tokens large chats are compacted after a break, also per project.
- Change model or effort in a Claude Code chat without restarting it.
- Stop losing a message sent while Claude Code compacts a chat.

### New

- Offer to compact large Claude Code chats after a long break.

### Fixes

- Notice when a Claude Code chat went on in a terminal.
- Show only a reply's own cost when a Claude Code chat is resumed.

## 0.3.1

### Fixes

- Stop re-sending edited instruction files with every message to Claude Code.

## 0.3.0

### New

- Show a remote environment's usage limits in its projects.
- Add German and Russian interface languages.

## 0.2.0

### New

- Send PDFs and other files to agents in remote projects.
- Support GitLab for merge requests, issues, pipelines and releases.

### Fixes

- Say the name is taken when renaming a folder onto an empty one on Windows.

## 0.1.48

### New

- Open the project's GitHub repository from the titlebar and the phone.

### Fixes

- List the models a remote environment's agent offers.

## 0.1.47

### New

- Keep language servers loaded and tell them about changes on disk.

### Fixes

- Always offer an Other field on agent questions.

## 0.1.46

### Fixes

- Keep a running chat's messages when another device saves it: opening a remote chat on the phone while it ran on the desktop stopped the phone from seeing new messages, and the desktop lost the run's messages when it ended.

### Performance

- Fetch and Update in remote projects take one SSH round trip instead of five or six, so they finish seconds sooner on a distant server.

## 0.1.45

### Fixes

- Keep a chat in its project when its agent changes folders: a `cd` into a subfolder no longer counts as a worktree, which made Files, Unity detection and language servers work in that subfolder. Chats already caught by it go back to their project.

## 0.1.44

### New

- Colour types, methods and constants as the language server knows them.
- `/create-release` in any chat: the agent picks the next version, runs the checks, tags, pushes and publishes a GitHub release, following the project's own release steps.

## 0.1.43

### New

- Open decompiled library source on go to definition in C#.

## 0.1.42

### New

- Add autosave, autocomplete, language servers and a smooth caret.

## 0.1.41

### New

- Add the Unity plugin: file icons, `.meta` files that stay hidden and follow their assets, project details and reference search.
- Let plugins shape the Files view, file icons and editor languages.

### Fixes

- Size SVG plugin icons like the other icons.
- Keep agents starting on Windows when several plugins add to the system prompt.

## 0.1.40

### New

- Add view options and excluded files to the Files view.
- Build the Git log into Mango, so it no longer needs a plugin: an installed Git log plugin stops running and can be removed.
- Add create, rename, duplicate and delete to the Files view.
- List a fork under the chat it was branched from.

### Fixes

- Show restore on the maximize button when maximized, keep new chat on one line.
- Recognise ignored files in and next to submodules and linked folders.
- Show an empty history in the Git log for a repository with no commits.
- Keep what you type elsewhere out of a file that finishes opening.

## 0.1.39

### New

- Move the sidebar toggle into the sidebar.
- Git log plugin, a commit graph in the bottom panel.

## 0.1.38

### New

- Show every tool window on the stripe again, with terminal and environment at its foot.

## 0.1.37

### New

- Install plugins from git, browse the official catalog, plugin api.

## 0.1.36

### New

- Show the agent's plan and usage in the sidebar footer.
- Group appearance options and make uchiha visibly red.
- Show the tokens and cost a reply used.
- Put the tool windows behind one button with a dropdown, and clear the env, panel, settings and usage buttons from the titlebar.

### Fixes

- Stop the agent with Esc wherever focus is.

## 0.1.35

### New

- Replace the app mark with a mango split down its ridge.
- Copy, edit, ask again, branch and pin messages, find and jump through a chat.

## 0.1.34

### New

- Browse the project's open pull requests when no chat is open.

## 0.1.33

### Fixes

- Remove recent projects from the project menu.
- Remove a branch's worktree when deleting the branch.

## 0.1.32

### New

- List projects as one list in the project menu.

## 0.1.31

### Fixes

- Stop listing projects as open in a window that let them go.

## 0.1.30

### New

- Write the changelog from commits when bumping.
- List recent projects in the project menu.
- Title each window with its project's name.

## 0.1.29

### New

- Add a releases tool window with the runs that build them.
- Split two chats from different projects side by side.

## 0.1.28

### Agents and chats

- **Link pull requests and issues:** pick an open pull request or issue from the Pull requests tool window to link it to the chat.

### Mobile

- Pull requests on the phone, as on the desktop.
- Categorized settings, live chats and four new color schemes (Ink, Cocoa, Neon and Solar).

### Builds

- The macOS app is signed and notarized, and the iOS app ships through TestFlight.

## 0.1.27

### Agents and chats

- Menu flyouts of the run menu open from their row and animate.

## 0.1.26

### Agents and chats

- **One run menu:** pick agent, model, effort and permissions from a single menu.
- **Context window:** a chat shows how full the agent's context window is.

### Mobile

- Categorized settings, appearance options and project folders.

## 0.1.25

### Environments

- The browser reaches dev servers that listen only on IPv6 in remote environments.

## 0.1.24

### Windows

- Each window closes on its own, and Mango asks where to open a project.

## 0.1.23

### Settings

- **Notifications and shortcuts:** desktop notifications when a chat needs you, finishes or fails, and keyboard shortcuts you can rebind.

### Environments

- **Java:** add Java through SDKMAN, and pick Node and Java versions.
- Remote agent runs get the login's umask.

## 0.1.22

### Agents and chats

- **Tabs per pane:** each split pane has its own tab strip.
- A chat's tab and pane close when the chat is settled.

### Environments

- **Docker** is a one-click component.
- Remote agent runs stay alive and reconnect after a dropped connection.

## 0.1.21

### Windows

- Open projects and chats in their own windows.
- Long project names fit in the project menu.

### Mobile

- Pictures from agent replies show on the phone.

## 0.1.20

### Agents and chats

- **MCP servers:** add your own MCP servers to agent chats.
- The empty chat pane no longer suggests prompts.

### Environments

- A headless Chromium component for agents.

### Mobile

- **The iOS app:** open remote environments and their chats from the phone.

## 0.1.19

### Environments

- A remote project's chats are kept in its environment, so other computers see them.

## 0.1.18

### Builds

- **macOS:** builds and downloads for Apple Silicon and Intel.

## 0.1.17

### Interface

- Smooth transitions across chats, panels, lists and settings.

### Environments

- The branch popup and Files are faster on remote projects.

## 0.1.16

### Interface

- Polish for the titlebar, menus and the in-app browser preview.

## 0.1.15

### Interface

- A rebuilt titlebar with widgets and one aligned header row.
- Tab titles no longer sit below their icons.

## 0.1.14

### Agents and chats

- **Questions in the chat:** answer questions from the agent and from MCP servers right in the chat.
- **Changed files:** shown under replies and as markers in the editor gutter.

### Version control

- **Unity VCS:** locks, shelves, merge, per-chat workspaces and code reviews.

### Interface

- Tabs are pills with file-type icons.

## 0.1.13

### Environments

- **Rename and resize:** an environment's ⋯ menu gains **Rename…** and **Resize…**. Renaming a running environment stops and restarts it, and its projects, chats, worktrees and terminals move along. Resize sets CPUs and memory and grows the root disk (a disk only grows; a VM's file system grows on its next start).
- An environment's page shows its root disk size.

## 0.1.12

### Agents and chats

- **Worktrees in the sidebar:** the **+** in Active is a split button with **New chat in a worktree** (`Ctrl/⌘ Shift N`) and **Continue in** an existing worktree. A worktree chat starts without a dialog: the worktree is made on a branch named from its first message.
- **Worktrees in Changes:** a linked worktree shows how many commits it is ahead of its base, with **Merge into** the base, **Pull request**, and Reveal in Files, Open terminal here and Remove worktree. Chats follow Claude Code when it enters or leaves a worktree itself.

### Settings

- **More color schemes and appearance options:** Teal, Green, Red, Slate and Uchiha (black and crimson) join the color schemes, and Settings > Appearance gains Text size, Corners and Animations.
- **Settings rail:** General and Technical are headlines with their sections under them. General holds Preferences (the old General page), Appearance and Voice; Technical holds Environments, Terminal and the new Maintenance page, which now has Updates.
- **Fonts and project badges:** choose the interface and code fonts in Settings > Appearance (five each), and a project's badge now shows in the titlebar and the Recent list.
- **Behaviour** in Settings: the send shortcut, queue or steer for messages written while the agent works, and how many tool calls a chat shows.
- **Projects** in Settings: per project, a display name and badge color, pinning, archiving, the agent, model and permission mode new chats start with, and removing the project.
- **Archive** in Settings: all archived chats in one list, to restore or delete.
- **Confirmations:** optional questions before a chat is archived or deleted (Settings > Preferences).
- **Environment variables** in Settings > Projects: a project's `.env` files as fields or raw text, values hidden until shown, a warning with **Add to .gitignore** for a file git does not ignore, and no silent overwrite when the file changed on disk.

## 0.1.11

### Agents and chats

- **Queued messages:** a message written while an agent works waits in a queue above the input and goes out as the next turn, so the run is not disturbed. **Send now** hands it to the running turn instead; the agent reads it at its next step. Stop keeps the queue but sends nothing.
- **Worktree chats:** a chat can work in its own git worktree (`Ctrl/⌘ Shift N`), so several agents change one project at once without touching each other's files. The titlebar, Changes, Files and new terminals follow the chat in front.
- Chats are saved in a SQLite database.

### Settings

- **Notifications:** a desktop notification when a chat needs you, finishes or fails, while Mango is in the background; choose which, hide the chat's text, add a sound, and send a test, in Settings > Notifications.
- **Shortcuts:** change any keyboard shortcut in Settings > Shortcuts. Conflicts are refused, and tooltips, menus and the command palette follow your keys.
- **Changelog** in Settings and in the Settings menu of the sidebar: what changed in each version.

### Environments

- Remote projects open faster: ssh connections are reused and git reads are batched.

## 0.1.10

### Browser

- Browser tabs beside the chats, with tools the agents can use.

### Environments

- Files, pull requests and the branch work for remote projects.

## 0.1.9

### Agents and chats

- Mango's own **/create-pr** command.

### Settings

- **Subscription** and **Usage** tabs in Settings > Agents: the plan and organization each agent is signed in with, and its usage limits with their reset times. A limit that drops a lot before its scheduled reset is noticed and noted.
- The agent choice and Settings moved into menus in the sidebar footer.

### Sidebar and tabs

- Tabs have a context menu.

### Environments and pull requests

- Git runs inside remote environments, so the Changes view and the branch popup work there too.
- The pull request window shows the log of a GitHub Actions check.

## 0.1.8

### Environments

- **Remote environments:** run a project in a container or VM on your own server over ssh and Incus, with a terminal and desktop per instance. Set them up in **Settings > Environments**.

### Agents and chats

- Sub-agent chats show tree lines under their parent in the sidebar.
- Pictures in an agent's reply show when they come from files on your computer.

## 0.1.7

### Pull requests

- Merge a pull request from the Pull requests window, and see the list of its checks.

## 0.1.6

### Agents and chats

- **Pull requests and issues** an agent creates are linked to the chat and shown in a window on the right.
- **Background tasks** (commands run in the background, sub-agents) show under the message box, with their output and a stop button. Sub-agents get a chat of their own.

## 0.1.5

### Agents and chats

- **Slash commands** in the message box: type <kbd>/</kbd> for the commands and skills the agent offers.

### Files and changes

- Files and Changes moved to the right, next to the chat, as tool windows.
- Pictures open in an image viewer.

### Fixes

- The agent logo is centred on the chip label, and the effort meter is coloured for the default level.

## 0.1.4

### Agents and chats

- **Usage limits:** the 5-hour and weekly allowance of each agent, and when it resets.
- Runs of tool calls and thinking fold into one summary line.
- The Claude Code and Codex logos replace the plain dots.

### Source control

- Branch sections are folded by default, and you can clear local branches.
- Sync results are summarized instead of showing raw git output.

### Sidebar

- Settled chats show a lime check mark.

## 0.1.3

### Agents and chats

- **Steer a working agent:** keep writing while an agent works. Press <kbd>Enter</kbd> (or the send button next to Stop) and the agent reads your message at its next step, in the same turn. A message it can't take right then goes out as the next turn once the current one ends; Stop drops it.
- The effort chip shows the level a chat will run at even when none is picked: Claude Code's from your Claude Code settings, Codex's per model.

### Sidebar

- The chat list holds still while agents answer. Chats keep the order you gave them (new ones on top); a reply no longer moves a chat to the top.

### Fixes

- A chat from another project could end up in the main pane, without a tab or sidebar row, and a message typed into it ran in that other project's folder. Closing a tab, splitting and <kbd>Ctrl</kbd> <kbd>1</kbd>–<kbd>9</kbd> now stay within the active project's tabs.

## 0.1.2

### Agents and chats

- **Attachments:** paste a screenshot or copied files into the message box, pick files with the paperclip, or drop them on a chat. Claude Code gets images inline and other files by path, Codex gets images by path. Up to 10 per message, 25 MB each; large images are shrunk to fit the model's limits.
- Images that agents produce show in the chat and open in a viewer.
- The model picker lists every model the installed CLI offers your account.
- Reasoning effort is set per chat with a slider next to the model picker (Claude Code: low to max; Codex: the levels its model accepts).
- **Voice input:** press the microphone in the message box (or <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd>) and speak. Speech is transcribed on your computer by Whisper; pick, download and test a model in **Settings > Voice**.

### Files

- A **Files** view next to the chat list (<kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>E</kbd>) shows the project as a tree with git status. Files open in a Monaco editor tab; save with <kbd>Ctrl</kbd> <kbd>S</kbd>. Mango asks before closing unsaved edits and before overwriting a file that changed on disk.

### Look

- A new app mark: a ripe mango with a Roman capital M.

## 0.1.1

### Agents

- **Get started** opens on the first launch. It shows whether Claude Code, Codex and Git are installed and signed in, installs the missing ones with each vendor's own installer in a terminal inside the dialog, and signs in to the agents. Open it again from the command palette or **Settings > Agents**.
- **Settings > Agents** offers **Install…** for an agent that is not installed, instead of an `npm` command to copy.

### Sidebar

- The sidebar footer no longer has an **Open folder** button. Open a folder from the project menu in the titlebar, the command palette or <kbd>Ctrl</kbd> <kbd>O</kbd>.

## 0.1.0

The first release, for Windows x64 and Linux x64.

### Projects

- Start screen to open a folder, create a project (optionally with `git init`), or clone a repository with live git progress.
- Recent projects with their current branch; several projects open at once, switched from the titlebar.

### Agents and chats

- Real Claude Code and Codex runs through your installed `claude` and `codex` CLIs: streamed text, thinking and tool calls, diffs of edited files and command output.
- Permission modes per chat: Plan, Ask first, Accept edits, Full auto. Approvals ask before edits and commands as the mode requires (Allow once / Deny).
- Conversations resume across turns and app restarts.
- Chat statuses Working, Settled and Archived, plus Needs you and Failed while a run needs attention. Chats stay Working until you settle them with the check mark in the sidebar.
- Sidebar grouped by status, with Settled and Archived at the bottom where they fold away. Arrange chats by dragging, with <kbd>Alt</kbd> <kbd>↑</kbd> / <kbd>Alt</kbd> <kbd>↓</kbd>, or from the chat menu.
- Chat tabs, split view, per-chat drafts and a command palette.

### Source control

- Changes view next to the chat list: status, diffs in the main area (side by side or one column), stage, unstage, discard, commit and amend, fetch, pull, push, publish, history.
- Branch popup from the titlebar or the Changes view: search, update, push, fetch, and per branch checkout, new branch from, merge, rebase, rename and delete.
- Unity Version Control (Plastic SCM) workspaces in the same views through your own `cm` client: pending changes, diffs, checkin, undo, update, changeset history, and switching, creating, renaming and deleting branches.

### Terminal

- A real PTY docked at the bottom, with tabs.
- Shell discovery: login shell and `/etc/shells` on Linux and macOS; PowerShell, Command Prompt, Git Bash, MSYS2/Cygwin, Nushell and WSL distributions on Windows. Pick a shell per terminal, and set the default, font size and cursor in Settings.

### Settings and look

- Agents: install state, sign in and sign out through each CLI's own login, run in an embedded terminal. Mango never handles credentials.
- Default agent and permission mode for new chats.
- Dark, light and system themes; Mango, Blue, Purple, Pink and Graphite color schemes.
- Version and build commit in Settings > General.

### Updates

- Mango checks the latest GitHub release at launch and every hour, and shows **Update** in the titlebar when a newer version is out.
- **Update and restart** downloads the installer for your platform, verifies its signature, installs it and restarts Mango (Windows installer or MSI, AppImage, `.deb`, `.rpm`).
- Automatic checks can be turned off in Settings > General.

# Orchestrator

A team of agents builds a piece of software from a goal you write. The team is yours: you decide who is on it, what each one looks after and which agent and model each one runs on. Mango coordinates them in phases, with reviews and fix rounds, and you can watch every step and step in at any point.

## The team

Every team has one **lead**. It plans the work in phases, briefs the others, builds what is left, fixes what the reviewers find and commits. Beside it you can add:

- **Workers**, who take the tasks the lead hands out in each phase.
- **Reviewers**, who inspect each phase and never change files. Each looks after one concern: security, the interface, the accounting rules of an invoicing app, whatever matters for this product.

Each persona has a name, a one-line focus, a brief (its instructions, in plain sentences) and its own agent, model and effort, so one team can mix Claude Code, Codex, OpenCode and providers. Providers run only on this computer, so a remote project's team uses the CLIs.

## Set up a run

Open the Orchestrator from **New chat ▾ > Orchestrator** in the sidebar, the project's menu, the command palette (**Open the Orchestrator**) or <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd>. It opens as a tab beside the chats, one per project, with a new draft that has only the lead.

1. Write the **goal**: what to build, as you would brief a team.
2. Build the **team**. **Add persona** adds a blank worker or reviewer, one from a template (Builder, UI and UX, Security, Code quality, QA and testing, Performance, Accessibility) or a domain expert for a field you name. Nothing is added for you. Click a persona to edit it; the arrows (or <kbd>Alt</kbd> <kbd>↑</kbd> / <kbd>Alt</kbd> <kbd>↓</kbd>) reorder the team.
3. Or **Generate…**: an agent of your choice designs personas for a description (the goal, to begin with), 1 to 8 of them, replacing the team or adding to it. It uses that agent's quota. The result is an ordinary team you can edit.
4. Choose the **settings**: the permission mode the team's chats run in (in Ask first, every approval waits for you in the persona's chat), review rounds per phase (0 to 5), how many tasks run at once (1 to 4), and whether the lead commits after each phase.
5. **Start**. What still stops a start (no goal, an unnamed persona, two leads…) is listed beside the button and shown on the persona it is about.

## While it runs

The lead plans the phases first. Then, phase by phase: the lead splits the phase into tasks, the workers do them (several at once, in the same folder), the lead integrates and builds the rest, and the reviewers check it. When a reviewer asks for changes and another round is left, the lead fixes the findings and the reviewers who asked look again. What is still open when the rounds run out is deferred, and the next phase starts. Once every phase is done, the lead checks the goal is met (and may add a few phases), then writes a final summary.

The Orchestrator tab shows:

- The state in words ("Phase 2 of 5: reviewing", "Needs you", "Paused", "Done") and a meter with one segment per phase.
- What happens now: who is working on what.
- The **phases**, each opening to its goal, the tasks with each worker's report, what the lead built, and the review rounds with every reviewer's verdict and findings (blocker, major or minor; open, fixed or deferred).
- The **team**: each persona's state, turns, tokens, cost when the agent reports it, and the findings it raised. Click one to open its chat.
- The **numbers**: time running, agents' time at work, turns, tokens in and out, cost, tasks, review rounds and findings.
- The **activity** log, newest first.

**Pause** lets the turns under way finish, then stops. **Stop** ends them now (asked twice). **Resume** goes on from where it was, also after a failure or a restart of Mango. While a run is paused you can change its settings and edit the personas' names, focus, briefs and models; the goal and the team's make-up stay as they were planned.

## The team's chats

Each persona works in a chat of its own. While the run exists, those chats are listed under the run in the sidebar (fold them with the arrow), not among the project's chats; the filter still finds them. A team chat names its persona in the tab strip, and the messages Mango sent read "Task from the Orchestrator". You can open any of them and write in it.

In focus mode the rail has an Orchestrator button with the run's state in its corner; the team's chats stay off the rail, except the one on screen.

## Earlier runs

**New run** puts the current run under **Earlier runs** at the bottom of the tab and starts a new draft. There you can look at an earlier run, restore it (the current one is put away in its place) or delete it, with or without its chats. A run that is deleted leaves its chats as ordinary chats unless you delete them with it.

## Good to know

- A run uses each persona's own account, for every turn. Nothing retries by itself: a turn that fails or is stopped pauses the run with the reason, and **Resume** sends that job again. A worker's failed task is the exception: the lead finishes it when it builds the phase.
- The work is bounded: review rounds per phase are what you set, the lead may add at most three phases when it checks the goal, and it checks at most twice.
- The whole team works in the project folder, on the branch it is on. Workers running at once are told to keep to their own files; set **Workers at once** to 1 if their tasks tend to overlap.
- Reviewers are told never to change files; nothing stops an agent that ignores it, so with **Commit after each phase** on, each phase is one commit you can look at or revert.
- A run is saved on this computer with the chats. In a remote project the team's chats are mirrored into the environment like any chat, but the run itself is not: another computer sees the chats, not the Orchestrator tab's record.
- Only the window that has the project drives its run.

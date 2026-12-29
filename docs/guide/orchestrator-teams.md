# Runs with a team

Before runs were built from [slices](./orchestrator), a run had a team: a lead who planned the work in phases, workers who took tasks, and reviewers who checked each phase. You can no longer start one. A run you already have keeps working as it did, and this page is about following it, answering it and finishing it.

Open it like any run: from its row in the sidebar, or from **Earlier runs**. It is a tab with the run in the middle, a message box below, and the **Run** tool window beside it with the team and the details of whatever you select.

## While it runs

The line above the message box says where the run is and offers the one thing to do about it: **Pause**, **Resume**, the answers to a question, or **New run** once it is done. Select the line to jump to the step it talks about.

**Overall progress** at the top names what was finished last, who works on what and what is left. The percentage is an estimate and can change with the plan.

The switch beside the line changes how you look at the run:

- **Graph**: every step, from top to bottom.
- **Office**: each member of the team at a desk. Select one to see what they do. The [shortcuts](./shortcuts.md#orchestrator-office) are those of any run.
- **Timeline**: a bar for each step, one line for each member. The brighter steps decided how long the run took.
- **Results**: what the team made.

In a narrow window the switch is a menu.

### Run graph

![The run graph of a sample run in its third phase, with two finished phases on one line each and the phase under way unfolded into its steps. The Run tool window beside it lists the team, the open findings and what was made so far](/orchestrator-graph-dark.png){.dark-only}
![The run graph of a sample run in its third phase, with two finished phases on one line each and the phase under way unfolded into its steps. The Run tool window beside it lists the team, the open findings and what was made so far](/orchestrator-graph-light.png){.light-only}

A finished phase is one line. Select it to unfold its steps: the tasks, the step that puts the work together, the reviews, the fixes, and **Checks and commit**. Steps that ran at the same time sit side by side.

Select a step for its task, report, pictures, findings, checks and changed files. **Open chat** opens the conversation behind it. **Esc** goes back to the team.

![A review selected in the graph of a sample run: the finding, the lead's fix and the reviewer's second look follow each other, and the Run tool window shows the finding and the report](/orchestrator-graph-review.png)

**Find in this run** searches the steps, their people and their findings. The [graph shortcuts](./shortcuts.md#orchestrator-run-graph) move through it without a mouse.

## Answering

Questions show up above the message box. Press one of the answers or write your own words. **Show** opens the step the question belongs to, where you can also ask back, or accept with a reason. **Needs you** in the title bar collects what waits in all projects.

- **The plan is ready**: look at its phases and tasks, then **Approve**, or write what should be different.
- **A sign-off**: approve the phase, or ask for changes. A rewrite is reviewed again.
- **A permission**: **Open chat** takes you to the agent's own question.

### Keep going without me

With this on, a run answers for itself: plans and sign-offs are approved, failed turns are tried again, and an agent at its limit or signed out is tried again later. What could not be proven is named at the end. Only **Pause**, **Stop now** or stopping a turn in its chat holds such a run. Turn it on or off in **⋯ > Run settings…**.

With it off, a turn that fails or is stopped pauses the run and says why. **Resume** sends that job again.

## Steering

The box under the run writes to the team. Its first menu says who reads it:

- **The lead**, who can change the plan. The message waits for the end of the step under way. **Steer now** reaches the turn that is running.
- **A worker or reviewer**, with their next task or review.
- **Entire team**, each with their next step.
- **Ask Mango**, a private question about the run. The team does not see it. It costs quota like any question to a model.

For a different outcome use **⋯ > Edit goal…**. To mark up the work itself, use **Comment** on a step or phase, or select lines in a diff or an area of a picture. Your notes wait until you send them together.

You can also open any member's chat and write in it. To put the team's chats away, press the check mark on the run's row in the sidebar.

## Pause, stop and resume

**Pause** lets the turns under way finish. **⋯ > Stop now** ends them at once. **Resume** goes on from the saved run, also after a failure or a restart.

While a run is paused you can change the models of its team, and in **⋯ > Run settings…** the permission mode, the review rounds per phase and more. Who is on the team stays as it is.

- **A review that does not come to an end**: raise the review rounds under **More options**, then **Resume**. There are at most five. After that, accept with a reason where the run allows it.
- **A task that conflicts with another**: select it and compare **Worker proposal** with **Integrated changes**. Fix the files in the project folder, then **Check saved files**, **Use these files** and **Resume**.
- **A review Codex refuses** as a cybersecurity risk: turn on **Continue after blocked reviews** under **More options**. The review is recorded as incomplete, not as passed.

## Finishing

After the last phase, the lead checks the result against the goal. This can add work, at most three phases in a run.

- **Done**: the check confirmed the goal.
- **Done with exceptions**: something was accepted or skipped. The run names it.
- **Ended, unverified**: something has no proof.
- **Goal not met**: work is missing and nobody added it. The run waits.

![A sample run that reads Goal not met with its reason, with buttons to check again or to add a phase](/orchestrator-graph-incomplete.png)

**Add a phase for it** starts a message to the lead: finish the sentence, send it and press **Resume**. If you fixed the problem yourself, **Check again** asks the lead once more. A message to a finished run can start work again.

### Results

**Results** holds the summary, pictures, checks, test runs, reports, and the changed files and commits. The menu beside the title narrows it to one phase.

Mango never runs a check itself in a run of this kind. It watches the commands the agents run, and each check says how it was proven:

- **Mango saw it pass** or **Failed**: a command an agent ran, with its exit code.
- **Passed earlier, nothing changed since**: an earlier pass on the same content.
- **Only reported by the agent**: a claim without proof. It never counts as a pass.
- **Confirmed by you**: a manual check.
- **Out of date**, **Was interrupted**, **No result recorded**: no proof.

## With GitHub

What the run was set up with stays: you cannot turn planning on GitHub on or off later.

- **Issues**: each phase has one. Edits and comments by people with write access reach the lead before the phase starts, and closing the issue skips the phase. Mango closes it when the phase is done.
- **Pull requests**: a run whose goal asked for them opens one for each phase. Mango merges them only if the goal said so.
- **CI**: if the goal asked for it, the run reads the checks of the pushed commit. **Wait for CI** in **Run settings…** says how long.
- **A failed push** never repeats the team's work. Fix the cause and press **Resume**, or turn off **Push to GitHub** in the run's settings.

## In a remote project

**Where it runs** in the settings of a paused run decides who drives it. **From this computer** works while Mango is open. **In the environment** goes on with Mango closed, needs Full auto and Node.js 20 there, and takes messages, answers, Pause and Stop from your other devices.

A run another computer drives reads **Running on another computer** and can only be looked at. When that computer has gone quiet for a while, the run shows as paused and **Resume** takes it over.

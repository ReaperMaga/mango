# Orchestrator

The Orchestrator builds something too big for one chat. You say what you want to have at the end, and an agent writes a plan of small slices. Each slice is built by one agent in its own copy of the project, tested by Mango and read by a second model. Only then does it land on your branch.

![Map of five slices with two in progress. Activity appears below and the selected slice shows two review findings on the right.](/orchestrator-run-dark.png){.dark-only}
![Map of five slices with two in progress. Activity appears below and the selected slice shows two review findings on the right.](/orchestrator-run-light.png){.light-only}

## Start a run

Open it with <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd> (<kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>O</kbd> on macOS), from the project's menu, or with **Open the Orchestrator** in the command palette. Describe the result under **What should be built?**. You can attach files and dictate. If you care how it is cut or tested, say so: "in two slices" goes before the planner's own rules.

Beside **Plan** is the model that builds. The row under the box has the rest:

- **Reviewed by …**: the second model. Mango suggests one of another agent if you have one.
- **Into …**: the branch the slices land on. The current one, or **A new branch …** that leaves yours as it is.
- **3 at once**: how many slices are in work side by side, from one to four.
- **Full auto**, **Accept edits** or **Ask first**: what agents may do without asking you. With **Ask first**, expect to be needed often.
- **…**: which model plans (**Planned by**), the project's [**Review rules …**](#review-rules), and in Full auto **Show me the plan first**. Turn that off and building starts without you.

Press **Plan**. If something is in the way, the page says what, with a button for it. A run needs a Git repository with at least one commit, no unfinished merge or rebase, Git 2.30 and Node.js 20 or newer, and the agents you chose. A project has one run at a time.

## The page of a run

You review the plan as a list. Once building starts, the **Map** shows which slices can run together and which wait for others. Read it from left to right, or from top to bottom in a narrow pane. Point to a slice to highlight its connections. To explore a large plan, drag the background, zoom in or out, or choose **Fit map**.

**Click a slice** to see its details beside the map. **Overview** shows the work, review findings, checks and dependencies. Choose a dependency to follow it back to its slice. **Files** opens the changes for a file. **Chat** shows the brief and recent replies, with links to the full conversations. Click the selected slice again to return to the whole run. In a narrow pane, use **Back to map**. If the **Run** tool window is open, it holds the details.

**Activity** shows the latest events first. Click an event to see its slice or the full log. With a slice open, click **All slices** to follow just that slice. Click **Activity** to fold the log and give the map more room.

**The box asks one question at a time.** Press a button or type your answer. If there are more, **1 of 2** stands beside the question; click it for the next one.

**What you type** goes to the builder of the slice that is open, else to the whole run. There the planner answers: it can change what has not started, add slices, and pass words on to builders. It also gets your words for a slice that is done. Some questions take your words as their answer. The empty field says which it is, such as "Say something about this slice …". Once you write, your words stay with whom they were for, even if a question comes up meanwhile. When it is not clear who gets them, the box says so.

You can write in the chat of the planner or of a builder too. The chats of reviewers and of finished slices are only to read.

The **…** menu at the top right has the rest, each entry while it applies:

- **What happened**: every step so far, the newest first.
- **The whole run**: the goal, what must be true, what the reviews found and who works on it. You can change the models and **Slices at once** there; it counts from the next turn on.
- **Show the list** keeps slices in plan order. **Show the map** brings back their connections.
- **Review rules …**, **Show the office**, **Change the plan by hand**, **Open the planner’s chat**, **Open a pull request** and **Earlier runs**, and at the end **Stop now** or **New goal**.

## The plan

![A plan that waits for a yes: five slices, each with one line on what it brings, and the question "Is this what you want?" with the button Build it](/orchestrator-plan-dark.png){.dark-only}
![A plan that waits for a yes: five slices, each with one line on what it brings, and the question "Is this what you want?" with the button Build it](/orchestrator-plan-light.png){.light-only}

The planner reads the project and changes nothing. The line under each slice says what you have from it. If the planner had to assume something, the box asks you about it first. Its own answer is marked **as planned**. Pick one or type yours. If it is another one, **Change the plan** has the planner take it in.

Then the box asks **Is this what you want?** Press **Build it**, or type what should be different, with a slice open if it is about that one. The planner changes the plan, answers you, and what is different is marked **new**.

**Change the plan by hand** in the **…** menu shows every line of the plan. Click one to edit or remove it, or add one with **+**. **Done** leads back. Read **What must be true** there with care: it decides when the run is done. Beside each point is the command that proves it, or **You look at it** for what only a person can judge. **Every slice also passes** has the project's own commands, such as its tests.

Mango tries the commands on a fresh copy. The project's own should pass. A command for something new should fail, because one that passes already proves nothing. The planner corrects what does not fit, twice at most, and the box says what still does not work. You do not have to wait for this. If the plan changes later so that new commands would run, it waits for your yes again, except in Full auto.

## While it is built

The run goes on by itself until it is done, except where [something needs you](#when-something-needs-you). A slice at work says under its title what happens to it. A builder whose tests fail gets the output and tries again. A slice lands as one commit, one slice at a time. If others landed meanwhile, Mango brings that in first and runs the commands again on exactly what will land. If the two touch the same lines, the builder brings them together, and the result is reviewed again.

**The second model reviews every change.** Only a real problem stops a slice: the reviewer has to say what goes wrong because of it, and prove it. Small ones are kept for the end. From its second look on, the reviewer is shown what changed since the last one and what was found before. The builder fixes a problem or says why it is none, and the next review decides. If you know better, open the problem and press **Not a problem**.

**Show the office** puts the planner, the builders and the reviewers at desks. Select a desk to see its slice. Use **…** to return to the map or the list.

![The Office of the same run: the planner, the builders at their slices and the reviewers, each at a desk](/orchestrator-office-dark.png){.dark-only}
![The Office of the same run: the planner, the builders at their slices and the reviewers, each at a desk](/orchestrator-office-light.png){.light-only}

You can go on working in the project. A run builds from commits, so apart from the review rules it does not see what you have not committed. It never overwrites it either: a slice that would change the same file waits for you. Commits you make on the branch are brought into the next slice that lands.

## When something needs you

The map marks the slice **Needs you** and the other slices go on. Click **1 needs you** above the map to jump to the question, even when you’re looking at a different slice. The notification includes the question too.

| What happened | The question | Buttons | What you type |
| --- | --- | --- | --- |
| Tests still fail after four tries, or a review still sees problems after three | **Keep trying?** | **Keep trying**, **Use it anyway** | tells the builder what to do differently |
| It does not fit with what was done meanwhile | **Keep trying?** | **Keep trying** | the same |
| The builder has a question | **A question for you** | **Let the agent decide** | is your answer |
| You have uncommitted changes in the same files | **Your changes are in the way** | **Show my changes**; commit them, then **Try again** | tells the builder what to do differently |
| The builder wants to test a point with another command (in Full auto a reviewer decides) | **Use another command?** | **Use it**, **Keep the old one** | the same |
| Nothing was changed for a slice | **Is it fine as it is?** | **It is fine**, **Try again** | the same |
| You stopped a slice in its chat | **Go on with it?** | **Go on** | the same |
| An agent broke off several times, or Git or the project folder is the trouble | **Try again?** | **Try again**, for a builder also **Open its chat** | goes to the builder, or to the planner if it is about no slice |
| An agent asks for permission or has a question in its chat | **An agent needs your OK** | **Open its chat**, and answer there | is no answer to it |
| An agent is signed out | **Sign in to …** | **Sign in**, then **Try now** | goes to the open slice or the whole run |
| Only you can judge a point | **Does this look right?**, after a fix **Is it right this time?** | **Looks right** | says what is wrong, and a new slice corrects it; add a picture if it helps |
| The command of a point fails on the result | **Should this be fixed?** | **Fix it**, **Leave it** | the same |
| A slice you wanted out cannot simply go | **Leave it in?**, **Take it out anyway?** or **Your changes are in the way** | **Leave it in**, and **Try again**, **Take it out anyway …** or **Show my changes** | goes to the whole run |

**Use it anyway** acts at once: the slice lands as it is, and the run keeps saying what is not proven. To give a slice up, open it and choose **Leave it out …** in its **…** menu. That deletes what is there of it, along with the slices that need it.

## At the end

When everything is built, an agent looks at the result as a whole and may add slices for what is missing. With a single slice there is no need for that. The line under the title says how many problems were fixed, **The whole run** also how many weren't real. Then the box asks, one thing at a time:

- **Does this look right?** for each point only you can judge, with the builder's pictures.
- **Fix this too?** if the reviews still see problems: small ones, and those you used anyway. **Fix it** makes one more slice of them, **Leave it** lets them be.
- **Check this in every review from now on?** if there is a suggestion for your [review rules](#review-rules).

After that it says **All done**, or **Done, but not all of it is proven**, with a link to the commits in the [Git log](./changes#git-log).

- **Something is missing**: type it, and the run goes on. If a point is not right after all, open it in **The whole run** and press **Something is wrong …**.
- **A slice was a mistake**: open it and choose **Take it out again …** in its **…** menu. A new commit takes it back, once the rest passes without it.
- **The run had its own branch**: press **Open a pull request**. If another branch is checked out, Mango asks before it switches. This needs GitHub's `gh` or GitLab's `glab`, signed in.
- **You want to start the next thing**: **New goal**. This run moves to **Earlier runs**.

## Review rules

Review rules are what every review of a run has to check in this project. They are the file `REVIEW.md` in the project folder, but you need not write it by hand: open **Review rules …** in the **…** menu of a run or of a new goal, write one rule per line and press **Save**. A change that breaks a rule does not land.

A good rule is one plain sentence about your project, easy to get wrong and possible to check in a change: "Settings saved by older versions still work", or "Every text on the screen is there in English and German". "Write clean code" helps nobody, and what your tests find needs no rule.

**Write a first version**, or **Suggest more** once there are rules, asks a model for ideas. It goes by the project's own guides, such as `AGENTS.md` and `README.md`, and by what earlier reviews found. This costs one call to the model. Nothing is saved until you press **Save**.

Agents only suggest rules and leave the file alone, unless your goal asks for a change of it. In a run of two or more slices, a look at the whole result may bring up to two suggestions. **Yes, always** adds the rule to the file. You can also type it in your own words. After a **No** it is not suggested again.

A change counts from the next review on, also in a run that is going, and without a commit. If the file is more than a list, you see it as it is: your own text stays, and **Yes, always** adds to its end. Reviews read the first 8,000 characters. For a remote project, it is the file in the environment.

## Pausing and closing Mango

**Pause** at the top lets the agents finish their turn. **Stop now** in the **…** menu ends them at once; what they wrote stays. **Go on** in the box continues from there.

Closing Mango pauses a run on this computer. If you open the project again within 12 hours, it goes on by itself. After that, press **Go on**. A run you paused or stopped yourself always waits for you. If Mango is ended by force, it ends the agents left over at its next start. With OpenCode, commands it had started may go on in OpenCode's own service.

## In a remote project

The run works in its environment and goes on with Mango closed. Any computer or phone that has the environment can follow it and answer. It always works in **Full auto**. Node.js 20 and the agents have to be installed there. A model of another provider needs **Use in remote environments** in its settings. Its chats can only be read here, so say everything on the run's page. If the environment stops answering, the run shows as paused, and **Go on** continues it.

## What it costs

Each agent uses its own account, as in a chat. A slice takes at least two turns, one to build and one to review. The plan and the look at the whole result come on top. Mango runs the commands itself, which costs no quota.

Nothing goes on without end. A plan has at most 24 slices, and a run 60 with everything added later. One slice gets at most 16 turns of its builder. A command may take 15 minutes. The look at the whole happens twice at most. When an agent reaches its limit or cannot be reached, its slices wait and go on by themselves; the box says when. **Try now** does not wait.

## From somewhere else

- **From a chat**: write `/orchestrator` and the goal. First choose **Ask** or **Automatic** in **Settings > Agents > Mango Orchestrator in chats**. **Ask** makes a draft you start yourself, **Automatic** starts planning at once, except from a chat in Plan mode or in a worktree. The chat's model builds, and the chat shows how far the run is and what it asks.
- **From an issue, a failed CI job or a plugin** such as the Planner: its text becomes the goal of a draft. If the draft has a goal already, Mango shows you both before it adds anything. Nothing starts until you press **Plan**.

## Earlier runs

**Earlier runs** lists what this project had before. It is under the box of a new goal and in the **…** menu of a run. **View** shows a run, **Restore** makes it the current one, and **Delete** removes it with its chats, after it says how many. What it built stays in Git. A run with a lead, workers and reviewers is of the earlier kind. It can still be finished: see [Runs with a team](./orchestrator-teams).

## Good to know

- The copies are Git worktrees in folders beside your project, named after it with `-mango-` in the name. Mango removes each once its slice is done or left out.
- Files Git ignores are not in the copies. Environment files such as `.env` are copied in and never committed. Dependencies are installed by the command that gets a copy ready.
- Git hooks and commit signing are off for the commits of a run.
- Unity Version Control, Lore and folders without Git are not possible, because there is no way to make the copies.

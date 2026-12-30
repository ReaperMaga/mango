# Orchestrator

The Orchestrator builds something too big for one chat. You say what you want to have at the end, and an agent writes a plan of small slices. Each slice is built by one agent in its own copy of the project, tested by Mango, read by a second model, and only then lands on your branch.

![A run being built: one slice has landed, two are in work and two wait. The Run tool window shows what the review found in one of them](/orchestrator-run-dark.png){.dark-only}
![A run being built: one slice has landed, two are in work and two wait. The Run tool window shows what the review found in one of them](/orchestrator-run-light.png){.light-only}

## Start a run

Open it with <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd> (<kbd>⌘</kbd> <kbd>⌥</kbd> <kbd>O</kbd> on macOS), from the project's menu, or with **Open the Orchestrator** in the command palette. Describe the result under **What should be built?**. You can attach files and dictate. If you care how it is cut or tested, say so: "in two slices" or "I look at the design myself" goes before the planner's own rules.

Beside **Plan** is the model that builds. The row under the box has the rest:

- **Reviewed by …**: the second model. Mango suggests one of another agent if you have one.
- **Into …**: the branch the slices land on. The current one, or **A new branch …** that leaves yours as it is.
- **3 at once**: how many slices are in work side by side, from one to four.
- **Full auto**, **Accept edits** or **Ask first**: what agents may do without asking you. With **Ask first**, several builders ask for permission in their chats, so expect to be needed often.
- **…**: which model plans (**Planned by**; **As the builder** until you choose another), and in Full auto **Show me the plan first**. Turn that off and building starts without you.

Press **Plan**. If something is in the way, the page says what, with a button for it:

- The project is not a Git repository: **Make it one**.
- It has no commit yet: **Commit the files** opens Changes. The first commit is yours to make, because it decides what belongs to the project.
- A merge or rebase is not finished: **Show the changes**.
- No branch is checked out: **Use a new branch**.
- Git is missing or older than 2.30, or an agent is not installed.

Runs also need Node.js 20 or newer on the computer they work on. A project has one run at a time.

## The plan

![The plan of a run: what must be true with the command that proves each point, the commands every slice passes, and the slices](/orchestrator-plan-dark.png){.dark-only}
![The plan of a run: what must be true with the command that proves each point, the commands every slice passes, and the slices](/orchestrator-plan-light.png){.light-only}

The planner reads the project and changes nothing. The line under the title says where the run lands, who reviews and how many slices are in work at once. Select it to change the models. The plan has up to five parts:

- **What the plan assumes**: questions it had to answer for you. Pick another answer and press **Update the plan**.
- **What must be true** at the end. Beside each point is the command that proves it, or **You look at it** for what only a person can judge.
- **Every slice also passes**: the project's own commands, such as its tests and its type check, and what gets a fresh copy ready.
- **Slices**: what is built, and what has to land before it.
- **What you decided**: your answers to questions of an earlier version of the plan.

Mango then tries the commands on a fresh copy. The project's own should pass. A command for something new should fail, because one that passes already proves nothing. The planner corrects what does not fit, twice at most. You do not have to wait for this.

Read **What must be true** with care: it decides when the run is done. To change the plan, click a line to edit or remove it, add one with **+**, or write what should be different in **Say what to change …**. The planner changes the plan and answers you. Lines it added or changed are marked **new**. Then press **Start building**.

If the plan changes later so that new commands would run, it waits for your yes again, except in Full auto.

## While it is built

From here on the run goes on by itself until it is done. It waits for you only where [something needs you](#when-something-needs-you), and with **Ask first** or **Accept edits** also where an agent asks for permission.

Each slice is one line, in the order of the plan, that says what happens to it now. What needs you stands above the list.

A builder that fails a check gets the output and tries again. The same goes for serious findings of the reviewer. A slice lands as one commit, one slice at a time. If others landed meanwhile, Mango brings that in first and runs the commands again on exactly what will land. If the two touch the same lines, the builder brings them together, and the result is reviewed again.

Select a slice to see it in the **Run** tool window: what was done, pictures, each command with its output, the findings, the changed files and its chats. **Not a problem** on a finding settles it. With nothing selected, the window shows the goal, what was said and who works on it. You can change the models and **Slices at once** there; it counts from the next turn on.

The icons at the top right switch between the list and the **Office**, where the planner, the builders and the reviewers sit at desks. Select a desk to see its slice.

![The Office of the same run: the planner, the builders at their slices and the reviewers, each at a desk](/orchestrator-office-dark.png){.dark-only}
![The Office of the same run: the planner, the builders at their slices and the reviewers, each at a desk](/orchestrator-office-light.png){.light-only}

You can go on working in the project. A run builds from commits, so it does not see what you have not committed. It never overwrites it either: a slice that would change the same file waits for you. Commits you make on the branch are brought into the next slice that lands.

## When something needs you

The other slices go on. Mango sends a notification when a slice starts to wait for you, and when nothing is left to do without you. The line says what is wrong and has the buttons for it:

| What happened | What you can do |
| --- | --- |
| A check still fails after four tries, or the reviewer still sees serious problems after three reviews | **Try again**, or **Land it anyway …**. Then it lands as it is, and the run keeps saying that this is not proven. |
| It does not fit together with what landed meanwhile | **Try again**, or **Tell its builder …** what should win. |
| Its builder has a question | **Answer**. |
| Its builder wants to prove a point with another command | **Use it** or **Keep the old one**. In Full auto a reviewer decides this. |
| Your own uncommitted changes are in its way | **Show my changes**, commit them or put them aside, then **Try again**. |
| Nothing was changed for it | Read what its builder says. **It is fine** or **Try again**. |
| The agent broke off several times, or Git could not do its part | **Try again**. **Open its chat** in the menu shows what happened. |
| You stopped it in its chat | **Go on**, or **Tell its builder …** what to do differently. |
| An agent asks for permission or has a question of its own | **Open its chat** and answer there. |
| An agent is signed out | **Sign in**. |
| This one is for you to look at | **It is right**, or **Something is wrong …**. Say what, attach a picture if it helps, and a new slice corrects it. |

The menu on every line also has **Tell its builder …**, **Open its chat** and **Leave it out …**. Leaving a slice out deletes what is there of it, along with the slices that need it.

## Saying something

The box at the bottom is open the whole time. The menu in it says who gets your words:

- **To the whole run**: the planner answers. It can change what has not started, add slices, and pass words on to builders.
- **To: …** one slice: its builder reads it, during its turn if the agent can do that, otherwise with the next one.

You can also write in the chat of the planner or of a builder, with the same effect. The chats of reviewers and of finished slices are there to read.

## At the end

When everything has landed, an agent looks at the result as a whole and may add slices for what is missing. With a single slice there is no need for that. Then the run says **Done**, or **Done, not all of it proven**.

The page starts with the commits the run made, which open in the [Git log](./changes#git-log), and what the agent says about the result. **Still open** lists what a reviewer still sees in what has landed: findings you let pass, and small ones nobody fixed. **Have them fixed** beside it makes one more slice of them, which is built, checked and reviewed like the others. **What must be true** follows, each point with its command and when it passed. **You looked at it** and **Not proven, you let it land** mean what they say.

- **Something is missing**: write it in the box. The run goes on from there.
- **A slice was a mistake**: **Take it out again …** in its menu makes a new commit that takes it back, once the rest passes without it. If the rest needs it, the run says so and asks.
- **The run had its own branch**: press **Open a pull request**. If another branch is checked out, Mango asks before it switches. This needs GitHub's `gh` or GitLab's `glab`, signed in.
- **You want to start the next thing**: **New goal**. This run moves to **Earlier runs**.

## Pausing and closing Mango

**Pause** lets the agents finish their turn. **Stop now** in the **…** menu beside it ends them at once; what they wrote stays. **Resume** goes on from there.

Closing Mango pauses a run on this computer. If you open the project again within 12 hours, it goes on by itself. After that, press **Resume**. A run you paused or stopped yourself always waits for you.

If Mango is ended by force, it ends the agents left over at its next start. With OpenCode, commands it had started may go on in OpenCode's own service.

## In a remote project

The run works in its environment and goes on with Mango closed. Any computer or phone that has the environment can follow it and answer. It always works in **Full auto**. Node.js 20 and the agents have to be installed there. A model of another provider needs **Use in remote environments** in its settings.

Its chats can only be read here, so say everything on the run's page. If the environment stops answering, the run shows as paused and **Resume** goes on.

## What it costs

Each agent uses its own account, as in a chat. A slice takes at least two turns, one to build and one to review. The plan and the look at the whole result come on top. Mango runs the commands itself, which costs no quota.

Nothing goes on without end. A plan has at most 24 slices, and a run 60 with everything added later. One slice gets at most 16 turns of its builder. A command may take 15 minutes. The look at the whole happens twice at most.

When an agent reaches its limit or cannot be reached, its slices wait and go on by themselves; the line says when. **Try now** does not wait.

## From somewhere else

- **From a chat**: write `/orchestrator` and the goal. First choose **Ask** or **Automatic** in **Settings > Agents > Mango Orchestrator in chats**. **Ask** makes a draft you start yourself, **Automatic** starts planning at once, except from a chat in Plan mode or in a worktree. The chat's model builds, and the chat shows how far the run is.
- **From an issue, a failed CI job or a plugin** such as the Planner: its text becomes the goal of a draft. If the draft has a goal already, Mango shows you both before it adds anything. Nothing starts until you press **Plan**.

## Earlier runs

**Earlier runs** lists what this project had before. It is under the box of a new goal and in the **…** menu of a run. **View** shows a run, **Restore** makes it the current one, and **Delete** removes it with its chats, after it says how many. What landed stays in Git.

A run with a lead, workers and reviewers is of the earlier kind. It can still be finished: see [Runs with a team](./orchestrator-teams).

## Good to know

- The copies are Git worktrees in folders beside your project, named after it with `-mango-` in the name. Mango removes each once its slice has landed or is left out.
- Files Git ignores are not in the copies. Environment files such as `.env` are copied in and never committed. Dependencies are installed by the command that gets a copy ready.
- Git hooks and commit signing are off for the commits of a run.
- Unity Version Control, Lore and folders without Git are not possible, because there is no way to make the copies.

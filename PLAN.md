# Orchestrator: small slices, each proven before it lands

This replaces the plan of the lead, worker and reviewer team (#219), which git keeps. The first half says what changes for
you. The second half is the build plan for the agents.

## Why

Your last runs showed where the team design loses:

| What happened | How often |
| --- | --- |
| Runs ended "complete" with acceptance criteria nobody had proven | 44 of 44, in two projects |
| Fix rounds done by the lead alone | 15 of 26 |
| Fixes that held at the next review | workers 84 of 90, lead 47 of 58 |
| Major or worse problems the reviewers found after the lead had called the work built | 181 in four runs |
| The same kind of bug (double or lost payments) found again in later phases | 13 major ones across 4 phases |
| What one run handed over at the end | 512 files, merged with no review |

So the reviews are worth keeping. The lead, the phases and the one big hand-over are not.

## How a run goes

1. **You say what should be built.** An agent reads the project and writes a plan: five to ten things that must be true,
   each with a command that proves it, and the slices that get there.
2. **Mango tries the commands on a fresh copy of the project.** The project's own checks have to pass there. A check for
   something new has to fail there, because one that already passes proves nothing. The planner corrects what is wrong.
3. **You approve the plan**, change it by hand, or say what to change.
4. **Each slice gets one builder in its own copy** (a git worktree). Slices that do not need each other run side by side.
5. **Mango runs the checks.** Failures go straight back to the builder with the output.
6. **A fresh reviewer on another model reads the change**, never the builder's chat. A serious finding needs a failing test
   or exact steps. The fix comes with a test, so the bug cannot return unnoticed.
7. **Slices land one at a time.** Mango brings in what landed meanwhile, runs every check that should be true by now, and
   only then puts one commit on your branch.
8. **At the end one agent looks at the whole result** against your goal, and may add a few slices for what is missing.

A slice that does not get there is **set aside** and waits for you while the others go on. Nothing unproven lands unless you
say so, and then the run keeps saying it is not proven. Any slice can be taken out again.

## What you see

One page, one column, one box to write in. Details open in the tool window at the right.

**Setting it up**

```
What should be built?
┌──────────────────────────────────────────────────────────────┐
│ Let customers pay with a saved card …                        │
│                                                              │
│ ✳ Opus 5.6 · High                              📎  🎤  Plan  │
└──────────────────────────────────────────────────────────────┘
  Reviewed by GPT-5.5 ⌄    Into main ⌄    3 at once ⌄    ···
```

**The plan**

```
Card payments
Into main · Reviewed by GPT-5.5 · 3 at once · Full auto
Customers save a card and pay with it. Receipts show the VAT.

What must be true                                             +
  A customer pays with a saved card         pnpm test tests/pay.test.ts
  A double tap on Pay charges once          pnpm test tests/double.test.ts
  The receipt shows VAT per line            You look at it
Every slice also passes  pnpm typecheck · pnpm test

Slices                                                        +
  Save a card
  Charge a saved card                       after Save a card
  VAT on receipts
┌──────────────────────────────────────────────────────────────┐
│ ● Plan ready                                 Start building  │
│ Say what to change …                                         │
└──────────────────────────────────────────────────────────────┘
```

**Building**

```
Card payments
1 of 5 slices landed · 3 of 8 proven · 1h 12m

  ● Refunds                                    Try again   Land it anyway …
    The reviewer still sees 1 serious problem.

Slices
  ✓ Save a card            Landed 20m ago · 6 files
  ◐ Charge a saved card    Fixing 2 findings · 12m
  ◐ VAT on receipts        Running pnpm test · 40s
  ● Refunds                Its reviewer still sees problems
  ○ Payment history        After Charge a saved card
```

- Every slice has one line that says in words what happens to it now. Only the dot has a colour.
- A click on a slice shows its checks with their output, the findings with their proof, the change, pictures and its chats.
- What needs you stands above the list, with its next step as a button. The slices keep the order of the plan.
- The **Office** stays as a second view of the run.

**Done** turns the same page around: the commits, what the agent says about the result and what is still open come first,
then what must be true, each with its proof, then the slices. **Have them fixed** beside what is still open makes one more
slice of it.

## What stays and what goes

| Stays | Goes, for new runs |
| --- | --- |
| Worktrees, reviewers, running in an environment with Mango closed | The lead, phases, worker groups |
| Your messages to the run, attachments, dictation | Personas with focus and strictness |
| Starting from a chat, an issue, a CI failure or a plugin | Workflow templates, shared and hybrid folders |
| The Office, earlier runs, notifications | The graph, the timeline, Ask Mango as a second box |
| Every run you already have | Planning on GitHub issues, one pull request per phase |

- **Runs you already have** open, resume and finish exactly as today, in their own view.
- **Git is required.** Slices are worktrees, so projects on Unity Version Control or Lore, or without version control, cannot
  start a new run. Mango says so and offers to make a plain folder a Git repository.
- **Node 20 is required** on the computer that drives the run, as for worktrees today.
- **A remote project's run always works in its environment**, so it goes on with Mango closed. Your computer drives local
  projects only.
- **Pull requests**: a run that goes into its own branch ends with a button to open one.

## Later

- The same checks in ordinary chats, per project. The run already stores them. One in four of your chat turns that edited
  files ended with nothing run after the last edit.
- Removing the old engine and its view, once no run needs them.
- A measured comparison of one goal built three ways. It costs quota, so it is yours to ask for.

---

# Build plan

## The parts

```
app/types/slices.ts            the record and the person's actions            the contract
app/slices/contract.ts         steps, turns, disk operations, engine deps     the contract
app/slices/record.ts           new, restore, edit, limits
app/slices/next.ts             what can happen now, from the record alone
app/slices/apply.ts            what a result or a person's action changes
app/slices/prompts.ts          standing instructions and each job's prompt
app/slices/replies.ts          reading the agents' replies, with reasons when they do not fit
app/slices/failures.ts         limit, sign-in, network or something else
app/slices/engine.ts           drives a run
app/slices/simulated.ts        simulated agents and disk for the preview and tests
app/slices/view.ts, words.ts   what a run shows and says (desktop and phone)
app/coordinator/sliceDisk.ts   worktrees, commits, landing, pictures (Node)
app/coordinator/commands.ts    running a command: time limit, output, whole process tree (Node)
app/coordinator/sliceCoordinator.ts   the driver inside an environment
app/stores/slices.ts           the desktop's runs: saving, mirroring, driving local ones
app/components/slices/         the interface
```

The core has no Vue, no Pinia, no Tauri and no `node:` imports, so the desktop, the coordinator, the phone, the preview and
the tests run the same code.

## Rules that hold everywhere

1. **What happens next comes from the record alone.** A pause, a crash or another computer resumes by asking `nextSteps` again.
2. **Mango's word, not the agent's.** Only an exit code Mango saw makes a check true. A builder's reply changes nothing but
   its own text, pictures, commit message and proposals.
3. **Everything is bounded, and the bounds are in the prompts.** One set of constants (`LIMITS`), used by the readers and
   printed for the agents. A reply that does not fit is sent back once with the reason.
4. **Only landing cannot be undone by asking again**, so the record is saved for real before it (`landing`), and `land` is
   safe to repeat.
5. **A stale result changes nothing.** Every step carries the slice's `turn`; whatever the person did meanwhile raises it.
6. **A failed save is only a failed save.** It is tried again until it works, and the person is told. It never fails a turn.
7. **Copies are short-lived.** A slice gets its folder when it starts and loses it when it has landed or was dropped.
8. **Replies, commands, paths and outputs are untrusted.** Readers never throw, outputs are cut and lose their secrets
   before they are stored, and paths never come from a reply unchecked.
9. **A review counts for one change only**: the same content on the same commit of the branch. The same content on a later
   commit takes away what landed in between, so it is reviewed again.
10. **What the person says goes before every rule Mango gives an agent**, and the planner answers it in its own words.

## A slice's way

| State | What the driver does | What comes of it |
| --- | --- | --- |
| `waiting` | Opens its folder once everything in `after` has landed and there is room (`atOnce`), then runs the setup command | `building` |
| `building` | One turn of the builder. `why` says what for: `build`, `checks`, `findings`, `conflict`, `words` | `checking`, or `aside` with a question |
| `checking` | Commits what is there, brings in what landed meanwhile, runs every command that should be true by now | passed: `reviewing`. Failed: `building`, at most `checkTries` times, then `aside` |
| `reviewing` | A new conversation of the reviewer on the committed change, then puts the folder back as it was | no serious finding: `merging`. Else `building`, at most `reviewRounds` rounds, then `aside` |
| `merging` | Brings in the target again and runs what is not proven on exactly that content. Seals one commit, saves, lands it | `merged`. Conflict or failed check: `building`. The person's own files in the way: `aside` |
| `merged`, `dropped` | Removes its folder and branch | |
| `aside` | Nothing. The person tries again, lets it land as it is, drops it, or answers | |

A builder that changes nothing is asked once more. After that the slice waits for the person, with its builder's own words.
After a conflict its reviewer is told which files were put together and looks there first.

A failed command is run once more before it counts, when it took less than five minutes. One that passes then is kept as
"passed on the second try".

No agent works in the project folder. The planner and the last look have a copy of their own too.

The run itself: `draft` → `running` (plan, try the commands, at most two corrections by the planner) → `waiting` (the plan) →
`running` → the last look, at most twice → `done`. It is `waiting` whenever nothing goes on without the person, and `paused`
after Pause, Stop or a restart. `done` is only said when everything that must be true is proven, seen by the person, accepted by
them, or left out by them.

## Who builds what

Every agent changes only its own files, runs its own tests, commits nothing and leaves `mockups/` and `.impeccable/surfaces/`
alone. Shared files have one owner.

A, B, C and F start from the contracts, D and E once the engine and the disk stand, then the rest.

**The run**

| | Part | Files |
| --- | --- | --- |
| A | The core | `app/slices/{record,next,apply,prompts,replies,failures}.ts`, `tests/slices{Record,Next,Apply,Prompts,Replies}.test.ts` |
| B | Disk and commands | `app/coordinator/{sliceDisk,commands}.ts`, `src-tauri/src/slices.rs` (+ `lib.rs`), `app/types/ipc.ts`, `tests/slicesDisk.test.ts`, `tests/slicesCommands.test.ts` |
| C | The engine | `app/slices/{engine,simulated}.ts`, `tests/slicesEngine.test.ts` |
| D | The desktop's store | `app/stores/slices.ts`, `app/utils/{sharedRuns,remoteRuns}.ts`, the hooks in `threads.ts`, `agents/index.ts`, `agentCalls.ts`, `app.vue`, `useBackend.ts`, `tests/slicesStore*.test.ts`, `tests/sharedRuns.test.ts` |
| E | The coordinator | `app/coordinator/{sliceCoordinator,main,preview}.ts`, `tests/slicesCoordinator.test.ts` |
| F | The run's page | `app/slices/{view,words}.ts`, `app/components/slices/` (setup, plan, run, dock), `app/i18n/messages/slices.ts`, `tests/slicesView.test.ts` |

**Around it**

| | Part | Files |
| --- | --- | --- |
| G | Around the page | the slice's details in the tool window, earlier runs, the Office for slices, sidebar, tab, palette, needs-you, the card in a chat |
| H | The phone | `mobile/src/slices/`, reading and steering new runs, starting one |
| I | Clearing out | the old setup, which nothing opens any more, with its words and tests |
| J | The guide | `docs/guide/orchestrator.md`, `features.md`, `AGENTS.md`, pictures |

I write the contracts first, put the parts together, and have the result reviewed by agents that did not build it.

## How it is proven

- **Logic:** plain Node tests per part, and long random runs of the engine that check the rules above after every step.
- **Git:** real repositories in a temporary folder: conflicts, a target that moves, the person's uncommitted files, a killed
  process at every point of landing.
- **The coordinator:** the built script as a plain process with a scratch home, also with a full log and a full disk.
- **For real:** small goals in a scratch repository with small models, on this computer and through the coordinator. They found
  what no test had: a planner that put its own rules before the person's words, a builder that judged by itself that nothing was
  to do, and one that settled a conflict by throwing away what had landed.
- **The interface:** `pnpm dev` in both themes at 1440x900 and 960x600, the design tests and the finish review.
- **Everything else:** typecheck, `pnpm test`, `cargo test`, `cargo build`, the Windows check, and the phone's own checks.

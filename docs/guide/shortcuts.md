# Keyboard shortcuts

Mango is built to be driven from the keyboard. On macOS, <kbd>⌘</kbd> replaces <kbd>Ctrl</kbd> in every shortcut below. The keys under **Global** are the defaults: change any of them in [Settings > Shortcuts](./settings#shortcuts).

## Global

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>K</kbd> | Command palette |
| <kbd>Ctrl</kbd> <kbd>N</kbd> | New chat (with no project open: New project) |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>N</kbd> | New chat in its own git worktree (Unity VCS: its own workspace) |
| <kbd>Ctrl</kbd> <kbd>O</kbd> | Open folder |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>N</kbd> | New window |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>F10</kbd> | Run the configuration chosen in the title bar (again, when it runs already) |
| <kbd>Ctrl</kbd> <kbd>F2</kbd> | Stop the run in view (or the chosen configuration's); a second press ends it at once |
| <kbd>Ctrl</kbd> <kbd>J</kbd> or <kbd>Ctrl</kbd> <kbd>`</kbd> | Show or hide the terminal |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>T</kbd> | New terminal |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>B</kbd> | New browser tab |
| <kbd>Ctrl</kbd> <kbd>F</kbd> | Find in the chat |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>M</kbd> | Choose the chat's agent and model |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>J</kbd> | Choose its [effort](./chats#effort) |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>K</kbd> | Choose its [permission mode](./chats#permission-modes) |
| <kbd>Ctrl</kbd> <kbd>S</kbd> | Save the file in the active tab |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>V</kbd> | Show or hide the Markdown preview beside the editor (in a Markdown file; elsewhere it pastes as usual) |
| <kbd>Ctrl</kbd> <kbd>B</kbd> | Show or hide the sidebar |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>B</kbd> | Show or hide the tool window |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>E</kbd> | Show or hide the Files tool window |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>G</kbd> | Show or hide the Changes tool window |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>W</kbd> | Open or close the Worktrees popup in the title bar (Workspaces for Unity VCS) |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>P</kbd> | Show the GitHub (GitLab) window at its Pull requests tab, or hide it |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>R</kbd> | Show the GitHub (GitLab) window at its Releases tab, or hide it |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>A</kbd> | Show the GitHub (GitLab) window at its Actions tab, or hide it |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>H</kbd> | Show or hide the Environment tool window: where the project runs |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>9</kbd> | Show the Git log |
| <kbd>Ctrl</kbd> <kbd>Alt</kbd> <kbd>O</kbd> | Open the project's [Orchestrator](./orchestrator) |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>F12</kbd> | Focus mode: the chat alone, with a rail of the chats in play (again, or <kbd>Ctrl</kbd> <kbd>B</kbd>, to leave) |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>U</kbd> | Usage limits |
| <kbd>Ctrl</kbd> <kbd>,</kbd> | Open or close Settings |
| <kbd>Ctrl</kbd> <kbd>\\</kbd> | Split the chat area, or close the split |
| <kbd>Ctrl</kbd> <kbd>W</kbd> | Close the current tab |
| <kbd>Ctrl</kbd> <kbd>1</kbd> … <kbd>9</kbd> | Switch to tab 1 to 9 |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd> | Dictate in the message box (again to transcribe, <kbd>Esc</kbd> to discard) |

The keys for the model, the effort and the permission mode act while a chat is in front. In front of a file the editor keeps them.

While the terminal has focus, only <kbd>Ctrl</kbd> <kbd>K</kbd> and the terminal toggle reach Mango; every other key goes to the shell. While Settings is open, only <kbd>Ctrl</kbd> <kbd>K</kbd>, <kbd>Ctrl</kbd> <kbd>,</kbd> and <kbd>Esc</kbd> act.

## Command palette

The palette (<kbd>Ctrl</kbd> <kbd>K</kbd>, or **Search** in the sidebar) searches chats, projects and actions: new chat, open folder, new project, clone repository, get started (install and sign in to agents), show or hide the terminal, sidebar and changes, split, settings, theme.

| Keys | Action |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move the selection (on macOS also <kbd>Ctrl</kbd> <kbd>P</kbd> / <kbd>Ctrl</kbd> <kbd>N</kbd>) |
| <kbd>Page Up</kbd> <kbd>Page Down</kbd> | Move the selection by a page |
| <kbd>Enter</kbd> | Run the selected item |
| <kbd>Esc</kbd> | Close |

## Chat

| Keys | Action |
| --- | --- |
| <kbd>Enter</kbd> | While the agent works, [queue a message](./chats#queueing-messages) or [send a quoted reply](./chats#reply-to-a-message) directly when supported. Otherwise, send the message. |
| <kbd>Shift</kbd> <kbd>Enter</kbd> | New line |
| <kbd>Esc</kbd> | Cancel a reply and keep the draft. Otherwise, stop the running turn. |
| Middle click on a tab | Close the tab |

In the menu of agents and models (the first button under the message box, and wherever a model is chosen):

| Keys | Action |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move |
| <kbd>Page Up</kbd> <kbd>Page Down</kbd>, <kbd>Home</kbd> <kbd>End</kbd> | Move by a page, or to the first or last |
| <kbd>→</kbd> / <kbd>←</kbd> | To the agent's models / back to the agents |
| <kbd>Enter</kbd> | Pick the model |
| Typing | Search a long list, or jump to a name in a short one |
| <kbd>Esc</kbd> | Clear the search, then close |

## Orchestrator

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Space</kbd> in the box | Start or stop dictation |
| <kbd>Esc</kbd> during recording or transcription | Discard the pending transcript and keep existing text and files |
| <kbd>Enter</kbd> in the box | Plan the goal or send your words. <kbd>Shift</kbd> <kbd>Enter</kbd> starts a new line. **Send with** in Settings swaps the two |
| <kbd>Esc</kbd> on the page (with nothing typed in the box) or in the **Run** tool window | Close the open slice |
| <kbd>Esc</kbd> in the details of a check | Back to its slice or to the whole run |
| Arrow keys / <kbd>Home</kbd> / <kbd>End</kbd> on the map | Move focus between slices or to the first or last one. <kbd>Enter</kbd> opens the focused slice |
| <kbd>+</kbd> / <kbd>−</kbd> on the map | Zoom in or out. You can also hold <kbd>Ctrl</kbd> (⌘ on Mac) while scrolling |
| <kbd>0</kbd> / <kbd>1</kbd> on the map | Fit the whole map / reset to 100% |
| <kbd>Enter</kbd> / <kbd>Esc</kbd> while changing a line of the plan | Keep / discard the change |
| <kbd>Ctrl</kbd> <kbd>Enter</kbd> in the [review rules](./orchestrator.md#review-rules) | Save them |
| <kbd>Ctrl</kbd> <kbd>Enter</kbd> in the box of a [run with a team](./orchestrator-teams) | Send to the selected recipient. <kbd>Enter</kbd> starts a new line there |

## Sidebar

| Keys | Action |
| --- | --- |
| <kbd>Enter</kbd> | Open the focused chat |
| <kbd>Alt</kbd> <kbd>↑</kbd> / <kbd>Alt</kbd> <kbd>↓</kbd> | Move the focused chat up or down |
| <kbd>Enter</kbd> / <kbd>Esc</kbd> while renaming | Save / cancel the new title |

## Changes and branches

| Keys | Action |
| --- | --- |
| <kbd>Ctrl</kbd> <kbd>Enter</kbd> in the message box | Commit (or check in) |
| <kbd>↑</kbd> <kbd>↓</kbd> | Move between file rows |
| <kbd>Ctrl</kbd>-click / <kbd>Shift</kbd>-click a file | Pick several files, or take a run of rows, for one action |
| <kbd>Shift</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | Extend the pick a row at a time |
| <kbd>Ctrl</kbd> <kbd>A</kbd> | Pick every file row in view |
| <kbd>Shift</kbd> <kbd>F10</kbd> on a file | Its menu |
| <kbd>↑</kbd> <kbd>↓</kbd> <kbd>Enter</kbd> in the branch popup | Pick a branch or action |
| <kbd>→</kbd> / <kbd>←</kbd> in the branch popup | Open / close a branch's actions, or a folder of branches |
| <kbd>Esc</kbd> | Let the pick go; close the branch popup |

## Git log

| Keys | Action |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd>, <kbd>Page Up</kbd> <kbd>Page Down</kbd>, <kbd>Home</kbd> <kbd>End</kbd> | Move between commits |
| <kbd>Enter</kbd> | Move to the commit's files; on a file, open its diff |
| <kbd>Ctrl</kbd> <kbd>F</kbd> | Search |
| <kbd>Ctrl</kbd> <kbd>C</kbd> on a commit | Copy its hash |
| <kbd>Shift</kbd> <kbd>F10</kbd> on a commit | Its menu |
| <kbd>Esc</kbd> | Clear the search |

## Orchestrator run graph

These are for a [run with a team](./orchestrator-teams.md#run-graph). With a step of its graph focused, use these keys. <kbd>Tab</kbd> reaches one step, the selected or running one.

| Keys | Action |
| --- | --- |
| <kbd>↑</kbd> <kbd>↓</kbd> | Previous / next step |
| <kbd>←</kbd> <kbd>→</kbd> | Step beside this one. On a phase: fold / unfold it |
| <kbd>Home</kbd> / <kbd>End</kbd> | First / last visible step |
| <kbd>Enter</kbd> or <kbd>Space</kbd> | Show the step in the Run tool window, or fold and unfold a phase |
| <kbd>Esc</kbd> | Clear the selection |
| <kbd>Ctrl</kbd> <kbd>F</kbd> | Find in this run |
| <kbd>Enter</kbd> / <kbd>Shift</kbd> <kbd>Enter</kbd> in the search | Next / previous match |
| <kbd>Esc</kbd> in the search | Close it |

## Orchestrator Office

With the [Office](./orchestrator.md#while-it-is-built) or one of its controls focused, you can move around the room from the keyboard.

| Keys | Action |
| --- | --- |
| <kbd>←</kbd> / <kbd>→</kbd> | Rotate left or right |
| <kbd>+</kbd> / <kbd>−</kbd> | Zoom in or out |
| <kbd>0</kbd> / <kbd>Esc</kbd> | Return to all desks and reset the camera |
| <kbd>Enter</kbd> / <kbd>Space</kbd> on a name tag | Focus the desk and open its details |

## Terminal panel

| Keys | Action |
| --- | --- |
| <kbd>←</kbd> <kbd>→</kbd> on a terminal tab | Previous / next terminal |
| <kbd>Home</kbd> / <kbd>End</kbd> on a terminal tab | First / last terminal |
| <kbd>Enter</kbd> in an exited terminal | Start the shell again |

## Start screen

| Keys | Action |
| --- | --- |
| <kbd>Delete</kbd> on a recent project | Remove it from Recent |

## Planner

With the Planner plugin enabled, <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>D</kbd> opens or closes its tab.

| Keys | Action in Planner |
| --- | --- |
| <kbd>/</kbd> | Open the block menu in a paragraph |
| <kbd>@</kbd> | Look up a page, person or record |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>F</kbd> | Search Planner |
| <kbd>Ctrl</kbd> <kbd>F</kbd> | Search the current database, or search Planner from a page |
| <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Enter</kbd> | Add a database record |
| <kbd>Ctrl</kbd> <kbd>Enter</kbd> | Check a to-do, or preview a request from the Ask AI prompt |
| <kbd>Ctrl</kbd> <kbd>Z</kbd> / <kbd>Ctrl</kbd> <kbd>Shift</kbd> <kbd>Z</kbd> | Undo / redo in the editor or workspace |

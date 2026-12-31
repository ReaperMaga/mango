# AGENTS.md

Guidance for coding agents (and people) working on Mango. Read this before changing anything.
`README.md` is the short front page for users, `docs/` the user guide (every feature in detail in `docs/guide/features.md`), `PRODUCT.md` holds product context, `DESIGN.md` is the design system.

## What Mango is

A desktop workbench for coding agents: pick a project, run several Claude Code and Codex chats side by side,
review and commit changes, and keep a real terminal docked at the bottom. The feel to hold is JetBrains Air:
calm, dense, keyboard-first.

- **Shell / backend:** Rust + Tauri 2 (`src-tauri/`)
- **Frontend:** Nuxt 4 as an SPA (`ssr: false`), Vue 3 `<script setup lang="ts">`, Pinia (`app/`)
- **Styling:** plain CSS with design tokens. No utility framework.
- **Package manager:** pnpm. Node 24, Rust stable.

## Commands

```bash
pnpm install
pnpm dev            # UI only at http://localhost:1420, with an in-memory mock backend
pnpm app            # the desktop app (tauri dev), as dev.mango.app.dev: beside an installed Mango, its own app data
pnpm app:build      # release build + installers

pnpm bump patch|minor|major|1.2.3   # set the version everywhere (prints the commit + tag commands)
pnpm version:check                  # every copy of the version agrees (exit 1 if not)

pnpm nuxt prepare && pnpm vue-tsc --noEmit -p .nuxt/tsconfig.app.json   # typecheck (must be clean)
pnpm test                                                               # plain Node unit tests in tests/ (must pass)
pnpm plugins:check && pnpm plugins:build                                # plugins built from src/ (planner, asset-browser): typecheck, then main.js, styles.css and the files beside them
pnpm coordinator:check && pnpm coordinator:build                        # the Orchestrator's coordinator for environments: typecheck, then src-tauri/resources/coordinator.mjs
pnpm runner:check && pnpm runner:build                                  # the program that runs remote projects' chats: typecheck, then src-tauri/resources/chat-runner.mjs
pnpm --dir server/dashboard typecheck && pnpm --dir server/dashboard build   # Mango Cloud's dashboard, made of app/'s own components: a desktop store that one of them newly imports needs a stand-in in its shims/
cd src-tauri && cargo test && cargo build                               # backend tests, no new warnings
cd src-tauri && cargo check --target x86_64-pc-windows-msvc             # Windows must keep compiling
# macOS: CI runs `cargo check` on a Mac runner. From Linux, stub the C compiler (no Apple SDK here):
#   CC_aarch64_apple_darwin=<stub> AR_aarch64_apple_darwin=llvm-ar cargo check --target aarch64-apple-darwin --all-targets

# Windows installer from Linux (needs nsis, lld, llvm, clang, the msvc rust target, cargo-xwin)
pnpm tauri build --runner cargo-xwin --target x86_64-pc-windows-msvc

# Drive an agent adapter against the real CLI, outside the app
node scripts/try-agent.ts claude /path/to/scratch-project "say hi" --mode ask --raw

# The phone app, iOS and Android (its own package; see mobile/AGENTS.md)
cd mobile && pnpm install && pnpm typecheck && pnpm test && pnpm schemes:check   # must be clean
cd mobile && pnpm web                                      # UI in a browser, simulated environment
cd mobile && pnpm ios                                      # development build (needs Xcode 16.3+)
```

**Versioning:** semver, with `package.json` as the single source. `tauri.conf.json` reads it (`"version":
"../package.json"`), the frontend bakes it in with the git commit (`nuxt.config.ts`, read via `useBuildInfo()`,
shown in Settings > General), and `pnpm bump` keeps `Cargo.toml` and `Cargo.lock` in step. Never edit a version by
hand. Releases are tagged `vX.Y.Z` on a `chore(release): vX.Y.Z` commit.

The dev port is **1420** (`nuxt.config.ts` and `src-tauri/tauri.conf.json` must agree). TypeScript is pinned to
5.9 because vue-tsc does not run on TypeScript 7.

## Layout

```
app/
  agents/            claude.ts, codex.ts: CLI protocol -> AgentEvents. index.ts: runs turns, bridges to Rust. keeper.ts: keeps a chat's CLI process between turns. screen.ts: the screenshot tool of environments with a desktop. relay.ts + chatRun.ts: following a remote chat's turn, which runs there by itself
  assets/css/        tokens.css (the only source of colour/type/space/radius/motion), base.css, parts.css (the shared parts, `m-*`: rows, tabs, bars, sections, boxes; menus `pop-*`)
  components/        AppTitlebar + AppProjectMenu, AppSidebar (projects as folders: AppSidebarProject, AppSidebarChats, AppSidebarThread, AppSidebarSub, AppSidebarOrchestrator, AppSidebarPlugins) + AppSidebarFoot (account, usage, help, settings),
                     AppToolPanel (the right tool window, its tabs) + AppToolButtons (its buttons while it is closed), AppWorkspace, ChatArea (tabs and panes), AppActivity (what needs you), AppStatusBar, AppFocusRail, CommandPalette
    chat/            ChatPane, ChatMessage, ChatTool, ChatApproval, ChatComposer, ChatWorking, ChatBreak (offers to compact a large chat after a break)
    model/           ModelPicker (the one place an agent and a model are chosen: a menu of agents, each opening its models beside it; ModelMenu draws both), EffortButton (the effort in a menu of its own),
                     ModelField (both as fields, on settings pages and in plugins)
    slices/          a run of slices: SlicesSetup (a new goal), SlicesPage (one page from the plan to the end: SlicesList, SlicesPlan + SlicesEdit (the plan by hand), SlicesOffice, SlicesEarlier),
                     SlicesDock + SlicesComposer (the one box: a question with its answers, SlicesPictures, and the field), SlicesRules (the review rules in a window),
                     SlicesPanel (the Run tool window: SlicesPanelRun, SlicesPanelSlice, SlicesPanelCheck, SlicesPanelEvents, made of SlicesPanelHead, SlicesPanelPart, SlicesPanelRow, SlicesPanelMore (what else there is about a slice), SlicesPanelFinding, SlicesPanelCommand, SlicesPanelFiles, SlicesPanelTalk)
    orchestrator/    the Orchestrator tab for both kinds: OrchestratorPane (setup, a run of slices or one with a team), OrchestratorHistory (earlier runs), OrchestratorImportDialog (a goal from an issue, a CI job, a plugin),
                     OrchestratorOfficeRoom (the 3D room), OrchestratorRunPicker, OrchestratorChatChip. The rest shows runs with a team: OrchestratorRun (in the reading column): OrchestratorRunGraph + OrchestratorStep
                     (its steps, drawn from utils/runSteps.ts with the lines of composables/runWires.ts), OrchestratorTimeline, OrchestratorMade (results), OrchestratorOffice, OrchestratorDock (state, questions, pause,
                     messages to the team); OrchestratorRunPanel (the Run tool window: OrchestratorTeamPanel, OrchestratorStepPanel, OrchestratorPhasePanel, OrchestratorPlanPanel), OrchestratorDialogs, OrchestratorInbox
    git/             GitPanel (Changes tool window), GitDiffPane + GitDiff (main-pane diffs), GitBranchPopup, GitLogPanel (the Git log, a bottom panel tab) + GitLogGraph, GitLogRefs, GitLogCommit, GitCommitDiffPane (a commit's file diff in a tab)
    files/           FilesPanel (Files tool window), FilesEditorPane (Monaco editor tab), FilesDecompiledPane (a library's decompiled source, read-only), FilesImageView (pictures, SVG preview), FilesPickDialog (choosing files of a remote project, which the system's dialog cannot open)
    browser/         BrowserPane (a browser tab: toolbar over the placeholder its native webview covers)
    links/           LinksPanel (Pull requests tool window: the chat's linked pull requests and issues), LinksItem, LinksCheckLog (a GitHub Actions job's log), LinksPicker (pick an open pull request or issue to link)
    releases/        ReleasesPanel (Releases tool window: the project's GitHub releases and the workflow runs building them), ReleasesItem
    actions/         ActionsPanel (Actions tool window: the project's recent workflow runs or GitLab pipelines, all branches or the current one), ActionsRun (one run's jobs)
    plugins/         Settings > Plugins, one page: PluginsInstalled, PluginsCatalog (the official catalog and added repositories), PluginsRepos, PluginDetail (+ PluginSettingsForm), PluginInstallDialog, PluginAddDialog (from a git link or a local folder), PluginViewHost (renders any plugin-provided view)
    settings/        SettingsView and its pages, built from SettingsSection, SettingsGroup, SettingsRow and SettingsItem (General, Appearance + SettingsSchemePicker, Editor + SettingsLanguageServers, Terminal, Voice, Agents, Environments, Lore (SettingsLore + SettingsLoreServer, SettingsLoreForm; a server on a machine of one's own is set up in Environments)), and project settings: ProjectEnv (+ ProjectEnvFields), a project's .env files
    envs/            remote environments inside Settings: EnvHome (the list), server and instance pages built from EnvStrip (the one thing to do next), EnvToolRow (an agent or tool: version, install, sign-in), EnvFact, EnvPeople;
                     EnvSignIn (one sign-in at a time), EnvLog (output on demand), EnvToolPicker, EnvDialogs, EnvDesktop; EnvMachineDialog (Add machine: a single machine or an Incus server),
                     EnvMachineLore + EnvMachineLoreDialog + EnvMachineLoreFields (a machine's Lore server). AppToolEnv shows the same beside a chat
    setup/           GettingStarted: the first-run dialog that installs and signs in to agents
    terminal/        TerminalPanel, TerminalView (xterm.js)
    ui/              the one set of controls: UiButton, IconButton, UiInput, UiSearch, UiTextarea, UiSelect, UiSegmented, UiSwitch, UiCheckbox, UiRadio, UiField; UiMenu, UiDialog, UiStatus (a dot and a word), UiTreeLines, UiFolderIcon, RipenessDot, MangoMark
  composables/       useBackend.ts (typed IPC + browser mock), useOverlay.ts (HTML layers that hide the browsers' native views), mockGit.ts, mockFiles.ts, mockGithub.ts, mockReleases.ts, mockAssets.ts (the preview's asset collections, their files made in utils/demoAssets.ts), useReleaseWatch.ts (keeps the Releases button's mark current), useActionsWatch.ts (the same for the Actions window), panelTabs.ts (the bottom panel's tabs: built-in and plugins'), useGitLogView.ts (the Git log's loading, search and selection), monaco.ts (lazy Monaco + token theme, text-only markdown), editorDocuments.ts (model URIs, reloads as edits, jumps between files), editorCompletion.ts, editorFeel.ts (caret, suggestions), useToolWindows.ts (which tool windows there are, for the panel and its buttons), envView.ts + envActions.ts (an environment as its page and the tool window show it; installs that go on when the page is left), useFileFind.ts, useAutoSave.ts (when the app asks for saves), slicesPage.ts (how a run is looked at, and what its buttons do), reviewRules.ts (a project's `REVIEW.md`: read, saved, one rule added, some suggested), useIdleCompaction.ts (compacts large chats by themselves, when chosen), effortLevels.ts (a model's effort levels as a menu), composerMenus.ts (the message boxes in view, for the keys that open their menus), windowClose.ts (saves before a window goes), useShortcuts.ts
  coordinator/       the Orchestrator's coordinator, a plain-Node program that drives a run inside a remote environment: coordinator.ts (the core), main.ts (the
                     program: real adapters as child processes), turn.ts (agent events into a chat's messages), shared.ts (the shared folders on disk),
                     tracker.ts (GitHub through `gh` there), providers.ts (the handoff), preview.ts (the same core in `pnpm dev`);
                     for runs of slices sliceCoordinator.ts (owns the run there), sliceTurns.ts (its agents), sliceDisk.ts (copies, checks, landing: Git worktrees; the desktop runs it too, `slices.rs`), commands.ts (one command, bounded); built into src-tauri/resources/coordinator.mjs
  chatRunner/        the program that runs one turn of a remote project's chat inside its environment: protocol.ts (the design, what is said both ways), runner.ts (the core), main.ts
                     (the process); built into src-tauri/resources/chat-runner.mjs
  i18n/              interface languages: locales.ts (which one shows), messages/ (en is the source and the type de and ru must fill); plugins/i18n.ts applies the `locale` pref
  lsp/               the language server client: protocol, rpc, uri, sync, watched, convert, semanticTokens, languages, session, pool (plain-Node testable); store, service, providers wire it to Pinia and Monaco; decompiled (library source a server decompiled for go to definition); builtins + tsWorker (Monaco's workers held to one file), modelUris, editGuard
  slices/            a run of slices, all plain Node: contract.ts (limits, steps, what a driver provides), record.ts (a new and a saved record), next.ts (what can happen now), apply.ts (what a result or the person changes), engine.ts (does the steps),
                     prompts.ts, replies.ts (untrusted), failures.ts, view.ts + detail.ts + office.ts (what is shown, as codes), questions.ts (what the box asks, and whom typed words are for), words.ts (the codes as sentences), shared.ts (its file in an environment), simulated.ts (agents and a disk for the preview and tests)
  stores/            workspace.ts (projects, layout, prefs), threads.ts (chats, tabs, panes, linked items), git.ts, gitLog.ts (jumps and the actions on a commit), files.ts, links.ts, releases.ts (GitHub releases and their runs, per project), actions.ts (the Actions window's run lists; runs' jobs are read through releases.ts), updater.ts,
                     browser.ts (browser tabs: webviews, bounds sync, agent-opened browsers),
                     projectEnv.ts (Settings > Projects > Environment variables: env files, in-memory drafts; values never persisted)
                     plugins.ts (installed plugins, the catalog, each plugin's settings values), lore.ts (the Lore CLI, saved servers, their last checks)
                     slices.ts (the Orchestrator's runs of slices: saving, mirroring, driving local ones, handing remote ones to the coordinator),
                     orchestrator.ts (runs with a team: saving, and the engine's side: a persona's chat, starting, pausing, stopping),
                     agentCalls.ts (which agents a chat can call, and this window's side of the `mango-agents` server)
                     providers.ts (Anthropic-compatible providers: whether a key is saved, never the key; the custom endpoint; DeepSeek's balance)
  plugin-host/       the plugin runtime: types.ts (the public plugin API, the contract), runtime.ts (loading, activating, safe mode), api.ts (the `mango` object),
                     registry.ts (everything plugins registered), fileHooks.ts (what plugins add to project files, as the app reads it), scope.ts, hooks.ts, ids.ts, semver.ts, data.ts (`mango.data`, saved documents), modules.ts (a plugin's ES modules from their text), fileDrop.ts (who takes files dropped from the system), agentTools.ts (`registerTools`: what is allowed, a call that always ends) + agentToolCalls.ts (a run's servers, taking calls) (plain-Node testable), ui/ (icons, toasts and dialogs, tool windows, tabs, status items)
  types/             ipc.ts (the frontend <-> Rust contract), chat.ts (threads, messages, statuses), modelPicker.ts (what the model menu is given), slices.ts (a run of slices, format 3), orchestration.ts (a run with a team: personas, phases, reviews, findings)
  utils/             chatTextRules.ts + timeText.ts + usageWords.ts (words made from any `t`, for the desktop's chatTexts.ts, time.ts and usageSummary.ts and for the phone), mockAgent.ts, demoThreads.ts, diffTabs.ts, commitDiffTabs.ts, gitLog.ts (lane layout, search; plain-Node testable), builtIns.ts (built-in panel tabs, plugins that became part of Mango), fileTabs.ts, decompiledTabs.ts (decompiled source tabs, the server's answer checked; plain-Node testable), browserTabs.ts (tab ids, address normalising), imageFiles.ts, editorModels.ts, autoSave.ts (when open files save themselves; plain-Node testable), reloadEdits.ts, time.ts, paths.ts,
                     shortcuts.ts (keyboard shortcuts as data: defaults, matching, conflicts), notifications.ts (what a notification says),
                     githubLinks.ts (find created PRs/issues), linkState.ts, linkPicker.ts (filtering the open ones to link), safeHtml.ts (sanitise outside HTML),
                     chatImages.ts (pictures in agent replies), chatHistory.ts (saving chats: debounced, incremental), chatLoad.ts (reading them in batches; plain-Node testable), idleCompaction.ts (when a large chat after a break is asked about or compacted; plain-Node testable), remoteChats.ts (remote projects' chats mirrored into their environment), actionsLog.ts (GitHub Actions log lines: groups, markers, ANSI),
                     releaseRuns.ts (which runs build which release, job summaries, files by platform), actionRuns.ts (the Actions window's grouping and stripe mark; plain-Node testable), lore.ts (Lore server addresses and repository names, as the backend checks them; plain-Node testable),
                     lorePublish.ts (publishing a Lore server: the address offered first, typed values checked as the backend does),
                     loreMachine.ts (a single machine: the destination as the backend checks it, its environment name, a Lore server's client address; plain-Node testable),
                     machineLore.ts (a machine's Lore server as the form has it, turned into a `LoreSetup`),
                     projectRun.ts (the run a project is at, of either kind), savedRuns.ts (the table both kinds share, read once), sliceDriver.ts (what the engine needs of a window), sliceEngines.ts (one engine for each run), sliceHeld.ts (runs a coordinator has),
                     sliceSaves.ts, sliceRules.ts, reviewRules.ts (`REVIEW.md` as a box shows it and back, for the phone too), reviewRulesAsk.ts (the question for suggested rules, and reading its untrusted answer), turnWatch.ts (background work and silence, for both kinds), sliceDemo.ts,
                     orchestration.ts (the logic of runs with a team: what is next (`nextJob`), applying replies, prompts, parsers, statistics), orchestrationEngine.ts (`drive`: runs the jobs,
                     pause and stop), runUnattended.ts ("Decide for me", shown as "Keep going without me": settling and repairing instead of pausing), mockTeam.ts (the preview's simulated team), orchestratorTabs.ts, orchestratorView.ts (all plain-Node testable),
                     runStageNames.ts (a phase named only after its workflow stage, in the stage's own words; views name phases with `phaseName`; plain-Node testable),
                     orchestrationTracker.ts (planning on GitHub: issue bodies and comments, reading an issue back, whose comments count; plain-Node testable),
                     runSteps.ts (a run as steps, layer by layer: what the graph, the timeline and the Run tool window draw), runFind.ts (finding a step in it),
                     runWords.ts, runDock.ts, runNotes.ts, runStepDetail.ts, runTimeline.ts, runResults.ts, runBriefText.ts (what a run says and shows, words made from any `t`) and runDraft.ts
                     (every edit of a resting run): shared by the desktop's components and the phone's `mobile/src/run/`, plain-Node testable,
                     voiceModels.ts (which speech model is used while none is picked, what languages each knows; plain-Node testable),
                     modelOrder.ts (newest first: by release date, else by version), modelLookups.ts (asking a CLI for its models: one at a time for each agent and place, a pause after a failure), modelLists.ts (a CLI's list with the models Mango knows), modelGroups.ts (a list as the menu shows it), effort.ts (the levels in words),
                     menuLayout.ts + menuPointer.ts + menuTyping.ts (where a menu and the one beside it stand, where the pointer is heading, type-ahead; all plain-Node testable),
                     treeLines.ts (the lines of a tree of flat rows), fileFind.ts (finding a file by part of its name), forgeState.ts (icon and tone of a workflow run's state),
                     envProgress.ts + envSignIn.ts (how far an install in an environment is, what a CLI signing in there asks for; plain-Node testable),
                     sharedRuns.ts + remoteRuns.ts (a remote project's runs mirrored into its environment, and who may drive one), envShared.ts (`env://@` in shared files),
                     callAgent.ts (`/ask`: parsing, what the called agent and the caller's own get; plain-Node testable)
src-tauri/src/
  agent_proc.rs      starts agent CLIs, forwards stdio line by line as events
  agent_sessions.rs  `agent_transcript`: the end of a Claude Code session's transcript, read only
  auth.rs            agent sign-in status / sign-out
  providers.rs       Anthropic-compatible providers (DeepSeek, coding plans, a custom endpoint): Claude Code with the provider's
                     endpoint, models and key in its environment; keys in the OS keychain (`keyring`), DeepSeek's balance
  setup.rs           "Get started": what is installed, per-OS installer recipes run in a PTY (`setup_install`)
  vcs.rs             the `git_*` commands: detects git or Unity VCS per folder and dispatches; an `env://` path runs git in its environment (`git::At`)
  git.rs             everything the Changes view and branch popup need (shells out to git)
  plastic/           the same for Unity Version Control workspaces (shells out to `cm`, XML output): mod.rs, one file per extra feature
  lore/              the same for Epic Games' Lore (shells out to `lore`, local or in an environment): mod.rs, parse.rs (its text
                     output, no JSON), locks.rs
  lsp/               language servers (`lsp_*`): servers.rs (the only command lines and installers), resolve.rs (which program runs), session.rs + framing.rs (pipes), tree.rs (the whole process tree ends with it), folder.rs (which folder the user's consent is bound to, and whether a worktree follows its project's)
  files.rs           the Files view: `fs_*` commands, every path confined to the project folder
  file_ops.rs        the Files view's new folder, rename, duplicate, delete and show in file manager: the entry itself (never a link's target), never replacing
  trash_bin.rs       moving to the system's trash, and never deleting for good instead (Windows: its own shell sink, the trash crate does delete for good there)
  github.rs          `gh_item`: a pull request or issue read through the GitHub CLI (`gh` owns the sign-in); `gh_job`: an Actions job's log;
                     `gh_issue_*`: the issues an Orchestrator run plans on
  releases.rs        `gh_releases`, `gh_tag_run`, `gh_run`, `gh_run_action`: releases and their workflow runs (re-run, cancel), through `gh` too;
                     `gh_runs`: the recent runs (optionally one branch's) for the Actions window
  gitlab.rs          GitLab: which hosts are GitLab servers (gitlab.com, `gitlab.*`, the user's list in gitlab-hosts.json), the project's forge
                     from its git remotes (`project_forge`, nested groups), running `glab`. The `gh_*` commands dispatch here by forge
  gitlab_items.rs    merge requests (as `kind: 'pr'`), issues, merging, MR create and CI job logs through `glab` (GraphQL + REST)
  gitlab_releases.rs GitLab releases and pipelines (as runs): retry, run again, cancel
  hosting.rs         Settings > Version control: `gh` / `glab` sign-in status, sign in (in a PTY, host validated) and sign out
  browser.rs         browser tabs: native child webviews over the main window (`browser_*`), http(s) only
  browser_mcp.rs     the browser tools agents get: an MCP server on 127.0.0.1, one secret URL per chat
  mcp_http.rs        what Mango's own MCP servers share: HTTP and JSON-RPC, the secret token per chat, the `Origin` and `Host` checks
  agents_mcp.rs      the tools that let a chat's agent ask another agent (`mango-agents`: `list_agents`, `ask_agent`, `wait_agent`); the frontend runs the call
  screen.rs          `screen_tool`: whether an environment has the screenshot tool
  slices.rs          `slice_op`: the disk of a run of slices for this window: starts, times and ends one helper per operation (the coordinator's script with `--slices`)
  coordinator.rs     the Orchestrator's coordinator in an environment (`coordinator_*`): uploads the embedded script when it changed, starts it detached,
                     hands provider keys over on stdin, pause and stop through a control file, whether it is alive
  chat_runs.rs       remote chats' turns that run by themselves (`chat_run_*`): puts the runner there, starts, attaches, lets go, stops; its scripts are in `resources/chat-run/`, shared with the phone
  plugin_tools.rs    tools plugins give agents (`plugin_tools_mcp`, `plugin_tool_answer`): an MCP server per plugin and chat; the plugin runs the call in the chat's window
  mcp.rs             the user's own MCP servers (`mcp_servers`, `mcp_servers_save`): mcp-servers.json, owner-only, checked on save
  plugins/           plugins (`plugins_*`): install from a git repository (or a folder in one) or a local folder, updates, confined file reads, the official catalog
  assets.rs, assets/ the Asset Browser's collections on this computer (`assets_*`): the list (folders.rs), what is in one, confined to it (tree.rs),
                     thumbnails and facts cached in SQLite (looks.rs), files by the ids in Unity's `.meta` (guids.rs), copying in and out with progress (copy.rs; target.rs: where to, for agents confined to the project, also in an environment; `mango_cloud/assets.rs` downloads with it)
  plugin_data.rs     plugins' saved documents (`mango.data`, `plugin_data_*`): a SQLite file, a rev per document, a seq per plugin, tombstones; kept when a plugin is removed unless asked
  browser_remote.rs  a remote project's browser: SSH tunnels to the environment's localhost, and the reverse forward for its agents
  local_site.rs      local HTML files in the built-in browser: a read-only loopback server for the project (or file's folder), token-protected, alive while its tab is
  chats.rs           chat history: `chats_index` / `chats_read` / `chats_save` on a SQLite file (rusqlite, bundled); Orchestrator runs beside them (`orchestrations_load` / `orchestrations_save`)
  chats_remote.rs    remote projects' chats kept inside their environment (`chats_remote_*`), so other computers see them; their Orchestrator runs beside them (`runs_remote_*`)
  images.rs          `chat_image`: a picture an agent's reply shows; any path, but only real raster images (by their bytes)
  notify.rs          `notify`: one system notification (the frontend decides when, `composables/notify.ts`)
  pty.rs, shells.rs  terminals; discovery of installed shells
  projects.rs        open / create / clone, recent projects (git or Lore: `lore repository create`, `lore clone`)
  lore_servers.rs    Lore (`lore` CLI): saved servers (lore-servers.json, `upsert` is what an Incus recipe registers its server with), checking
                     one (`lore_server_check`: name lookup, TCP, then UDP through a data read, then sign-in), `lore login` in a PTY, logout;
                     the URL/name validators and argv builders `projects.rs` and `envs/remote.rs` use
  lore_auth.rs       a Lore server's sign-in (Dex + Caddy beside it, pinned; `[server.auth]` and the certificate for Lore), the
                     root script both installers run (`auth_main`) and the `mango-lore-auth` tool it installs
  lore_machines.rs   the scripts for a Lore server on a single machine (run by `envs::machine::env_machine_lore`): Epic's image in Docker
                     (pinned by digest, `recipes::LORE_IMAGE`) or the `lore-server` recipe's script as a systemd service; health is
                     `lore_server_check` from this computer. `LoreMachine` is only read: older builds' entries, moved by `envs::machine::migrate`
  updater.rs         self-update: checks the latest GitHub release's latest.json, installs, restarts
  envs/              remote environments over ssh + incus: hosts.rs (saved servers), ssh.rs (quoting, command lines),
                     incus.rs (instances), recipes.rs (one-click components), remote.rs (shells, sign-in, desktop tunnel),
                     lore.rs (a Lore server in an instance: its URLs, publishing it outside the server with Incus proxy devices),
                     server.rs (install, set up and update Incus on the server), machine.rs (a single machine without Incus: adding it
                     with a key of its own, setting it up, its Lore server, removing it, moving older Lore machine entries here)
  voice.rs, voice/   voice input: pinned model downloads (SHA-256 checked) and local transcription: Whisper (candle), parakeet.rs (NVIDIA's Parakeet, rten)
  bin.rs             finding binaries on PATH, `hide_console`
scripts/try-agent.ts run an adapter against the real CLI
plugins/             the official plugins (one folder each) and catalog.json, the catalog Settings > Plugins > Browse shows (also compiled in as the offline copy); planner/ and asset-browser/ are built from their src/,
                     and planner/server/ is the planner server people host themselves (Go, its own module: `go vet ./... && go test ./...` there)
mobile/              the phone app for iOS and Android (Expo SDK 58, React Native, expo-router): its own package, see mobile/AGENTS.md
```

## Rules that keep the app working

### The IPC contract
- `app/types/ipc.ts` is the single contract. A new backend command needs four things: the Rust command
  (registered in `src-tauri/src/lib.rs`), its entry in `Commands`/`Events` in `ipc.ts`, a mock in
  `useBackend.ts` (or `mockGit.ts`) so `pnpm dev` keeps working, and the caller.
- `window_close_heard`, `window_close_answer` and `window_unsaved` are synchronous on purpose: closes are decided on the main
  thread, in order.
- Rust commands are `async`, do blocking work off the UI thread, and return `Result<T, String>` with a
  message a person can act on. Structs use `#[serde(rename_all = "camelCase")]`.
- Never call `invoke` directly from components: go through `call()` / `on()` in `useBackend.ts`.

### Cross-platform
- Every `std::process::Command` gets `crate::bin::hide_console(&mut cmd)`, or Windows flashes a console window.
- Paths may use `\`: use `utils/paths.ts` (`baseName`, `withTrailingSep`), never `split('/')`.
- Do not use HTML5 drag and drop: the desktop webview takes it over on Windows. Use pointer events
  (see the reordering code in `AppSidebar.vue`).
- Look windows up with `get_window` / `windows()`, never as webview windows (a browser tab hides those). Never add
  `onCloseRequested`: closing is asked of the page through `composables/windowClose.ts` (`src-tauri/src/windows.rs`).
- Menus and popups are teleported to `<body>` with fixed positioning (`UiMenu`, `GitBranchPopup`) so no
  ancestor can clip or cover them. Keep it that way.

### Agents
- An adapter (`app/agents/*.ts`) turns one CLI's protocol into `AgentEvent`s (`app/agents/types.ts`) and ends
  every run with exactly one `turn-end`. It must stay runnable in plain Node: import **only types** from
  `~/…`, no Vue, Pinia or Tauri APIs, erasable TypeScript only.
- A local chat keeps its CLI process between turns (`agents/keeper.ts`). For Claude Code a new process that resumes re-sends every
  instruction file that changed since, in full. Whatever decides how a process is started belongs in its key (`processKey`
  in `claude.ts` and `codex.ts`), and whatever a kept process must not outlive (its folder going, a sign-out, its chat) calls
  `releaseAgents`. Remote runs are never kept: another device may go on with the chat. For Claude Code, before a kept process is used
  again, the last message in the session's transcript (`agent_transcript`) must be one it printed: the user may have gone on
  with the session in a terminal. Transcripts are only ever read. Model and effort are the exception to the key: a kept process is
  asked to change them, and used only once `get_settings` says it runs at them (`wake` in `claude.ts`); it is never asked back to
  a default, which comes out different there. Folders to read (attachments) are opened to it the same way, always as the whole list:
  a new one replaces the last. The permission mode stays in the key: a process started with bypassPermissions
  can fall back to that after an approved plan. Codex's app-server is kept too, keyed by session, model, effort, mode and its
  settings; only a finished turn with nothing left running keeps it.
- Anything that spends quota without the user asking is off until they choose it. Compacting a chat by itself
  (`useIdleCompaction.ts`) also stays away from a session used elsewhere since its last reply (`sessionMovedOn`), tries once per
  break (`cache.tried`) and leaves nothing behind when it fails. The phone keeps `Thread.cache` too, or the desktop asks wrongly.
- Prove adapter changes against the real CLI with `scripts/try-agent.ts` in a scratch folder (never in this
  repo). Keep prompts tiny: every run spends the user's quota.
- Mango never handles credentials. Sign-in is the CLI's own flow, run in an embedded terminal.
- The one exception is a provider's API key (`providers.rs`, `stores/providers.ts`): providers have no CLI sign-in, so the key is
  saved in the OS keychain (service = the app's identifier, so the dev build keeps its own) and goes nowhere else: not to a file,
  a log, an error message, a command line or back to the webview, which sends it once on save. `agent_spawn` reads it for a
  provider id and sets the provider's variables last, after removing inherited Anthropic settings (`CLEARED`), so neither the
  frontend's `env` nor the user's shell can redirect the key; the same variables minus the key also go in as `--settings`, because
  a settings file's `env` (the user's, a project's `.claude/settings.json`) replaces the process environment and would otherwise
  send the key to its base URL. Tools, hooks and MCP servers get the key scrubbed from their environment
  (`CLAUDE_CODE_SUBPROCESS_ENV_SCRUB`) in every mode but Full auto, where the scrub would make Claude Code ask before each command.
  Which providers have a key is a marker in `providers.json`: only a run and the balance read the keychain itself. Endpoints and env live only in `providers.rs`'s presets (the
  frontend names an id; vendor values checked against their own docs, keep the date in the comment). A provider runs in a remote
  project only when the user turned that on for it (Settings > Agents, the provider's page, "Use in remote environments": off by default,
  `remote` in `providers.json`, `providers.canRunIn`). Then the key goes to the remote process as the first line of the SSH connection's
  standard input, which a fixed wrapper reads and exports before it runs the CLI (`prepare_remote_run`, `REMOTE_WRAP`), and to a chat's runner
  and a coordinator in the handoff line (`chat_runs.rs`, `coordinator.rs`): never on a command line (a remote run's other variables do travel there), never in a file on
  the server, and it lives only in that process's memory. Anyone who shares the environment can read it from the running process: the
  switch says so, and that warning must stay. The phone has no keys and never runs a provider chat. A provider is Claude Code (`cliOf`): use `cliOf(agent)` wherever
  the code means the CLI, `isProvider` where Claude's own account is meant (usage, sign-in, cost: Claude Code's cost for another
  vendor's model is a guess). Saving or clearing a key or the custom endpoint calls `releaseAgents` for that provider.
- Installing works the same way: `setup.rs` picks the vendor's own installer per OS and runs it in a PTY the
  user watches. The frontend only names a tool id; never build an install command line from webview input.
- Agent output is untrusted text: `ChatMarkdown.vue` escapes raw HTML. Do not weaken that. Pictures in a
  reply (`![alt](path)`) come only from local files (or, in a remote project, files inside its environment)
  through `chat_image`, which reads nothing but real raster images (the phone app runs the same script, `mobile/src/remote/images.ts`: keep them in step); never fetch a picture URL from the web (it can carry data out of the chat). A pull request's
  description (GitHub's rendered HTML) goes through `utils/safeHtml.ts` before `v-html`; keep its allow-list tight.
- Pull requests and issues an agent creates are linked to the chat by `utils/githubLinks.ts` (`createdBy`), which only
  trusts a `gh pr|issue create` / `glab mr|issue create` command or a GitHub/GitLab MCP create tool, never a link the agent
  merely mentions. GitLab link keys use `!N` for merge requests (their numbers are separate from issues'); GitHub keys never change.
- GitLab (`gitlab*.rs`): `glab` owns the sign-in, like `gh`. A GitLab-shaped link on a host Mango does not know as GitLab is
  refused before `glab` sees it, so a token never goes to a server the user did not name. Values reach `glab api` as `-f` raw
  fields only (never `-F`, which reads `@file`). The phone ports these files in `mobile/src/remote/gitlab*.ts`: keep them in step.
- Lore (`lore_servers.rs`, `utils/lore.ts`, `stores/lore.ts`): `lore` owns its sign-in (`lore login`, in a PTY); never pass `--token`,
  `--access-token` or `--identity-token` (they show in the process table). Every server address and repository name passes
  `parse_server_url` / `parse_repo_url` / `valid_repo_name` before it reaches an argv (or, in an environment, `ssh::quote`), and
  `utils/lore.ts` mirrors them for messages while typing. Automated calls get `-P --non-interactive` and a timeout.
- Lore server sign-in (`lore_auth.rs`, `utils/loreSignIn.ts`, `LoreSignInFields.vue`; `env_lore_auth` and `env_machine_lore`): Lore
  verifies JWTs only, so Dex issues them (password users, GitHub organisation members) and Caddy gets the Let's Encrypt certificate
  the CLI needs (it only sends a token to a `lores://` server, and only to the host the token's `aud` names: never hand out an inside
  `lore://` address for a server with sign-in). Passwords go to `caddy hash-password` and the GitHub secret to `read -s`, both in the
  terminal on the server; Mango never sees either. Values pass `lore_auth::clean` (and the same patterns in the script) and reach it
  as positional arguments only. Caddy and Dex are pinned by SHA-256 (Dex by the digest of its image layer holding the static
  binary): change a version and both sums together, then run the ignored `lore_auth::tests::real_downloads`.
- Single machines (`EnvHost::machine`, `envs/machine.rs`, `EnvMachineDialog.vue`): a machine without Incus is its own one
  environment. Everyday commands sign in as `agent` with a key Mango made for that machine (`ssh::login`, `IdentitiesOnly`, never a
  password; the user's ssh config still applies, unlike a joined environment's `-F none`) and reach root through its `sudo -n`, like a
  joined environment (`ssh::in_instance`, `EnvHost::single`). Only `env_machine_setup` (and `env_machine_lore` with `admin`, for a machine
  not set up yet) signs in to the user's own account, always in a terminal, where ssh asks for a password (password machines never try
  keys) and sudo for its own; it runs `recipes::install_plan_with` through `lore_machines::RUN_AS_ROOT` and authorizes the key right after
  the base system. Saved entries keep `password: true`, never a password. Removing one takes the key off (`machine::forget`) and deletes it here.
  Owner-only Incus actions refuse machines. Sharing one (`shares.rs`, `MACHINE_*`) changes nothing but `agent`'s own `authorized_keys`: the
  share line forces a command that marks its sessions (`MANGO_SHARE`) so a revoke ends them; removing the machine revokes every share. The
  one exception is the person's click on a tailnet share while Tailscale SSH takes port 22: `MACHINE_TAILNET_PORT` adds port 22022 to its SSH
  server through a drop-in of its own (`10-mango-tailnet.conf`), and puts the server back unless both ports answer afterwards. `env_machine_look` is captured and changes nothing (keys only, or as `agent`).
- A machine's Lore server (`lore_machines.rs`, `EnvMachineLore*.vue`, `utils/machineLore.ts`): set up with where it listens and its
  sign-in (`LoreSetup`, saved on the machine), never as the plain `lore-server` recipe (which `install_plan` refuses on a machine); its
  Settings > Version control > Lore entry points at the machine with `origin`. Values reach the root script as positional arguments only, after
  `lore_machines::clean_setup`. A setup never touches a `lore.service` Mango did not write, never switches Docker and service under a
  running server, and a removal keeps the data (the `mango-lore-data` volume, or /var/lib/lore). Docker's proxy accepts on the host
  port before the server is up, so readiness waits for the server's own answer (`answers`). Older builds kept the machine in the Lore
  entry (`machine`); `envs::machine::migrate` moves those at start-up (idempotent; an entry it can't move stays and is tried again).
- The browser (`browser.rs`, `browser_mcp.rs`, `stores/browser.ts`): pages in it are untrusted. Its webviews load only http(s)
  (and about:blank) and never get Mango's IPC. A local HTML file the user opens is served only by `local_site.rs`, read-only
  on 127.0.0.1 under a secret token, confined to the project (or the file's folder outside it), and stopped with its tab;
  never load `file://`. The MCP server that hands agents the browser tools binds 127.0.0.1 only, and
  each chat's URL carries its own secret token. Each webview is a native view drawn over all HTML: every floating layer
  (menu, dialog, popup, a resize drag) registers with `useOverlay`/`holdOverlay` so the browsers hide while it is up.
- Language servers (`src-tauri/src/lsp/`, `app/lsp/`): they can run a project's code, so they start only through `lsp/service.ts`, in
  local projects the user allowed (`allowed` in `lsp/store.ts`), never for `env://`. The frontend names an id; the backend resolves
  the program outside the project (never `node_modules/.bin`, the current folder or a rustup proxy). `lsp_send` and `lsp_stop` are
  synchronous commands on purpose (message order) and must not block. What servers say is untrusted: keep `lsp/convert.ts` strict
  (and `lsp/semanticTokens.ts`, which maps each server's token legend onto the few kinds the theme colours, each a rule in
  `monaco.ts`; types it does not map are dropped so the tokenizer's colours stay) and Monaco's markdown text-only (`monaco.ts`; check that deep import when upgrading Monaco). Prove backend changes with the
  ignored `lsp::tests::real_*` tests. Go to definition opens only the project's own files; a library's source comes only as
  text its server decompiled (`csharp/metadata`, checked in `utils/decompiledTabs.ts`), shown read-only and never read from disk. A chat's worktree takes its project's answer only while `lsp/folder.rs` proves it a
  linked git worktree of it, and a yes only while it is also the folder bound to that yes (`languageServersWorktree`: where
  Mango adds a worktree, it calls `worktreeMade`); any other folder, Unity VCS workspaces included, answers for itself. A
  folder's own no always wins. `lsp/folder.rs` follows a path it read only past `near`: looking asks no other computer.
- Monaco's workers answer about one file and edit only its current text (`lsp/builtins.ts`): never share a program between
  models, reuse a model URI, trust markdown or let a link run a command. When upgrading Monaco check its deep imports
  (`monaco.ts`, `lsp/tsWorker.ts`), the suggest-controller internals in `editorFeel.ts`, and the TypeScript and
  tokenization internals in `lsp/builtins.ts`.
- Remote environments (`src-tauri/src/envs/`): nothing of Mango's runs on the server, with two exceptions the owner chose: a chat's
  turn (next) and an Orchestrator run's coordinator (below). Everything else is one `ssh … incus …`
  call with the user's own keys (`BatchMode` unless a terminal is shown). Every value from the webview passes a validator in
  `envs/mod.rs` and reaches the remote shell only through `ssh::quote`; install scripts are constants in `recipes.rs`.
  Remote projects are keyed `env://<hostId>/<instance>/<dir>` (`utils/envPath.ts`). The `git_*`, `fs_*` and `gh_*`
  commands accept them (git and file access run inside the instance through `git::At`; `gh` stays local and only the
  repository is read from the remotes there; `glab` runs inside the instance, signed in there, through `gitlab::GlabAt`,
  and falls back to this computer's only when the instance has none); anything else that touches the local disk must skip them (`isEnvPath`).
- Remote chats run by themselves (`app/chatRunner/`, `agents/relay.ts`, `agents/chatRun.ts`, `chat_runs.rs`): a remote project's turn runs in
  its environment until the agent is done or the person stops it, whoever is connected. Never end one because a window closes, a device
  sleeps or nobody attached for a while.
  - The runner drives the CLI with the same adapters and writes every event as a line to the run's `out` file (`RUN_SCRIPT`). A chat remembers how far it read
    in `Thread.run` (line and byte), saved together with what those lines did: that is what makes a crash, another device or a dropped
    connection lose nothing and apply nothing twice. `run` is saved before the start and goes with the turn's end: while it is there, the turn is not known to be over.
  - One device has a run (`by` in its folder, taken with `claim.sh`); another takes it when the person opens the chat or writes in it, or after 90 s without a sign of
    the first. Every action has an id, is sent again until acknowledged and done once. A stop that cannot be delivered is kept (`mango.runsToStop`) and delivered later.
  - Approval rules are applied in the environment (`utils/approvalInspect.ts`, one implementation for both places); anything else waits for the person, without end.
  - Subscribe to the process events before starting or attaching (`ensureListening`): lines that come before are lost.
  - The message, MCP servers' secrets and a provider's key go over standard input only; nothing of them may reach a file, a log or a command line there.
  - Not run this way: a desktop-driven team's chats and a compaction Mango does by itself, and any chat where Node.js could not be put (the chat says so).
  - Prove changes with `node --test tests/chatRelay.test.ts tests/chatRunnerBuilt.test.ts` (the built runner under the real scripts, with a fake CLI), after
    `pnpm runner:build`: `tests/chatRunnerBuild.test.ts` fails when a bundled source changed. The desktop and the phone embed the built file.
- Screenshots in environments (`agents/screen.ts`, `SCREENSHOT` in `recipes.rs`): the desktop components install an MCP server
  (`claude-plugins/screenshot/bin/mango-screenshot --mcp`) behind `/usr/local/bin/mango-screen-mcp`. The desktop, the phone and the
  coordinator look for that file and hand the server to the run as `mango-screen`; it is never written into a CLI's own config, so a new
  adapter gets it by registering `mcpServers` and passing on the pictures in tool results (`images` on `tool-end`).
- Lore in environments (`recipes.rs` `lore` / `lore-server`, `envs/lore.rs`): pinned releases with SHA-256 sums hard-coded in
  `LORE_COMMON` (change the version, all four sums and the Docker image digest `LORE_IMAGE` together; prove it with the ignored
  `recipes::tests::real_lore_scripts`,
  which runs the scripts for real in a scratch folder on ports 41437/41439). The server has no sign-in, so it is reachable only
  from its server's instances until the user publishes it: two proxy devices (`lore-quic` UDP, `lore-grpc` TCP) on an address
  and port they pick, checked by `valid_listen_address` / `valid_publish_port`. Firewalls are looked at, never changed. Mango's
  settings are `/etc/lore/config/mango.toml` (rewritten on updates); `local.toml` is the owner's and never touched.
  "Use as Lore server" goes through `useAsLoreServer` in `stores/environments.ts`.
- Remote round trips are the cost to watch (a fresh SSH connection is ~1 s on a distant server). Short captured commands
  share one background connection per host (`ssh::batch_argv`, `ControlMaster`; not on Windows, whose OpenSSH lacks it);
  terminals, agents and tunnels keep their own. Git reads that would run one after another go in one call (`git::run_all`),
  and reads skip the login shell (`EnvAt::run_plain`, which falls back to it when a tool is missing); anything that may run
  hooks keeps it. Long commands and the connection check (`ssh::run_alone`) use their own connection. Measure with the ignored
  `files::tests::remote_timing` test.
- Plugins (`app/plugin-host/`, `src-tauri/src/plugins/`, `docs/plugins.md`): installed plugins are trusted code running in Mango's
  window; the user is told so before installing. `app/plugin-host/types.ts` is their API: change it additively, keep `docs/plugins.md`
  and `plugins/mango-plugin.d.ts` in step. Nuxt auto-loads files in `app/plugins/` as its own plugins, so nothing of this lives there.
  Everything a plugin registers goes through its scope and is undone when it stops; a plugin's error is caught, logged to it, and never
  breaks the app. Git sources pass `validate.rs` (URL, ref, subpath) before reaching git, and a plugin's files are read only from inside its
  folder. An official plugin is a folder in `plugins/` plus its entry in `plugins/catalog.json` (`tests/officialPlugins.test.ts` checks them).
  `planner` and `asset-browser` are built from their `src/`: edit there, never the built files (`main.js`, `styles.css`, and the latter's
  `viewer.js` and `model.worker.js`), then run `pnpm plugins:check` and `pnpm plugins:build` and commit them too
  (`tests/plannerBuild.test.ts` compares them). The planner's interface changes data only through `src/store.ts`.
  Its words are in English, German and Russian: the English in each folder's `strings.ts`, the others in `src/i18n/`, read when they are shown so they follow a
  change of language. `tests/plannerWords.test.ts` finds text written anywhere else (`node tests/plannerWords.test.ts <folder>` lists it). What a collection
  calls its items goes through `itemWord`, and in Russian through `i18n/ru/nouns.ts`.
- The Planner with a server (`plugins/planner/src/data/`): nothing typed may be lost. A change that cannot be sent goes to the outbox
  (`mango.data`, by `SourcePlace.key`: address, space and person) before anything else can go wrong, and only that person's connection to that
  space sends it. Only the server's own word (an answer with the protocol's `code`) takes a change back: whatever a proxy answers for a server
  that is down counts as away. A change is written in each place by itself (`make` in `store.ts`), and what was moved is taken away only after its
  copy was written. Windows share one connection: a Mango Cloud gives a computer one token at a time, so a new one is asked for under a lock and
  the others follow what is saved. This computer's boards never wait for the server. Two servers speak `server/PROTOCOL.md`, the
  Go one there and `server/src/planner.rs`: change both, and announce what is new in `hello.features`. Prove changes with `tests/plannerSync.test.ts`.
- The Asset Browser (`plugins/asset-browser/src/`) runs in Mango and in Mango Cloud's dashboard from the same source: what differs is behind
  `AssetHost` (`host.ts`; `desktop.ts` here, `server/dashboard/app/assets-host/` there), and where files are behind `AssetSource` (`data/`). Files are
  untrusted: older model formats are parsed in a worker, sizes checked before anything is unpacked (`viewer/formats.ts`, `unity/`), and nothing in a file is ever fetched
  from the web. Unity's prefabs and materials are put together there too (`viewer/unity/`: its YAML, the ids it makes up, nested prefabs): they name files by the
  ids in `.meta` files, asked for as `unity:<guid>` and looked up by `store/guids.ts` through the server (`server/src/assets/guids.rs`) or this computer (`assets/guids.rs`). Nothing may hold the window: thumbnails are made one at a time and only copied once the graphics card is done (`drawn` in `viewer/stage.ts`),
  lists draw only what is in view. Its words are in English, German and Russian (`i18n/`; `tests/assetBrowserWords.test.ts`).
- Plugins' tools for agents (`mango.agents.registerTools`, `plugin_tools.rs`): served as `mango-agents` is, on 127.0.0.1 with a secret URL per chat
  and server, kept while the tools stay the same (a new one would restart a kept CLI). Arguments and answers are bounded, only real raster
  pictures pass, and every way a call can go silent ends it. The Asset Browser's (`plugins/asset-browser/src/agent/`) never change what the
  person's tab shows; `save_assets` writes only through `assets/target.rs`, which lets nothing out of the chat's folder.
- Plugins' file hooks (`ui.files`, `plugin-host/fileHooks.ts`) run per row inside computeds: call them only through
  that file, which guards them and reports outside the computed. A companion (Unity's `.meta`) must never be separated
  from its entry: whatever in Mango renames or deletes project entries goes through `stores/files.ts` (`renameEntry`, `companionPaths` + `deleteEntry`), which uses `utils/companions.ts`.
- User MCP servers (Settings > MCP servers, `stores/mcp.ts`, `utils/mcpServers.ts`): each run gets the enabled ones for its agent
  and project (`mcpServersForRun`; a remote project only its own), and `agents/mcp.ts` turns them into the CLI's arguments.
  Their env values and headers are secrets: never log them or put them on the command line; they go into the CLI's
  environment and the config names the variable (Claude Code `${VAR}`, Codex `env_vars` / `env_http_headers`). Test with
  `pnpm test` (plain Node, `tests/`).
- The Orchestrator's runs of slices (`slices/`, `stores/slices.ts`, `coordinator/slice*.ts`, `slices.rs`): every new run is one (`format: 3`).
  - What happens next comes from the record alone (`next.ts`), so a crash or another computer goes on by asking again. Only `apply.ts` and `record.ts` change a record; `view.ts` gives
    codes and `words.ts` the sentences, for the desktop and the phone. The limits are one set of numbers (`LIMITS` in `contract.ts`), which the prompts print and the readers keep.
  - Mango runs the checks. Its exit code and nothing else makes one true, on exactly the content that lands. A review counts only for the same content on the same commit of the
    branch (`reviewed` in `apply.ts`, `Change.onto`): the same content on a later commit would take away what landed between.
  - Every step can be done again except landing, so the record is saved before it, and `land` first finds out whether its commit is there. Any other save that fails is tried again and fails nothing.
  - The page asks one question at a time. All of them come from `questionsOf` (`questions.ts`), for the desktop, the phone and the notifications: something new that
    needs the person is a `Need` in `view.ts` and its words, never a part of the page. What is typed goes where `typedTo` says (the question, else the open slice, else the
    whole run), and the empty field says so (`placeholder`). Words that are written already stay with whom they were begun for (`meantFor` and `boxOf`, for the desktop and
    the phone): nothing that happens by itself makes them the answer to something else, no other question comes up while somebody writes, and `Box.tell` says when the box has to name who gets them.
  - `REVIEW.md` in the project folder (`RULES_FILE`) holds the person's review rules. The disk operation `rules` reads it before every turn but the planner's, committed or
    not; a turn never fails for want of it. Only the person changes it: agents are told to leave it unless the goal asks, and the last look only suggests (`SliceRun.hints`; what the person
    refused goes on to the project's next run, `refusedIn`). It is written before the run hears of the yes (`hint`), and nothing in it changes that nobody touched (`utils/reviewRules.ts`). Prompts quote it as text; it never replaces a check. `Look.dirty` leaves it out, because a run does see it.
  - Copies are named by place (`PLAN`, `LAST`, a slice's id), and no agent works in the project folder. The person's uncommitted changes are never overwritten.
  - A remote project's run is always the coordinator's, in Full auto. The desktop and the phone only send it what the person does.
    Copies are told apart by their tip (`sliceTip`: a copy that lacks what another has never takes its place), and the environment refuses to
    delete a run that is at work (`runs_remote_remove` answers with the ids that stay).
  - Pause and Stop outlive Mango (`SliceRun.resting`): only a run that Mango itself closed on goes on by itself. A window that closes or hides ends its
    runs' agents and says so in the record first (`useSlices().close()`); what a window that went away left is ended in Rust (`window_gone`).
  - What reviewers still see in what has landed (`findingsLeft`) goes only by a slice that puts it right (`Slice.mends`, the action `mend`), and is back when that one is left out.
    `leave` (`leftAt`) only stops the page from asking about it. `Finding.by` says who called a problem none, the person or a reviewer. The numbers at the end (`factsOf`: `fixed`, `unreal`)
    count every problem as it is now (`findingNow`), those a later slice put right included.
  - What the last change brought to a plan is marked (`Plan.changed`), and answers that were taken in are kept (`Plan.settled`). An agent's reply is a
    block for Mango: whatever shows a run's chat to the person goes through `readable` (`replies.ts`).
  - Both kinds share the table and the shared folder, told apart by `format` and the envelope. `chats.rs` writes rows of format 3 and never overwrites or deletes a higher one.
  - Prompts: the person's words go before every rule. A reviewer finds out by breaking the code, not by reading it, and from its second look on gets the difference
    to what the last one read (`sinceLast`). Text of others is quoted (`quote`). Commands run in `/bin/sh` (`cmd` on Windows).
  - Every local agent is noted in `<app data>/agents/<pid>` (`left` in `agent_proc.rs`), and what a crash left is ended at the next start: whatever starts agents goes through it.
  - Prove a change with `node --test tests/slices*.test.ts` (`slicesStoreWindows` has the real store in windows that open and close); the core also with long random runs
    (`SEEDS=2000`, `slicesWalk` and `slicesEngine`; `slicesCoordinator` for crashes there), `sliceDisk.ts`
    with `MANGO_SLICES_EVERY_CUT=1`, and anything the coordinator bundles with `tests/slicesCoordinatorBuilt.test.ts` after `pnpm coordinator:build`.
- Runs with a team are the Orchestrator's earlier kind; nobody can start one, but those that exist go on, so this and the next paragraphs hold for them
  (`utils/orchestration.ts`, `utils/orchestrationEngine.ts`, `stores/orchestrator.ts`): one lead, 0–8 general worker slots derived from groups, and up to 11 reviewers, in format 2 or older. Keep them all readable.
  `runWorkflow.ts` validates stages and worker groups, `runTasks.ts` schedules dependencies and file reservations, `runDecisions.ts`
  gates closure and approval, `runRecord.ts` restores records. `runInbox.ts` validates decisions, reviews, evidence and deliveries.
  The private Ask Mango context (`runContext`: the whole run) stays separate from team messages. A model always answers. Its call
  (`run_question`) has no tools: Claude Code with `--tools ""`, OpenCode with every permission denied in `OPENCODE_CONFIG_CONTENT` (it then
  sends no tool at all; prove with the ignored `coordinator::tests::real_opencode_question`). Codex (0.158 or newer) has no such switch, and a
  read-only sandbox still reads files: `ask_codex_at` empties its model catalogue, features and settings of tools, leaves out the person's skills (a
  `$name` anywhere in the text brings one along) and refuses where a company or an administrator brings tools back. Prove it with the ignored
  `real_codex_gets_no_tool`, which looks at what Codex sends for each of its models (`MANGO_CODEX_BIN`: another version of it), whenever Codex
  changes. Plugins' questions (`plugin_question`) are the same calls.
  The desktop and environment coordinator use `workerWorktrees.ts` and `coordinator/workspace.ts` for isolated Git operations.
  Keep actual folder validation, the private index and checkpoints on both paths. Uncommitted work in the project folder is the run's own when a
  turn there left it (`snapshot` with `turn`) or this phase's workers used the folder (`shared`): only anything else is refused as unrelated, and a
  worktree never opens while a hybrid task is at work in the folder (`placements`; prove with `tests/hybridWorkspace.test.ts`). What happens next comes from the record alone
  (`nextJob`), so a pause, a stop or a restart resumes by asking again; keep it that way: no engine state outside the record. Each persona works in an
  ordinary chat (`Thread.team`, made by `threads.createTeamChat`, driven by `threads.runJob`), so approvals, steering and the person writing in it work as
  in any chat. Everything is bounded (review rounds, completion checks, added phases, one repair ask, a job's wait on background work after its reply: `watchBackground` stops servers and watchers at once, reminds once, then `AgentRun.wrapUp` at `JOB_BACKGROUND_LIMIT_MS` and marks the report unverified) and nothing retries by itself, unless the run decides for itself (below): a failed or stopped
  turn pauses the run (a worker's failed task goes to the lead instead). Replies are untrusted text: parsers never throw, and the interface shows them
  through `ChatMarkdown` or as plain text. A persona's standing instructions (`systemPromptFor`) go on the CLI's command line: they stay short and on one
  line for Claude Code, and a brief or goal too long for them goes with the first job (`firstJobLead`). Only the window that holds a run's project drives
  and saves it. Prove engine changes with `tests/orchestrationEngine.test.ts` and a simulated run in `pnpm dev` (`utils/mockTeam.ts`).
- "Decide for me" (shown as "Keep going without me"; `settings.unattended`, `utils/runUnattended.ts`): where `drive` would pause by itself, `unblock` settles the decision or repairs
  the job and the run resumes in the same step, so no window ever shows it paused or needing the person. Such a run never pauses by itself: a new
  place that holds a run needs its way on in `goOn`, because waiting alone does not solve it. What only time or the person can change (a sign-in,
  a limit, the network) is tried again without end, at most an hour apart (`waitLonger`, `unattended.waiting` says why). Every try is counted in the
  record (`o.unattended`, `MAX_REPAIRS`), so neither a loop nor a restart gets more in a row. What cannot be proven is named, never called verified:
  `Phase.waived` clears a phase's holds, and its PR stays open and is never merged; `policy.dropped` ends delivery through GitHub for the run, and
  nothing is pushed after it; `unattended.unconfirmed` ends a run without a confirmed goal as unverified. A lost issue creation is looked up by its marker
  (`TrackerDeps.find`), never sent twice. It never undoes the person's Pause or Stop, and never grants a permission: in Full auto what still asks is refused,
  the other modes keep asking. An exception it accepts names what is not proven. `watchSilence` stops a turn with no sign of life, on both drivers.
  A refusal that would come out the same every time is not repaired by retrying: work a worktree refuses goes to the lead in the project folder (`leadTakes`).
  Only a goal that asks Mango to deliver (issues, branches, PRs, a push, required checks) makes a run `managed`; "do not push" or "do not commit" does not.
  Asked for on the way, it marks what was already worked on `Phase.undelivered`: that joins the branch made at the next review (`adopt`).
  Prove changes with `tests/runUnattended.test.ts` and `tests/runNeverPauses.test.ts` (`SEEDS=4000` for a long random run).
- In a run with a team, a reviewer's strictness (`Persona.strictness`, `STRICTNESS_LEVELS`) changes behaviour, not only wording: which of its findings force a fix round
  (`blocksAt`). Review rounds still cap it. With `settings.freshPhases` a persona starts a new conversation with its first job of each phase
  (`o.talks`, `startsFresh`), so a long run neither fills a context window nor re-reads the whole run each turn: every job's prompt must give a
  persona that remembers nothing what it needs (the plan, what finished phases built, deferred findings), and stay short.
- Planning on GitHub (`Orchestration.tracker`, `utils/orchestrationTracker.ts`, `gh_issue_*`), for runs with a team set up that way. Mango
  writes the plan as issues (one per phase, one for the run) and keeps them current; the agents never do. The record stays the source of what
  happens next, and every write is idempotent from it (`phase.issue`, `tracker.issue`). A phase's issue is read back before the phase starts:
  that is text from GitHub entering an agent that may run in Full auto, so only comments by people with write access (`OWNER`, `MEMBER`,
  `COLLABORATOR`) without Mango's marker are taken, capped, and given to the lead as people's notes, never as Mango's instructions. Failing to
  write the plan pauses the run (an unattended one tries again); a failed comment or close is kept in `tracker.problem` and tried again. Text reaches `gh` on stdin.
- The person's messages to a run's team (`Orchestration.messages`, `addMessage`, `stores/orchestrator.ts` `sendMessage`): kept in the record,
  so a waiting one is a job like any other (`nextJob` gives `steer` before anything new starts, after the turns in flight) and the lead
  may revise only what is not done (`applySteer`: the phase under way stays first; on GitHub a changed issue is rewritten before it is
  read again, `issueStale`, and a dropped one closed as not planned). A goal message replaces the goal. Steer now also hands it to the
  lead's turn under way (`threads.steerTurn`, never the chat's queue, which would run a turn outside the engine). Later prompts carry
  the latest messages (`messageLines`), capped. A run its environment's coordinator drives gets them through `<runId>.inbox/`
  (`coordinator_message`, the text on stdin), which the coordinator reads with its control file.
- A remote project's runs of both kinds are mirrored into its environment like its chats (`runs/` beside `chats/`, `utils/sharedRuns.ts`): the envelope names the
  computer driving a run, a run driven elsewhere is shown and never driven, edited or saved here, and one whose driver has been silent for ten
  minutes loads paused so Resume takes it over. Every record is read through `normalizeOrchestration` (a team) or `slices/record.ts`.
- The coordinator (`app/coordinator/`, `coordinator.rs`; for a run with a team `settings.where: 'environment'`): a remote project's run is driven inside its
  environment, so it goes on with Mango closed. It is one more computer in the sync above, not a second design: the same `drive`,
  prompts and adapters, built into one Node script with no dependencies, writing the run and its team's chats straight into the shared folders
  in the formats and with the revision rules of `chats_remote.rs` (keep `coordinator/shared.ts` in step with those scripts, and
  `coordinator/turn.ts` in step with `runAgentTurn`'s `emit` and the phone's `createTurn`: each names the other two). Its driver in the envelope
  is `environment`. A run there is Full auto only (nobody answers an approval; questions are dismissed), needs Node 20 and the team's CLIs in
  the environment (`coordinator_check`), plans on GitHub through `gh` signed in there, and has no browser tools, `mango-agents` or user MCP
  servers (it has `mango-screen`). While it drives, no desktop or phone writes the run or its team's chats (`chatReadOnly`); Pause and Stop are a control file any
  computer can write; a coordinator that went away (`.alive` stale) leaves the run paused, and every Start or Resume starts a new process, which
  is also how it gets provider keys again. One coordinator per run (`<runId>.owner`), and while it is alive the environment refuses
  every desktop's save of the run (`RUN_PUT`, `busy`); a run's saves take its lock and keep checkpoints (`<id>.history/`). Runs never go
  backwards: a desktop never sends a copy it only shows (`putDecision`) or one lacking the newest event of the copy there (`historyTip`),
  saves copies driven elsewhere locally as read, and the coordinator refuses a copy lacking its own last tip (`<id>.tip`), putting the
  newest checkpoint holding it back (`tests/runRegression.test.ts`). Every exit path saves a truthful status. The built script is committed
  (`tests/coordinatorBuild.test.ts` fails when a source it bundles changed: run `pnpm coordinator:build`, and rebuild the desktop, which embeds
  it). Prove changes with `tests/coordinator.test.ts` and, for real, the built script as a plain process with `HOME` and `--dir` pointed at
  scratch folders outside this repo and a tiny goal.
- Calling another agent (`utils/callAgent.ts`, `threads.callAgent`, `stores/agentCalls.ts`, `agents_mcp.rs`): a called chat (`Thread.callOf`) is an ordinary
  chat of the other agent in the caller's folder, listed under its caller; called chats never call on (no chains). The person asks with `/ask`; the
  exchange reaches the caller's own agent once, ahead of its next message (`Thread.carry`). The agent asks through `mango-agents`, which is off until the
  user turns it on (Settings > Agents: it spends the other agent's account), for top-level chats only; a remote run reaches it through the same
  reverse forward as the browser tools (`browser_remote::agent_port`). That server binds 127.0.0.1 with a secret
  URL per chat like the browser's (`mcp_http.rs`); a call is an event the window holding the chat answers, the agent and model are checked there against
  what can run, and nothing from a call reaches a command line. Requests are held under each CLI's own limit and collected with `wait_agent`.
- The browser preview has no backend to run CLIs; it simulates replies and labels them "Simulated".

### The mobile app (`mobile/`)
- It is one more computer opening a remote environment: it runs the same commands inside the instance as the
  desktop (ported in `mobile/src/remote/`) and syncs chats through the same files (`chats_remote.rs`). Change one
  side's scripts, chat JSON or revision rules and the other must follow; the desktop's `app/agents/` adapters and
  `app/types/chat.ts` are shared with it directly (`~/…`), so keep them free of Vue, Pinia and Tauri.
- The phone speaks SSH itself (`mobile/modules/mango-ssh`, SwiftNIO SSH; sshj on Android): Ed25519 keys stay in the Keychain
  (on Android sealed by the Keystore), every connection pins the host key. Values from the UI, a link or a chat file reach the remote shell only through
  `quote` (`mobile/src/remote/shell.ts`), after the same validators as `envs/mod.rs`.

### Interface languages
- New text in a translated component goes into `app/i18n/messages/` in every language and is read with `t()` inside the
  template or a `computed`, so it follows a change of language. Mango's own words only: never agent, git or terminal output.

### State
- Chat statuses are defined in `types/chat.ts` (`ThreadStatus`, `displayStatus`): Idle, Working, Settled,
  Archived, plus "Needs you" and "Failed" which only a run can set. While a run is active it owns the status.
- Chats and their layout persist to a SQLite file in the app data folder (`chats.rs`, `utils/chatHistory.ts`):
  one row per chat holding its JSON, saved debounced and incrementally. `persist(id)` marks one chat changed,
  `persist()` compares them all (and is the only way deletions reach the database), `persistLayout()` is tabs and
  panes only; mutate a chat without one of them and the change is not saved. The history is hundreds of MB: it is read by id in small
  batches (`utils/chatLoad.ts`), never in one reply, and a main window starting alone shows its open chats while the others are still
  being read (`threads.loading`). Whatever acts on a chat *not* being in `threads.threads` awaits `threads.whenLoaded()` first. A remote project's chats are also mirrored
  into its environment (`utils/remoteChats.ts`, fed by what `chatHistory.ts` saves), stored with `env://@` in place of
  this computer's server id; a chat read from there must stay inside that environment (`parseShared`). Prefs persist to localStorage
  (`workspace.ts`). Loading must tolerate data written by older builds (`normalizeLoaded`).
- Files save themselves (`utils/autoSave.ts`, `stores/files.ts`): whatever changes project files from outside the editor runs in
  `files.aroundChange`, and whatever only reads them in `aroundRead` or after `saveAll`, so a save can neither be missed nor undo
  it. Saves keep `expectedHash`, and `expectedModifiedMs` for where there is no hash. An open model is reloaded with `reloadDocument`, never `setValue`.
- Git is slow and external: all git state goes through `stores/git.ts`, which refreshes after every action.
- A chat may work in its own linked git worktree (`Thread.worktree`, `utils/worktrees.ts`). "New chat in a worktree"
  makes a chat with `awaitingWorktree` set: it runs nowhere until its first send, which adds the worktree on a branch
  named from that message (`threads._addWorktreeFor`) before the agent starts. Anything that acts on
  "the folder the user is looking at" (Changes, Files, branch, new terminal) uses `threads.workdir`, not
  `activeProjectPath`; the agent runs in `threads.workdirFor(id)`. Tabs opened from a worktree carry its folder and
  belong to the chat's project through `threads.ownerOf`.

### Git safety in the backend
- Ref names from the UI go through `safe_ref` before reaching git. File names are literal
  (`GIT_LITERAL_PATHSPECS=1`). `GIT_TERMINAL_PROMPT=0` so nothing waits on a prompt nobody sees.
- Discard and delete destroy work: the UI asks first (two-step confirm), and the backend refuses unsafe cases.
- Unity VCS (`plastic/`): branch names go through `safe_branch`; `cm` never gets a prompt (`--noinput`,
  `PLASTICEDITOR` removed). Read structured output with `--xml --encoding=utf-8`: plain `cm` output is in the
  console code page and mangles non-ASCII names. Prove changes with the ignored `plastic::tests::real_cm` test
  against a throwaway workspace (`MANGO_CM_WORKSPACE`), never a real one.
- Lore (`lore/`): branch names go through `lore::safe_branch`, paths through `clean_rel`, and every argument
  after `--`. Every call gets `-P --non-interactive`. Lore prints text only and is pre-1.0: `parse.rs` ignores
  lines it does not know and never panics; record the version its fixtures came from. Prove changes with the
  ignored `lore::tests::real_lore` test (`MANGO_LORE_SERVER`, `MANGO_LORE_BIN`) against a scratch server and HOME.

## Design: use the impeccable skill

All UI work goes through the **impeccable** design skill, vendored at `.claude/skills/impeccable/`
(its reviewer and documenter agents are in `.claude/agents/`).

1. Before UI work, run `.claude/skills/impeccable/scripts/impeccable context` from the repo root. It loads
   `PRODUCT.md`, `DESIGN.md` and the surface brief (`.impeccable/surfaces/`).
2. Read `.claude/skills/impeccable/reference/craft-floor.md` immediately before editing UI, and
   `reference/operate.md` for app screens. Mango is an **Operate** surface: precision and restraint.
3. Build with the tokens in `app/assets/css/tokens.css` only. Named rules from `DESIGN.md` that matter most:
   - `--accent` is a fill (with `--accent-fg` on it); accent-coloured text and icons use `--accent-ink`.
   - Status colours have a mark grade (`--ripe-*`) and a text grade (`--ripe-*-fg`).
   - One sheet on the ground: panels share it, split by hairlines, no cards in cards; shadows only on floating layers.
   - Edges: in a panel boxes start at 8px, icons and headings at 16, text beside an icon at 40, each tree level 16 further.
   - Fields, toggles, selects and buttons are the shared controls in `components/ui/`, never a raw `<input>` or `<select>` of a view's own.
   - Two weights (400 and `var(--strong)`), the type sizes of `tokens.css`, and check marks at the end of a menu row.
   - Monospace is for code, paths, branches and the terminal only.
   - Thread status is shown with the ripeness dot (`ui/RipenessDot.vue`): colour plus fill level.
4. Bans from the craft floor: no kicker/eyebrow labels over headings, no gradient text, no side-stripe
   borders, no emoji as icons (use `lucide-vue-next`), no same-size icon cards as page structure, no glass.
5. After the change, run `node --test tests/design.test.ts` (it reads every component for raw controls, colours, sizes, weights and corners; an exception
   goes into its `ALLOWED` list with a reason) and `.claude/skills/impeccable/scripts/impeccable detect --json app`, and fix what they find.
6. Look at the result in both themes (`<html data-theme="dark|light">`) at 1440x900 and at the minimum
   window size, 960x600.
7. For a new surface or a larger redesign, finish with the `impeccable-finish-reviewer` agent, and update
   `DESIGN.md` through the `impeccable-documenter` agent when the system itself changed.

The project owner prefers building over choosing: **skip impeccable's mockup / direction-choice rounds**
unless asked for them. Ask at most one short batch of product questions, then build.

## Verifying a change

- **Always:** typecheck, `pnpm test`, `cargo test`, `cargo build` with no new warnings, and the Windows `cargo check`.
- **UI:** run `pnpm dev` and look at it. The mock backend supplies projects, a git repository and simulated
  agents; "Load demo threads" in the command palette (Ctrl+K) fills the sidebar. Pinia stores are reachable
  for scripted checks: `document.querySelector('#__nuxt').__vue_app__.config.globalProperties.$pinia._s`.
- **Native behaviour** (PTY, real agents, real git): build the debug binary and run it against the dev
  server, on a private display if needed (`xvfb-run`), with `XDG_DATA_HOME` pointed at a scratch folder so
  test projects do not land in the real app data.
- Say what was and was not tested. Windows builds here are cross-compiled and have not been run on Windows; macOS
  builds come from CI only and have not been run here. macOS window settings live in `src-tauri/tauri.macos.conf.json`
  (merged over `tauri.conf.json`: keep its window entry in step), and the titlebar leaves room for the traffic lights.

## Housekeeping

- Never `pkill -f "nuxt dev"`: it kills other dev servers (and the shell running it). Kill by PID.
- Do not edit generated or vendored files: `.nuxt/`, `.output/`, `src-tauri/gen/`, `src-tauri/icons/`,
  `.claude/skills/impeccable/`.
- **Always use Conventional Commits prefixes**, for everything that carries a title: commit messages, pull
  request titles, issue titles, release names and branch names (`feat/…`, `fix/…`). Types: `feat`, `fix`, `docs`,
  `style`, `refactor`, `perf`, `test`, `build`, `ci`, `chore`, `revert`; optional scope such as `feat(git): …`; `!`
  after the type (or a `BREAKING CHANGE:` footer) for breaking changes. Write the subject in the imperative, lower
  case, no trailing period. One logical change per commit.
- Keep the docs in step with user-visible changes: the detail goes in `docs/guide/features.md` (and the guide page it
  belongs to, shortcuts in `docs/guide/shortcuts.md`). `README.md` stays short: touch it only when a headline feature,
  the install or the development commands change.
- `docs/changelog.md` writes itself: `pnpm bump` turns the `feat`/`fix`/`perf` commits since the last tag (not `mobile`-scoped ones) into the new version's section, so commit subjects must read well to a user. Hand-written bullets under `## Unreleased` are kept and come first.

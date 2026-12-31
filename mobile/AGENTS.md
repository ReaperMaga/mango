# AGENTS.md (mobile)

Mango's phone app for iOS and Android: Expo SDK 58, React Native 0.88, expo-router, TypeScript. Read the root `AGENTS.md` first; its
rules (remote environments, agents, git safety, design, Conventional Commits) apply here too.

## What it is

The phone is one more computer opening a Mango remote environment. It joins one from a share link
(`mango://join/…`, scanned as a QR code) or reaches a server the user added (the phone's key in its
`authorized_keys`), then lists projects, reads, continues and starts chats, reviews, commits and pushes changes, starts and follows Orchestrator runs,
and opens a project's files, terminal, web previews, builds and releases.
Every action is a command over SSH, the same one the desktop runs. Nothing of Mango's runs on the server but the coordinator of an
Orchestrator run (`coordinator.rs`), which the phone starts as the desktop does.

## Commands

```bash
pnpm install
pnpm web          # the UI in a browser at :8081 with the in-memory mock backend (simulated replies, labelled so)
pnpm ios          # expo run:ios: prebuild + development build on the simulator or a device (Xcode 16.3+)
pnpm typecheck    # tsc --noEmit (must be clean)
pnpm test         # vitest (must pass)
pnpm schemes      # after a change of the desktop's tokens.css: the color schemes again (`pnpm schemes:check` must pass, CI runs it)
pnpm screens      # every screen of a running preview as a 390x844 picture plus report.json (see Verifying a change)
CI=1 npx expo export --platform ios --output-dir /tmp/mango-ios   # proves the Hermes bundle builds without Xcode
npx eas-cli@latest build --profile development --platform ios     # a development build in the cloud (eas.json)
pnpm android      # expo run:android: prebuild + debug build on an emulator or a device (JDK 17, Android SDK)
CI=1 npx expo prebuild --platform android --no-install            # generates android/ (git-ignored; delete it after)
cd android && ./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a,armeabi-v7a   # release APK; debug-signed unless MANGO_ANDROID_KEYSTORE etc. are set
```

TestFlight builds come from `.github/workflows/mobile.yml` (a `mobile-vX.Y.Z` tag matching `expo.version` in `app.json`,
or a manual run); see `docs/development/mobile-release.md`. The same tag builds the Android APK in
`.github/workflows/mobile-android.yml` (Gradle on the runner, no EAS) and attaches it to the GitHub release `mobile-vX.Y.Z`,
never marked Latest (the desktop's updater reads the Latest release). `plugins/withReleaseSigning.js` signs the release build
with the upload keystore (`MANGO_ANDROID_*`, else the debug key) and sets `versionCode` from `expo.version`
(major * 1000000 + minor * 1000 + patch): never lower the version, and never lose the keystore (installs could not update).

`npx expo install <pkg>` to add a dependency (it picks the SDK-compatible version). pnpm runs with
`node-linker=hoisted` (`.npmrc`), as Expo needs.

## Layout

```
modules/mango-ssh/   local Expo module: SSH in Swift (SwiftNIO SSH via spm_dependency), keys in the Keychain; Android: the same in Kotlin
                     (sshj + BouncyCastle, keys sealed by an Android Keystore key in no_backup; connects on Android 8.0+, R8 rules in proguard-rules.pro)
locales/             en, de, ru.json: what iOS asks when Mango needs the camera, photos, microphone or speech recognition (`expo.locales` in app.json)
patches/             pnpm patches of dependencies (react-native-tcp-socket)
src/ssh/             types.ts (the contract), native.ts (wrapper), mock.ts, index.ts (`ssh`)
src/remote/          the environment: auth.ts (agent sign-in status: the desktop's `auth.rs`, read-only), shell.ts (quoting, command lines, validators: ports of envs/ssh.rs and envs/mod.rs),
                     shareLink.ts (envs/token.rs, join.rs), git.ts, sshBackend.ts (chats_remote.rs, git.rs, agent_proc.rs),
                     agentRun.ts (a run that reattaches after a dropped connection),
                     slices.ts (runs of slices: reading them and what the person does; while a coordinator has a run the phone only writes to its inbox), teams.ts (runs with a team: what the phone reads, sends and saves; `writable` says which runs it may change at all) + coordinatorCheck.ts (Node, CLIs and gh
                     before a start: `CHECK` of coordinator.rs byte for byte),
                     github.ts + releases.ts (gh inside the environment: pull requests, jobs, releases; ports of github.rs, releases.rs),
                     gitlab.ts + gitlabItems.ts + gitlabReleases.ts (glab inside the environment: forge detection, merge requests, CI job traces,
                     releases and pipelines; ports of gitlab.rs, gitlab_items.rs, gitlab_releases.rs), forge.ts (links on either forge),
                     mockGitlab.ts (the preview's `scratch` project is on gitlab.com); `state/forges.ts`: each project's forge, for words and `/create-pr`
                     mockBackend.ts (its releases are the desktop preview's story, `~/composables/mockReleases`), mockStates.ts (the preview's `?mock=slow|empty|fail`, and `none`: no environment yet),
                     mockRuns.ts (simulated runs with a team, `?runs=<state>[,…]` or `all`: plan, approval, work, review, question, signoff, paused, failed, notmet, done, elsewhere, legacy),
                     mockSlices.ts (runs of slices, `?slices=<state>[,…]` or `all`; `replanned` is a plan changed after the person's words, `live` is planned as the page opens and built by the desktop's own engine),
                     chatSync*.ts (app/utils/remoteChats.ts), index.ts (`backend`)
                     sessions.ts + workspace.ts: the terminal, the tunnel behind Browser and the Files tool (Python 3 in the environment); agents' installers and sign-in
                     components.ts: Node.js, Java, gh and glab in an owner's instance, with the desktop's scripts (`scripts/components.cjs` reads them out of recipes.rs)
                     gitBatch/: several git commands in one round trip (`backend.gitBatch`): check.ts and refs.ts check every command and name first, as git.rs does; changes.ts (stage, discard,
                     commit), branches.ts (branches, merge, rebase, delete), operation.ts (what stopped half way: `STATE` of git/operation.rs byte for byte; sides, abort, continue) and
                     graph.ts (the log) port the rest of git.rs and are proven on real repositories. The preview answers the same commands: *Preview.ts, all on the one history of
                     previewHistory.ts, so what one screen does the others show (`shop-api` has branches with a story, `?git=merge|rebase` stops it half way)
                     mangoCloud.ts (a Mango Cloud's API as the phone uses it: the device sign-in, who is signed in, the list of environments, `access`; the desktop's
                     `src-tauri/src/mango_cloud.rs`), serverEnvs.ts (its list beside this phone's environments, on the desktop's `~/utils/serverEnvs`; which host key is pinned),
                     mockServer.ts (the preview's server: `?server=admin|member|out|waiting`; an address starting with `denied.`, `expired.` or `down.` ends that way)
src/attachments/     picking (Photos, camera, Files), previews, pictures fitted for the model, upload into the
                     environment (`~/.local/share/mango/attachments/<id>/`); input.ts: what a run gets (pure)
src/voice/           dictation: transcript.ts (merging, locales, messages: pure), engine.native.ts (the system's recognizer via
                     expo-speech-recognition, on-device required where offered; Android: where the language is downloaded), engine.ts (Web Speech API or simulated), useDictation
src/notify/          notifications: index.ts (when and what; the desktop's wording from `~/utils/notifications`), kind.ts (pure),
                     system.native.ts (expo-notifications, local only; Android: two channels, with and without sound), system.ts (web: shows nothing), taps*.ts (a tap opens its chat)
src/agents/          run.ts + turn.ts (app/agents/index.ts: drives the desktop's own adapters), simulated.ts (fake CLI for web),
                     usage.ts (plan limits through the adapters' `readUsage`), commands.ts
src/state/           envs.ts, threads.ts, network.ts, prefs.ts (zustand), prefsModel.ts (Settings choices, pure),
                     chatHistory.ts + chatFiles*.ts (the phone's working copy of chats)
                     server.ts (Settings > Mango Cloud: connecting, what the account sees, taking an environment, leaving) + secrets*.ts (its token, native: expo-secure-store)
                     links.ts, releases.ts, teamRuns.ts, sliceRuns.ts: linked pull requests, a project's releases and its runs of either kind, as last read; undo.ts (the bar's offer)
                     commitDrafts.ts (commit messages per folder, over a restart), folderBusy.ts (nothing changes a folder while a chat works in it)
                     `threads.elsewhere`: a run another computer has going, read from the copy it saved (loading turns `running` into Working, so it is
                     noted in `_adoptRemote` before that; never saved). `screens/livePoll.ts` + `useLiveChats.ts`: an open chat / project list syncs its env every 4 / 8 s
src/plugins/         catalog.ts (the bundled plugins, each off until switched on) and mission-control/ (the board, its review and its tools)
src/device.ts        how Mango names the device it runs on (an iPhone or a phone), as whole sentences
src/theme/           tokens.ts + schemes.generated.ts (every colour scheme of app/assets/css/tokens.css, dark and light: generated
                     by scripts/schemes.ts, do not edit), look.ts (Settings > Appearance as data), fonts.ts + fontAssets.ts,
                     ThemeProvider (the `Theme` a component reads: colours, fonts, sizes, radii, all per look)
src/i18n/            Mango's words in English, German and Russian: index.ts (`useT()` in components, `t()` elsewhere, `formatLocale()` for dates and
                     numbers), translate.ts (keys; plain Node), ofText.ts (finds Mango's English messages again), messages/desktop.ts (the parts of
                     `~/i18n/messages` the phone shares), messages/<area>.ts (the phone's own, `key: [en, de, ru]`, read as `m.<area>.key`;
                     problems*.ts: errors and results; problemsRun.ts: what the desktop's engine and coordinator write into a run), system*.ts (the phone's languages);
                     `lookup`: the same words for the desktop's shared factories (`chatTextRules`, `timeTexts`, `usageWords`)
plugins/             withReleaseSigning.js: config plugin, Android release signing and versionCode (see Commands)
scripts/             schemes.ts + oklch.ts: tokens.css -> schemes.generated.ts (`pnpm schemes`, `pnpm schemes:check`); screens.ts: every screen's web-preview picture (`pnpm screens`)
src/whatsNew.ts     the phone's own release notes in every language (`RELEASES`, hand-written, one entry per `expo.version`; `UNRELEASED` waits for the next one): Settings > About and Home's card after an update (`screens/WhatsNew.tsx`)
src/ui/              the one set of controls, after the desktop's `components/ui/` and `parts.css`; metrics.ts has its edges and heights
src/chat/            chat components (presentational), each naming the desktop component it follows. LinkPicker.tsx + linkRows.ts (pure): what is linked to a chat and
                     the project's open ones; runState.ts: a workflow run's, job's or release's state as a dot and a word. segments.ts: what a reply folds to one line;
                     ChatMissing.tsx + missing.ts: a chat this phone does not have; ComposerRow.tsx: the composer's box and the rows above its input (ChatWorking, ChatQueue, ChatReplyTo, ChatAnswer);
                     RunSheet.tsx: model, effort, context and mode; texts.ts + time.ts: texts a chat file keeps in English, in the phone's language;
                     rowText.ts: a chat row's second line
src/run/             an Orchestrator run with a team, the earlier kind (`app/team.tsx`; nobody can start one, those that exist go on): RunPage.tsx (Graph, Timeline, Results, find), RunDock.tsx + dock/ (the one box: state, questions, messages, Pause),
                     StepPage.tsx + step/, TeamPage.tsx, RunList.tsx, RunMenu.tsx + menu/ (goal, settings), data.ts (a read run as the parts get it: `useRunData`), view.ts (what is
                     open), problem.ts + saidRun.ts (a run's notes, questions and events in the phone's language: `data.run` is that copy, to show;
                     `data.team` is the record, for everything that acts or saves). What a run says and how it changes is the desktop's: `~/utils/run{Words,Dock,Draft,Notes,StepDetail,Timeline,Results,Steps,Find}`; never copy it
src/slices/          a run of slices (`run.format === 3`; the same routes choose by kind): SlicePage.tsx + SliceList.tsx, SliceStepPage.tsx + StepMenu.tsx (one slice, a check, the whole run, what happened),
                     SliceDock.tsx + SliceQuestion.tsx (the one box, and what it asks), SliceSheets.tsx (what floats over them), useSliceView.ts (what all of them share, and what a button does),
                     page.ts (what is being written, kept while the app is open), box.ts (whom that is for: no question that comes up takes it), useRules.tsx + reviewRules.ts (the project's `REVIEW.md` in its environment), line.ts (a run in a list),
                     sync.ts (reading both kinds, and what the person does, shown at once), fold.ts (a long text's first lines), settle.ts (no press on a button that just changed),
                     branch.ts (whose branch a pull request needs), setup/ (a new goal). What it says, what it asks and which step is next come from the
                     desktop's `~/slices/view`, `~/slices/questions` and `~/slices/words`: never work that out here a second time. `src/remote/slices.ts` has the rules of the environment. The preview's `?slices=` shows every state
src/runSetup/        what a run of the earlier kind still needs of its setup: the rows of its settings (RunSettingsRows, PersonaForm), RunPicker (agent and model, also for a new
                     goal), draft.ts (a draft somebody left on this phone hands its goal to a new one)
src/dev/             the gallery: every control in every state, at /dev/gallery (`?part=lists|controls|messages|chat`, `?scheme=dark|light`, `?sheet=sheet|select|form|confirm`)
src/app/             routes (expo-router); settings/ is one screen per category (SettingsPage: tab strip + page)
src/screens/         shared screen code and the app lifecycle; ProjectTree.tsx + projectRows.ts (pure): Home's folders with their run and chats;
                     NeedsYou.tsx: how much waits for the person, over them; ThreadSections.tsx: chats by status (a project's page, Home by status, search);
                     ChatListRows.tsx: the rows both are made of; settings/ holds the category list, the tab strip and what the pages are made of (AgentPage, ModelDefaults, CommandRules);
                     tools/: a project's tools (Files, the editor, Browser, Actions, Git) shown by app/workspace.tsx; envNext.ts (pure): the one thing to do next for an
                     environment, drawn by EnvActions.tsx; changes/ (folder.ts: what a folder's git says and every action in its turn), branches/ and history/ are the desktop's Changes
                     window, branch popup and Git log; MergeBanner.tsx + ConflictSheet.tsx: a stopped merge and its files, in Changes and Branches;
                     ActionDock.tsx: what an action said, at the foot of its screen (never in a list's header, which scrolls away); useForge.ts: a project's forge, for "Merge request" and "Pipelines" on GitLab
```

`~/…` imports resolve to the desktop's `../app/…` (tsconfig `paths`, `metro.config.js`, `vitest.config.mts`): the
agent adapters and chat types are shared, not copied. Only import types and plain TypeScript from there.

## Rules

- **Stay compatible with the desktop.** Chat JSON, the files under `~/.local/share/mango/chats`, revisions and
  `env://@` paths, command lines and scripts are ports of the desktop's; when one side changes, change the other.
- **Security** as on the desktop: host keys are always pinned (share links carry them; a server's is confirmed by
  its fingerprint once); private keys never leave the native side; every value from the UI, a link or a chat file
  passes a validator and reaches the shell only through `quote`; agent output is untrusted (`ChatMarkdown` renders no
  HTML, opens only http(s) links and never fetches a picture from the web; a reply's `![alt](path)` is read only from a
  file inside the environment through `backend.chatImage`, the desktop's `chat_image` script, and shown only when its
  bytes are a raster image: `src/remote/images.ts`, `src/chat/ChatPicture.tsx`).
- **Mango Cloud** (`docs/development/mango-cloud.md`, "The phone"): the token lives in `state/secrets.native.ts` only (Keychain or Keystore, this device,
  while unlocked), never in a store that is saved, a log or an error. https only; http to the loopback address in development builds. Each sign-in makes one
  Ed25519 key in `mango-ssh` (`server-…`) that every environment taken from the server uses, and leaving deletes both. An environment is added only with
  an Ed25519 host key from `access` to pin. The phone reads the server's list and never writes it: what the server no longer has is named, not deleted.
  Polling stops in the background, because the server gives the token out once. After a change here, run the live test against a built server:
  `MANGO_CLOUD=<path>/server/target/debug/mango-cloud pnpm test src/state/serverLive.test.ts`.
- **iOS kills sockets in the background, and networks come and go.** The lifecycle (`src/screens/lifecycle.ts`) flushes
  chats on the way out; on the way back, and whenever the network returns or changes interface (expo-network,
  `useNetworkWatch`, `screens/connectivity.ts`), it catches up: drops every connection (`backend.reset`), reattaches runs
  (`backend.reconnectNow`), checks envs, pulls and pushes chats. A remote agent run outlives a dropped connection
  (`RUN_SCRIPT` in `sshBackend.ts`, the desktop's text byte for byte; client side `src/remote/agentRun.ts`): the chat stays
  Working and says "Reconnecting to …" until it is attached again from the byte offsets of the lines it had. It ends
  only on the script's end marker, when the run is gone, when the user stops it, or when the start never reached the
  environment. The native module reports each line's byte size (`LineInfo`) so the offsets are exact.
- **A chat's turn needs no phone.** It runs in the environment under the chat runner (`~/chatRunner/`, see "Remote chats run by
  themselves" in the root `AGENTS.md`): `src/remote/chatRuns.ts` + `chatRunsOf` in `sshBackend.ts` (the desktop's `chat_runs.rs`),
  `src/agents/chatRun.ts` (this phone's id, stops still owed), `follows` / `resumeAgentTurn` in `src/agents/run.ts`, `resumeRuns` in
  `src/state/threads.ts`. The scripts and the built runner are embedded by `metro.config.js` (`.expo/chat-run.js`). Prove changes
  with `src/agents/chatRun.test.ts`.
- **Design:** tokens only (`src/theme/tokens.ts`, kept in step with `tokens.css`), the impeccable process from the
  root `AGENTS.md`, iOS idioms (44pt targets, safe areas, sheets, back swipe). Check both themes.
  Colours, fonts, sizes and radii come from the theme (`t.colors`, `t.fonts`, `t.fontSize`, `t.type`, `t.radius`), never
  from constants, because Settings > Appearance changes them: spread a font face (`...t.fonts.strong`), do not name a
  family. Change `tokens.css`, then run `pnpm schemes` (`pnpm schemes:check` must pass: a test also pins the Mango palette).
  A translucent color outside sRGB is resolved as it looks on its scheme's sheet (`translucent` in `scripts/oklch.ts`): on
  other grounds of the theme it is a step or two off what a browser paints.
- **The kit** (`src/ui`) is `DESIGN.md` at a finger's size, and `src/design.test.ts` keeps it: raw controls, colors, sizes,
  weights, corners, spacing and colored or off-size icons of a screen's own fail. An exception goes into its `ALLOWED` list with a reason.
  - Home stands on the ground (`ScreenScroll ground="app"`), every other screen on the sheet, sheets and modals are raised.
  - `ScreenScroll` keeps the field being typed in above the keyboard by itself: never put it inside a `KeyboardAvoidingView`, which would make the room twice.
  - Groups are flat rows under a heading, parted by a hairline (`ListSection`, `ListRow`, `ToggleRow`): no box around them.
  - Edges (`edge`): pressed fills start at 8, icons, headings and boxes at 16, text after an icon at 44, each tree level 16
    further. What ends a row ends 16 from the other side. Rows and controls are 44pt high, a row with a second line 60.
  - Type: `headline` 22/28 (a title), `chat` 16/24 (reading), `bodySm` 15/22 (rows, fields, buttons), `label` the same in strong,
    `caption` 13/18 (second lines, ages), `code` and `mono`. Two weights; strong is the Medium face. Corners 4, 6, 10.
  - A row that is off says why in its second line: `ListRow` dims the rest of it and leaves that line readable.
  - Icons are Lucide at `icon.size` and `icon.stroke`, gray, a destructive row's too. Color is the accent on the next step, or a
    status: a dot and a word (`Status`), never a colored icon.
  - A question ("Delete this chat?") takes the place of a sheet's rows (`ConfirmBox`), never a box among them. The button that
    then does it is `danger-solid`; `danger` is the one that asks.
- **Words:** new text goes into `src/i18n/messages/` in all three languages and is read with `useT()`; use the desktop's key where
  it has one. Never for chat, agent, git or terminal output. Mango's own notices stay English
  in a chat's file, as the desktop writes them, and are translated where they show (`src/chat/texts.ts`). What the code
  already knows by its English (an error, a question Mango wrote into a run) is found again with `keyOfText` or, with values
  and nested messages, `sayText` (`inside` for an error in a sentence) in `src/i18n/ofText.ts`; Mango's own errors and results
  live in `src/i18n/messages/problems*.ts` and are thrown in English for `messageOf` (`screens/names.ts`) or `problemText` (`run/problem.ts`) to show where they are read.
  A store keeps an error as it was thrown (`src/state/`, `usePlanUsage`, `AgentPlaces`, `changes/folder.ts`) and the screen translates it with
  `sayText`, so it follows a change of language. What is saved for later (a tag, a filter) is a key or the English, never the word on the screen.
  - `src/i18n/ofText.test.ts` reads the sentences Mango writes out of the sources and fails on one that is not found again: a new error needs its row in `problems*.ts`.
  - `src/literals.test.ts` fails on words written straight into a screen. What is no text of Mango's goes into its `ALLOWED` list with a reason.
  - The iOS permission texts live in `locales/*.json`. The English ones equal the plugins' texts in `app.json`; the same test keeps them in step.
- Never create or edit `ios/` or `android/` by hand (Continuous Native Generation): configure through `app.json`,
  config plugins and the module's podspec.
- Expo changes every SDK: read the versioned docs (https://docs.expo.dev/versions/v58.0.0/,
  https://docs.expo.dev/llms.txt) rather than memory before touching an Expo or React Native API.

## Verifying a change

Typecheck and tests always; the web preview for UI (both themes, a 390x844 viewport, and `?mock=slow`, `empty`, `fail` and `none` on the address for the
states in between). `pnpm screens` takes them all: start `pnpm web` first, then `pnpm screens --url <address>`, with `--only <screen>`,
`--scheme dark|light`, `--locale en|de|ru`, `--text large`, `--size 320x568` for a small phone. Its `report.json` lists errors, clipped and shortened text, small targets and untranslated words, and
`--check` only compares its list with the routes. It needs Chromium and playwright-core (`MANGO_CHROMIUM`, `MANGO_PLAYWRIGHT`). A new route
gets an entry in `SCREENS` (`src/dev/screens.test.ts` checks it). Native behaviour (SSH, camera,
Keychain, deep links, backgrounding) needs a development build on a simulator or iPhone, against a throwaway
environment. Say what was and was not run on iOS.

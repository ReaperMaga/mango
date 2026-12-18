import type { Thread } from '~/types/chat'

/** Synthetic demo threads (clearly mock content) for exploring the UI. */
export function demoThreads(projectPath: string): Thread[] {
  const now = Date.now()
  const min = 60_000
  const base = { projectPath, seen: true, mode: 'ask' as const, simulated: true }
  const id = (n: string) => `demo-${n}-${Math.random().toString(36).slice(2, 6)}`

  // The CI chat: commands with their own descriptions and a `cd` into the project, a created pull request.
  const repo = `you/${projectPath.split(/[\\/]/).filter(Boolean).pop() ?? 'project'}`
  const pr = `https://github.com/${repo}/pull/178`
  const ciReply = [
    'The frontend jobs pass. The Linux test build fails at link time:',
    '',
    '```',
    'rust-lld: error: unable to find library -lwebkit2gtk-4.1',
    'rust-lld: error: unable to find library -lgtk-3',
    '```',
    '',
    'None of the GTK/WebKit dev packages are installed. **Why:** the apt package cache (`awalsh128/cache-apt-pkgs-action`) saved an empty entry, and every run since restores it.',
    '',
    '**Fix (not done yet):**',
    '',
    '1. Delete the empty entry: `gh cache delete 12023785104`.',
    '2. Make it hard to break again: in `.github/workflows/ci.yml`, after the cache step, check `pkg-config --exists webkit2gtk-4.1` and install the packages when it fails.',
    '',
    'Should I do both and push the workflow change as a `ci:` commit?',
  ].join('\n')

  return [
    {
      ...base,
      id: id('ci-ask'),
      title: 'Why does the Linux build fail?',
      agent: 'claude',
      model: 'fable',
      effort: 'high',
      status: 'working',
      branch: 'main',
      createdAt: now - 14 * min,
      updatedAt: now - 12 * min,
      // With a breakdown, so the menu's Context step has its rows to show.
      context: {
        used: 355_000,
        max: 1_000_000,
        at: now - 12 * min,
        parts: [
          { id: 'messages', label: 'Messages', tokens: 212_000, kind: 'used' },
          { id: 'tool_results', label: 'Tool results', tokens: 96_000, kind: 'used' },
          { id: 'system_tools', label: 'System and tools', tokens: 31_000, kind: 'used' },
          { id: 'memory_files', label: 'Instruction files and memory', tokens: 16_000, kind: 'used' },
          { id: 'free_space', label: 'Free space', tokens: 645_000, kind: 'free' },
        ],
      },
      messages: [
        { id: id('m'), role: 'user', createdAt: now - 14 * min, parts: [{ type: 'text', text: 'CI is red on main since the last release. Find out why.' }] },
        {
          id: id('m'), role: 'agent', createdAt: now - 13 * min, outcome: 'done', elapsedMs: 70_000, usage: { input: 355_000, output: 3_400, costUsd: 0.49 }, parts: [
            { type: 'thinking', text: 'Look at the failing run first, then at the cache step it restores.', seconds: 9 },
            { type: 'tool', tool: 'bash', target: `cd ${projectPath} && gh run list --branch main --limit 5`, description: 'List the latest runs on main', status: 'ok', output: 'completed  failure  v0.31.0  CI  main  push  12023785104' },
            { type: 'tool', tool: 'bash', target: `cd ${projectPath} && gh run view 12023785104 --log-failed | tail -40`, description: 'Read the failed job\'s log', status: 'ok', output: 'rust-lld: error: unable to find library -lwebkit2gtk-4.1' },
            { type: 'tool', tool: 'read', target: '.github/workflows/ci.yml', status: 'ok', summary: '96 lines' },
            { type: 'text', text: ciReply },
          ],
        },
      ],
    },
    {
      ...base,
      id: id('ci-pr'),
      title: 'Fall back when the apt cache is empty',
      agent: 'claude',
      model: 'fable',
      effort: 'high',
      status: 'working',
      branch: 'ci/apt-cache-fallback',
      createdAt: now - 40 * min,
      updatedAt: now - 30 * min,
      context: { used: 212_000, max: 1_000_000, at: now - 30 * min },
      links: [{ key: `github.com/${repo}#178`.toLowerCase(), kind: 'pr', url: pr, host: 'github.com', owner: 'you', repo: repo.split('/')[1]!, number: 178, title: 'ci: install linux build packages when the apt cache comes back empty', state: 'open', source: 'agent', linkedAt: now - 31 * min }],
      messages: [
        { id: id('m'), role: 'user', createdAt: now - 33 * min, parts: [{ type: 'text', text: 'yes' }] },
        {
          id: id('m'), role: 'agent', createdAt: now - 33 * min, outcome: 'done', elapsedMs: 110_000, usage: { input: 212_000, output: 2_100, costUsd: 0.31 }, parts: [
            { type: 'thinking', text: 'Delete the entry, add the fallback step, then open the pull request.', seconds: 21 },
            { type: 'tool', tool: 'bash', target: `cd ${projectPath} && gh cache delete 12023785104`, description: 'Delete the empty cache entry', status: 'ok', output: '✓ Deleted 1 cache entry' },
            {
              type: 'tool', tool: 'edit', target: '.github/workflows/ci.yml', status: 'ok', summary: '+9 −1', diff: [
                { kind: 'hunk', text: '@@ jobs.backend.steps' },
                { kind: 'del', text: '          version: tauri-1' },
                { kind: 'add', text: '          version: tauri-2' },
                { kind: 'add', text: '      - name: Install the packages the cache missed' },
                { kind: 'add', text: '        run: pkg-config --exists webkit2gtk-4.1 || (sudo apt-get update && sudo apt-get install -y libwebkit2gtk-4.1-dev)' },
              ],
            },
            {
              type: 'tool', id: id('gh'), tool: 'bash', status: 'ok',
              target: `cd ${projectPath} && git switch -c ci/apt-cache-fallback && git add -A && git commit -m "ci: install linux build packages when the apt cache comes back empty" && git push -u origin HEAD && gh pr create --fill`,
              description: 'Create the branch and open a pull request',
              output: `Switched to a new branch 'ci/apt-cache-fallback'\nCreating pull request for ci/apt-cache-fallback into main in ${repo}\n\n${pr}`,
            },
            { type: 'text', text: 'Pushed and opened the pull request. The checks are running; the Linux job now installs the packages itself when the cache comes back empty.' },
          ],
        },
      ],
    },
    {
      ...base,
      id: id('long'),
      title: 'Split the editor into modules',
      agent: 'claude',
      model: 'opus',
      status: 'working',
      branch: 'main',
      sessionId: id('session'),
      createdAt: now - 5 * 60 * min,
      updatedAt: now - 3 * 60 * min,
      context: { used: 462_000, max: 1_000_000, at: now - 3 * 60 * min },
      cache: { at: now - 3 * 60 * min, ttlMs: 60 * min, for: 'opus ' },
      messages: [
        { id: id('m'), role: 'user', createdAt: now - 185 * min, parts: [{ type: 'text', text: 'Move the completion and hover code into their own modules.' }] },
        { id: id('m'), role: 'agent', createdAt: now - 180 * min, outcome: 'done', elapsedMs: 5 * min, parts: [{ type: 'text', text: 'Both now live in their own modules, and the editor only wires them up. The tests pass.' }] },
      ],
    },
    {
      ...base,
      id: id('term'),
      title: 'Wire the terminal panel to a real PTY',
      agent: 'claude',
      model: 'opus',
      status: 'done',
      seen: false,
      branch: 'feat/terminal',
      createdAt: now - 42 * min,
      updatedAt: now - 2 * min,
      messages: [
        { id: id('m'), role: 'user', createdAt: now - 42 * min, parts: [{ type: 'text', text: 'Hook the bottom terminal panel up to a real shell. Use portable-pty on the Rust side and xterm.js in the panel. It should resize with the panel and survive switching tabs.' }] },
        {
          id: id('m'), role: 'agent', createdAt: now - 41 * min, parts: [
            { type: 'thinking', text: 'Two halves: a PTY manager in Rust that streams output as events, and an xterm instance per terminal tab that stays mounted when hidden so scrollback survives.', seconds: 6 },
            { type: 'tool', tool: 'read', target: 'src-tauri/src/lib.rs', status: 'ok', summary: '88 lines' },
            { type: 'tool', tool: 'write', target: 'src-tauri/src/pty.rs', status: 'ok', summary: '+142' },
            {
              type: 'tool', tool: 'edit', target: 'src-tauri/src/lib.rs', status: 'ok', summary: '+6 −1', diff: [
                { kind: 'ctx', text: 'mod projects;' },
                { kind: 'add', text: 'mod pty;' },
                { kind: 'hunk', text: '@@ pub fn run()' },
                { kind: 'del', text: '        .invoke_handler(tauri::generate_handler![open_project])' },
                { kind: 'add', text: '        .manage(pty::PtyState::default())' },
                { kind: 'add', text: '        .invoke_handler(tauri::generate_handler![' },
                { kind: 'add', text: '            open_project, pty::pty_spawn, pty::pty_write, pty::pty_resize, pty::pty_kill,' },
                { kind: 'add', text: '        ])' },
              ],
            },
            { type: 'tool', tool: 'bash', target: 'cargo check', status: 'ok', summary: 'finished in 14.2s', output: '    Checking mango v0.1.0 (/home/you/Projects/mango/src-tauri)\n    Finished `dev` profile [unoptimized + debuginfo] target(s) in 14.20s' },
            { type: 'text', text: 'The panel now runs your login shell through a real PTY.\n\n- Output streams over `pty://data`; split UTF-8 sequences are buffered so emoji and box-drawing characters arrive intact.\n- Each tab keeps its xterm instance mounted while hidden, so scrollback survives tab switches.\n- Resizing the panel calls `pty_resize` after a fit, debounced to one frame.\n\nRun `pnpm app` and toggle the panel with **Ctrl+J**.' },
          ],
        },
      ],
    },
    {
      ...base,
      id: id('clone'),
      title: 'Clone dialog: show git progress inline',
      agent: 'codex',
      model: 'default',
      status: 'waiting',
      seen: false,
      branch: 'main',
      createdAt: now - 18 * min,
      updatedAt: now - 1 * min,
      messages: [
        { id: id('m'), role: 'user', createdAt: now - 18 * min, parts: [{ type: 'text', text: 'When cloning, show git’s progress lines under the URL field instead of a spinner. Make failures readable.' }] },
        {
          id: id('m'), role: 'agent', createdAt: now - 17 * min, parts: [
            { type: 'tool', tool: 'search', target: 'clone://progress', status: 'ok', summary: '2 matches in 2 files' },
            { type: 'tool', tool: 'read', target: 'app/components/CloneDialog.vue', status: 'ok', summary: '163 lines' },
            { type: 'approval', title: 'Codex wants to run a command', command: 'git clone --progress https://github.com/tauri-apps/tauri /tmp/mango-clone-check', reason: 'Check what git prints on a real clone before parsing it', ask: { kind: 'command', command: 'git clone --progress https://github.com/tauri-apps/tauri /tmp/mango-clone-check' }, state: 'pending' },
          ],
        },
      ],
    },
    {
      ...base,
      id: id('rate'),
      title: 'Persist threads to SQLite',
      agent: 'claude',
      model: 'sonnet',
      status: 'running',
      branch: 'feat/persistence',
      createdAt: now - 9 * min,
      updatedAt: now,
      messages: [
        { id: id('m'), role: 'user', createdAt: now - 9 * min, parts: [{ type: 'text', text: 'Threads live in localStorage right now. Move them to a SQLite file in the app data dir, one row per message part, and migrate what is already there.' }] },
        {
          id: id('m'), role: 'agent', createdAt: now - 8 * min, parts: [
            { type: 'thinking', text: 'rusqlite with the bundled feature keeps the build self-contained. Schema: threads, messages, parts. The migration reads the existing localStorage blob once on first launch.', seconds: 4 },
            { type: 'tool', tool: 'read', target: 'app/stores/threads.ts', status: 'ok', summary: '214 lines' },
            { type: 'tool', tool: 'write', target: 'src-tauri/migrations/0001_threads.sql', status: 'ok', summary: '+38' },
            { type: 'tool', tool: 'bash', target: 'cargo add rusqlite --features bundled', status: 'running' },
          ],
        },
      ],
    },
    {
      ...base,
      id: id('palette'),
      title: 'Command palette fuzzy matching',
      agent: 'codex',
      model: 'default',
      status: 'error',
      branch: 'main',
      createdAt: now - 3 * 60 * min,
      updatedAt: now - 2 * 60 * min,
      messages: [
        { id: id('m'), role: 'user', createdAt: now - 3 * 60 * min, parts: [{ type: 'text', text: 'Make the command palette match “nwch” to “New chat”.' }] },
        {
          id: id('m'), role: 'agent', createdAt: now - 3 * 60 * min, parts: [
            { type: 'tool', tool: 'bash', target: 'pnpm typecheck', status: 'error', summary: 'exit 2', output: "app/components/CommandPalette.vue:48:11 - error TS2345: Argument of type 'string | undefined' is not assignable to parameter of type 'string'." },
            { type: 'text', text: 'The typecheck failed on my change to `CommandPalette.vue`. The session ended before I fixed it; send a message to pick it back up.' },
          ],
        },
      ],
    },
    {
      ...base,
      id: id('readme'),
      title: 'Write the README',
      agent: 'claude',
      model: 'haiku',
      status: 'working',
      branch: 'main',
      createdAt: now - 26 * 60 * min,
      updatedAt: now - 25 * 60 * min,
      messages: [],
    },
  ]
}

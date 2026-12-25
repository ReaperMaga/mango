import { useMemo, useState } from 'react'
import { View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Settings } from 'lucide-react-native'
import type { AgentQuestion, Message, PermissionMode, Thread } from '~/types/chat'
import { demoThreads } from '~/utils/demoThreads'
import { makeStyles, space } from '@/theme'
import { ScreenScroll } from '@/screens/Screen'
import { Badge, Bar, IconButton, ListSection, Tabs } from '@/ui'
import { KitControls, KitLists, KitMessages, KitType, Samples } from './KitGallery'
import { ChangeRow, ChatComposer, ChatDiff, ChatMessage, ChatWorking, ThreadRow, useNow, type ChangeRowFile } from '@/chat'
import { CALCULATOR_SHOT } from './screenshot'

/**
 * Every component of the phone UI with realistic data, for the web preview and the simulator.
 * Only in development builds, at /dev/gallery.
 */

const PROJECT = 'env://demo/dev/home/you/mango'

const markdown = `## What changed

The terminal panel now runs your login shell through a **real PTY**, and output streams over \`pty://data\`.

1. Split UTF-8 sequences are buffered, so *box-drawing* characters arrive intact.
2. Each tab keeps its xterm instance mounted while hidden.
   - nested: resizing calls \`pty_resize\` after a fit

- [x] Wire \`pty_spawn\`
- [ ] Persist scrollback

\`\`\`rust
pub fn pty_resize(id: u32, cols: u16, rows: u16) -> Result<(), String> {
    STATE.with(|s| s.resize(id, cols, rows)).map_err(|e| e.to_string())
}
\`\`\`

| Command | Time | Result |
|---|--:|---|
| cargo check | 14.2s | ok |
| pnpm typecheck | 9.8s | ok |

> Raw HTML stays text: <img src="https://example.com/x.png" onerror="alert(1)"> and pictures show their alt text: ![a screenshot of the panel](https://example.com/shot.png)

See [the Tauri docs](https://tauri.app) or [a local file](file:///etc/passwd); run \`pnpm app\` and toggle the panel with **Ctrl+J**.`

const questions: AgentQuestion[] = [
  {
    header: 'Storage',
    question: 'Where should chat history live?',
    options: [
      { label: 'SQLite file', description: 'One row per chat, in the app data folder' },
      { label: 'JSON files', description: 'One file per chat, easy to inspect' },
    ],
    freeText: true,
  },
  {
    question: 'Which platforms must keep compiling?',
    multiSelect: true,
    options: [{ label: 'macOS' }, { label: 'Windows' }, { label: 'Linux' }],
    preset: ['macOS'],
  },
  { question: 'Paste the deploy token', options: [], secret: true, optional: true },
]

const changes: ChangeRowFile[] = [
  { path: 'src-tauri/src/pty.rs', kind: 'added', additions: 142, deletions: null },
  { path: 'src-tauri/src/lib.rs', kind: 'modified', partly: true, additions: 6, deletions: 1 },
  { path: 'app/components/terminal/TerminalPanel.vue', kind: 'modified', additions: 31, deletions: 12 },
  { path: 'app/components/terminal/OldTerminal.vue', kind: 'deleted', additions: null, deletions: 88 },
  { path: 'docs/notes/pty.md', kind: 'untracked', additions: null, deletions: null },
  { path: 'app/stores/workspace.ts', kind: 'conflicted', additions: 3, deletions: 3 },
]

const gitDiff = `diff --git a/src-tauri/src/lib.rs b/src-tauri/src/lib.rs
index 3f2a1c4..9b0e7d2 100644
--- a/src-tauri/src/lib.rs
+++ b/src-tauri/src/lib.rs
@@ -12,7 +12,12 @@ mod projects;
 mod git;
 mod projects;
+mod pty;

 pub fn run() {
     tauri::Builder::default()
-        .invoke_handler(tauri::generate_handler![open_project])
+        .manage(pty::PtyState::default())
+        .invoke_handler(tauri::generate_handler![
+            open_project, pty::pty_spawn, pty::pty_write, pty::pty_resize, pty::pty_kill,
+        ])
         .run(tauri::generate_context!())
         .expect("error while running tauri application");
 }
`

type Part = 'lists' | 'controls' | 'messages' | 'chat'
export type GallerySheet = 'sheet' | 'select' | 'form' | 'confirm'
const PARTS: { value: Part; label: string }[] = [
  { value: 'lists', label: 'Lists' },
  { value: 'controls', label: 'Controls' },
  { value: 'messages', label: 'Messages' },
  { value: 'chat', label: 'Chat' },
]
export const isPart = (v: unknown): v is Part => PARTS.some(p => p.value === v)

export function Gallery({ part: first = 'lists', sheet }: { part?: Part; sheet?: GallerySheet }) {
  const s = useStyles()
  const insets = useSafeAreaInsets()
  const [part, setPart] = useState<Part>(first)
  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <Bar end={<IconButton icon={Settings} label="Settings" />}>
        <Tabs label="Parts of the kit" tabs={PARTS} value={part} onChange={setPart} />
      </Bar>
      <ScreenScroll key={part}>
        {part === 'lists' ? <KitLists /> : null}
        {part === 'controls' ? <KitControls sheetOpen={sheet} /> : null}
        {part === 'messages' ? <><KitMessages /><KitType /></> : null}
        {part === 'chat' ? <ChatParts /> : null}
      </ScreenScroll>
    </View>
  )
}

/** The chat's own components, which are built on the kit. */
function ChatParts() {
  const s = useStyles()
  const now = useNow()

  const threads = useMemo<Thread[]>(() => demoThreads(PROJECT), [])
  const done = threads.find(x => x.status === 'done')!
  const waiting = threads.find(x => x.status === 'waiting')!
  const running = threads.find(x => x.status === 'running')!
  const failed = threads.find(x => x.status === 'error')!

  const extra = useMemo<Message[]>(() => [
    { id: 'u1', role: 'user', createdAt: now - 60_000, parts: [{ type: 'text', text: 'Summarise what you changed, with the commands you ran.' }] },
    { id: 'a1', role: 'agent', createdAt: now - 50_000, elapsedMs: 74_000, outcome: 'done', parts: [{ type: 'text', text: markdown }] },
    { id: 'u2', role: 'user', createdAt: now - 48_000, parts: [{ type: 'text', text: 'Take a screenshot of the calculator.' }] },
    {
      id: 'a3', role: 'agent', createdAt: now - 45_000, elapsedMs: 6_000, outcome: 'done', parts: [
        {
          type: 'tool', id: 'shot1', tool: 'other', label: 'Used screenshot · Screenshot', target: 'calc', status: 'ok', summary: 'calc',
          output: '[image]\nScreenshot of the window "Calculator" (226x394), saved as /tmp/screenshots/screenshot-20261207-022046-calculator.png',
          images: [{ id: 'shot1-0', name: 'image-shot.png', path: '', mime: 'image/png', size: 3214, kind: 'image', thumb: CALCULATOR_SHOT }],
        },
        { type: 'text', text: 'Here is the calculator.' },
      ],
    },
    {
      id: 'a2', role: 'agent', createdAt: now - 40_000, parts: [
        { type: 'question', questions, state: 'pending' },
        { type: 'notice', level: 'error', text: 'Claude Code is not signed in. Sign in from Settings > Agents, then send again.' },
      ],
    },
  ], [now])

  const [draft, setDraft] = useState('')
  const [mode, setMode] = useState<PermissionMode>('ask')
  const [model, setModel] = useState('opus')
  const [effort, setEffort] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  return (
    <>
      <Samples title="Chats">
        <ListSection title="mango" aside={<Badge label="5" />}>
          {threads.map(th => <ThreadRow key={th.id} thread={th} now={now} onPress={() => {}} />)}
          <ThreadRow thread={{ ...done, id: 'pc-1', status: 'working', title: 'Run on the desktop' }} elsewhere={{ status: 'running', at: now }} now={now} onPress={() => {}} />
          <ThreadRow thread={{ ...done, id: 'pc-2', status: 'working', title: 'Asking on the desktop' }} elsewhere={{ status: 'waiting', at: now }} now={now} onPress={() => {}} />
        </ListSection>
      </Samples>

      <Samples title="Changes">
        <ListSection title="feat/terminal" aside={<Badge label="↑2" tone="accent" />}>
          {changes.map((c, i) => <ChangeRow key={c.path} change={c} staged={i < 2} onStage={() => {}} onPress={() => {}} />)}
        </ListSection>
        <ChatDiff text={gitDiff} />
        <ChatDiff text={null} />
        <ChatDiff text="Binary files a/icon.png and b/icon.png differ" />
      </Samples>

      <Samples title="Conversation">
        <View style={s.chat}>
          {done.messages.map((m, i) => <ChatMessage key={m.id} message={m} thread={done} last={i === done.messages.length - 1} />)}
          {extra.map(m => <ChatMessage key={m.id} message={m} thread={done} onAnswerQuestion={() => {}} />)}
          {waiting.messages.map((m, i) => <ChatMessage key={m.id} message={m} thread={waiting} last={i === waiting.messages.length - 1} onResolveApproval={() => {}} />)}
          <ChatWorking thread={waiting} />
          {running.messages.map((m, i) => <ChatMessage key={m.id} message={m} thread={running} last={i === running.messages.length - 1} />)}
          <ChatWorking thread={running} />
          <ChatWorking thread={running} reconnectingTo="forge" />
          <ChatWorking thread={{ ...running, status: 'working' }} elsewhere={{ status: 'running', at: now }} />
          <ChatWorking thread={{ ...running, status: 'working' }} elsewhere={{ status: 'waiting', at: now }} />
          <ChatWorking thread={{ ...running, status: 'working' }} elsewhere={{ status: 'running', at: now - 14 * 60000 }} />
          {failed.messages.map(m => <ChatMessage key={m.id} message={m} thread={failed} />)}
          <ChatMessage
            thread={done}
            message={{ id: 'r', role: 'agent', createdAt: now, parts: [
              { type: 'approval', command: 'rm -rf target', reason: '', state: 'allowed' },
              { type: 'approval', command: 'git push --force', reason: '', state: 'denied' },
              { type: 'question', questions: questions.slice(0, 2), state: 'answered', answers: [['SQLite file'], ['macOS', 'Linux']] },
            ] }}
          />
        </View>
        <ChatComposer
          value={draft}
          onChangeText={setDraft}
          onSend={() => { setDraft(''); setBusy(true) }}
          onStop={() => setBusy(false)}
          running={busy}
          agent="claude"
          model={model}
          mode={mode}
          effort={effort}
          onModelChange={setModel}
          onModeChange={setMode}
          onEffortChange={setEffort}
        />
      </Samples>
    </>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas },
  chat: { gap: space[5] },
}))

import { useState, type ReactNode } from 'react'
import { View } from 'react-native'
import {
  Bell, Bot, Check, Clock, Copy, Eye, FileText, GitBranch, GitPullRequest, KeyRound, Moon, Plus, RefreshCw, Search,
  Settings, SlidersHorizontal, Smartphone, Sun, Trash2,
} from 'lucide-react-native'
import { treeLines } from '~/utils/treeLines'
import { useT } from '@/i18n'
import { makeStyles, space, useAppearance, useTheme, type Appearance } from '@/theme'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { OptionSheet } from '@/screens/OptionSheet'
import {
  AgentIcon, Badge, Banner, Bar, Button, ButtonRow, Checkbox, EmptyState, Field, FolderIcon, IconButton, icon, Level, ListRow,
  ListSection, MangoMark, Radio, RipenessDot, SearchField, Segmented, Select, Sheet, Spinner, Status, Strip, SwipeRow, Switch,
  Tabs, Text, TextField, ToggleRow, UndoBar, type DotStatus, type SwipeAction,
} from '@/ui'

/**
 * The kit itself, every control in every state, with sample data: what the desktop's parts look like on a phone.
 * A control says Mango's own words where it has them, so the longer German and Russian ones prove it too.
 */

const LONG = 'A very long name that does not fit in one line of a phone, whatever its text size'
const STATUSES: DotStatus[] = ['idle', 'working', 'queued', 'running', 'waiting', 'done', 'error', 'archived']

/** A heading for a group of samples: the gallery's own, 16 from the side like every heading. */
export function Samples({ title, children }: { title: string; children: ReactNode }) {
  const s = useStyles()
  return (
    <View style={s.samples}>
      <Text variant="label" accessibilityRole="header">{title}</Text>
      {children}
    </View>
  )
}

/** Rows, trees, headings, folds, swipes. */
export function KitLists() {
  const tr = useT()
  const t = useTheme()
  const [open, setOpen] = useState(true)
  const [folded, setFolded] = useState(true)
  const [push, setPush] = useState(true)
  const [sound, setSound] = useState(false)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const tree: { title: string; depth: number; folder?: boolean; status?: DotStatus; subtitle?: string; age?: string; strong?: boolean; selected?: boolean }[] = [
    { title: 'mango', depth: 0, folder: true },
    { title: 'Fix the flaky terminal test', depth: 1, status: 'running', subtitle: 'Editing pty.rs', age: '2m' },
    { title: 'Port the resize handler', depth: 2, status: 'done', age: '9m' },
    { title: 'Check Windows', depth: 2, status: 'error', subtitle: tr('shell.status.error'), age: '12m' },
    { title: 'Add a settings page', depth: 1, status: 'waiting', subtitle: tr('shell.chat.needsApproval'), age: '4m', strong: true },
    { title: 'Release notes for 0.60', depth: 1, status: 'done', age: '1h', strong: true },
    { title: LONG, depth: 1, status: 'working', age: '3d', selected: true },
  ]
  const shown = open ? tree : tree.slice(0, 1)
  const lines = treeLines(shown.map(r => r.depth))

  const settle: SwipeAction[] = [
    { key: 'settle', label: tr('shell.chat.markSettled'), icon: Check, tone: 'done', onPress: () => {} },
    { key: 'later', label: 'Later', icon: Clock, onPress: () => {} },
  ]
  return (
    <>
      <ListSection title={tr('shell.titlebar.projects')} aside={<IconButton icon={Plus} label={tr('project.new.title')} size="sm" edge="end" />}>
        {shown.map((r, i) => (
          <ListRow
            key={r.title}
            title={r.title}
            level={r.depth}
            lines={lines[i]}
            strong={r.strong}
            titleTone={r.folder || r.strong ? 'fg' : 'muted'}
            selected={r.selected}
            subtitle={r.subtitle}
            subtitleTone={r.status === 'waiting' ? 'waiting' : r.status === 'error' ? 'error' : r.status === 'running' ? 'running' : 'subtle'}
            detail={r.folder ? String(tree.length - 1) : r.age}
            accessory="none"
            leading={r.folder ? <FolderIcon /> : <RipenessDot status={r.status!} />}
            expanded={r.folder ? open : undefined}
            opens={(shown[i + 1]?.depth ?? 0) > r.depth}
            onPress={r.folder ? () => setOpen(!open) : () => {}}
          />
        ))}
        <ListRow title={LONG} leading={<FolderIcon />} detail="12" accessory="none" onPress={() => {}} />
      </ListSection>

      <ListSection title={tr('m.composer.waitsForYou')} tint lead={<RipenessDot status="waiting" />} aside={<Badge label="1" tone="waiting" />}>
        <SwipeRow actions={settle}>
          <ListRow title="Swipe this row to the left" subtitle={tr('shell.chat.needsAnswer')} subtitleTone="waiting" leading={<RipenessDot status="waiting" />} detail="4m" accessory="none" onPress={() => {}} />
        </SwipeRow>
      </ListSection>

      <ListSection title={tr('shell.status.done')} folded={folded} onToggleFold={() => setFolded(!folded)} aside={<Badge label="2" />}>
        <ListRow title="Update the changelog" titleTone="muted" leading={<RipenessDot status="done" />} detail="2d" accessory="none" onPress={() => {}} />
        <ListRow title="Bump the version" titleTone="muted" leading={<RipenessDot status="archived" />} detail="5d" accessory="none" onPress={() => {}} />
      </ListSection>

      <ListSection title="One line, two lines" footer="A quiet line under a group: what its rows do, or why one is missing.">
        <ListRow title={tr('settings.nav.notifications')} leading={<Bell {...gray} />} detail={tr('m.kit.on')} onPress={() => {}} />
        <ListRow title="Claude Code" subtitle="2.1.4 · signed in as you" leading={<AgentIcon agent="claude" size={icon.size} color={t.colors.fgSubtle} />} onPress={() => {}} />
        <ListRow title="Codex" leading={<AgentIcon agent="codex" size={icon.size} color={t.colors.fgSubtle} />} trailing={<Status label={tr('agents.cli.notSignedIn')} tone="warn" />} />
        <ListRow title="feat/terminal-panel-that-has-a-rather-long-branch-name" mono subtitle="origin/main · 2 to push" leading={<GitBranch {...gray} />} accessory="check" onPress={() => {}} />
        <ListRow title="pty.rs" subtitle="src-tauri/src" subtitleMono leading={<FileText {...gray} />} trailing={<IconButton icon={Plus} label="Stage pty.rs" edge="end" />} onPress={() => {}} accessory="none" />
        <ListRow title="Pull request #241" leading={<GitPullRequest {...gray} />} trailing={<Button label={tr('links.merge.label')} size="sm" />} />
        <ListRow title="Without an icon" detail={tr('envs.common.default')} onPress={() => {}} />
        <ListRow title="Not available here" leading={<Bot {...gray} />} disabled onPress={() => {}} />
        <ListRow title={tr('envs.server.removeMore')} destructive leading={<Trash2 {...gray} />} accessory="none" onPress={() => {}} />
      </ListSection>

      <ListSection title="On and off">
        <ToggleRow title="Push notifications" value={push} onChange={setPush} />
        <ToggleRow title={tr('notifications.sound')} subtitle="When a chat needs you or an agent has finished, unless the phone is silent." leading={<Bell {...gray} />} value={sound} onChange={setSound} />
        <ToggleRow title="Not on this phone" value disabled onChange={() => {}} />
      </ListSection>
    </>
  )
}

/** Fields, choices, buttons, tabs, bars, sheets. */
export function KitControls({ sheetOpen }: { sheetOpen?: 'sheet' | 'select' | 'form' | 'confirm' }) {
  const tr = useT()
  const t = useTheme()
  const s = useStyles()
  const { appearance, setAppearance } = useAppearance()
  const [tab, setTab] = useState('changes')
  const [query, setQuery] = useState('')
  const [found, setFound] = useState('terminal')
  const [host, setHost] = useState('forge.example.com')
  const [note, setNote] = useState('Buffer split UTF-8 sequences\n\nBox-drawing characters arrived in halves.')
  const [model, setModel] = useState('opus')
  const [branch, setBranch] = useState<string | null>(null)
  const [amend, setAmend] = useState(true)
  const [push, setPush] = useState(false)
  const [plan, setPlan] = useState('safe')
  const [on, setOn] = useState(true)
  const [loading, setLoading] = useState(false)
  const [sheet, setSheet] = useState(sheetOpen)
  return (
    <>
      <Samples title="Tabs and bars">
        <View style={s.wide}>
          <Bar end={<IconButton icon={SlidersHorizontal} label="Options" />}>
            <Tabs
              label={tr('envs.kit.tools')}
              value={tab}
              onChange={setTab}
              tabs={[{ value: 'files', label: tr('shell.tools.files') }, { value: 'changes', label: tr('shell.tools.changes'), count: 9 }, { value: 'github', label: 'GitHub' }, { value: 'run', label: tr('shell.tools.run') }, { value: 'terminal', label: tr('shell.tools.terminal') }]}
            />
          </Bar>
          <Bar foot end={<IconButton icon={RefreshCw} label={tr('common.actions.refresh')} />}>
            <Text variant="caption" tone="subtle" style={s.barText}>A bar at the foot</Text>
          </Bar>
        </View>
      </Samples>

      <Samples title="Buttons">
        <ButtonRow>
          <Button label={tr('chat.approval.allow')} variant="primary" />
          <Button label="Connect" icon={Plus} />
          <Button label={tr('common.actions.cancel')} variant="ghost" />
          <Button label={tr('git.discard')} variant="danger" />
          <Button label={tr('shell.chat.delete')} variant="danger-solid" />
        </ButtonRow>
        <ButtonRow>
          <Button label={tr('chat.approval.allow')} variant="primary" size="sm" />
          <Button label={tr('common.actions.refresh')} size="sm" icon={RefreshCw} loading={loading} onPress={() => { setLoading(true); setTimeout(() => setLoading(false), 1500) }} />
          <Button label={tr('m.mission.skip')} variant="ghost" size="sm" />
          <Button label={tr('chat.stop')} variant="danger" size="sm" />
        </ButtonRow>
        <ButtonRow>
          <Button label={tr('chat.approval.allow')} variant="primary" disabled />
          <Button label="Connect" disabled />
          <Button label={tr('files.editor.saving')} loading />
          <Button label={tr('git.discard')} variant="danger" disabled />
          <Button label={tr('shell.chat.delete')} variant="danger-solid" disabled />
        </ButtonRow>
        <Button label={tr('git.panel.commitFiles', undefined, 6)} variant="primary" block />
        <ButtonRow>
          <IconButton icon={RefreshCw} label={tr('common.actions.refresh')} />
          <IconButton icon={Eye} label={tr('m.tools.preview')} active />
          <IconButton icon={Settings} label={tr('settings.title')} disabled />
          <IconButton icon={Copy} label={tr('common.actions.copy')} size="sm" />
          <Spinner label={tr('common.actions.loading')} />
        </ButtonRow>
      </Samples>

      <Samples title="Choosing">
        <Segmented<Appearance>
          label={tr('appearance.theme.label')}
          value={appearance}
          onChange={setAppearance}
          options={[{ value: 'system', label: tr('appearance.theme.system'), icon: Smartphone }, { value: 'dark', label: tr('appearance.theme.dark'), icon: Moon }, { value: 'light', label: tr('appearance.theme.light'), icon: Sun }]}
        />
        <Segmented label="Layout" value="unified" onChange={() => {}} options={[{ value: 'unified', label: 'Unified' }, { value: 'split', label: tr('git.diff.split'), disabled: true }]} />
        <Select
          label={tr('orchestrator.picker.model')}
          value={model}
          onChange={setModel}
          hint="For new chats. A chat keeps the one it has."
          options={[
            { value: 'opus', label: 'Opus', hint: 'The most capable, for hard problems.', group: 'Claude Code' },
            { value: 'sonnet', label: 'Sonnet', hint: 'Fast and capable, for everyday work.', group: 'Claude Code' },
            { value: 'haiku', label: 'Haiku', group: 'Claude Code', disabled: true },
            { value: 'gpt', label: 'GPT-5 Codex', group: 'Codex' },
          ]}
        />
        <Select
          label="Base branch"
          note={tr('chat.question.optional')}
          value={branch}
          onChange={setBranch}
          placeholder="Choose a branch"
          search={tr('m.tools.searchBranches')}
          mono
          error="Pick the branch to merge into."
          options={['main', 'develop', 'feat/terminal', 'fix/flaky-test', LONG.toLowerCase().replace(/[ ,]+/g, '-')].map(b => ({ value: b, label: b }))}
        />
        <Select label="Machine" value="forge" onChange={() => {}} disabled options={[{ value: 'forge', label: 'forge' }]} />
        <View>
          <Checkbox label={tr('git.panel.amend')} hint="It has not been pushed yet." value={amend} onChange={setAmend} />
          <Checkbox label="Push after the commit" value={push} onChange={setPush} />
          <Checkbox label="All files" indeterminate value={false} onChange={() => {}} />
          <Checkbox label="Sign the commit" value disabled onChange={() => {}} />
        </View>
        <Field label={tr('orchestrator.strictness.label')}>
          <View accessibilityRole="radiogroup" accessibilityLabel="Strictness">
            <Radio option="light" label="Light" hint="Only what is broken sends the work back." value={plan} onChange={setPlan} />
            <Radio option="safe" label="Normal" hint="What a careful reviewer would ask to change." value={plan} onChange={setPlan} />
            <Radio option="hard" label="Strict" value={plan} onChange={setPlan} disabled />
          </View>
        </Field>
        <ButtonRow>
          <Switch label={tr('m.kit.on')} value={on} onChange={setOn} />
          <Switch label={tr('m.kit.off')} value={!on} onChange={v => setOn(!v)} />
          <Switch label="Disabled" value disabled onChange={() => {}} />
        </ButtonRow>
      </Samples>

      <Samples title="Fields">
        <SearchField label={tr('m.home.search')} value={query} onChangeText={setQuery} />
        <SearchField label="Search files" value={found} onChangeText={setFound} />
        <TextField label="Host" value={host} onChangeText={setHost} mono autoCapitalize="none" hint="A name from ~/.ssh/config, or user@host:port." />
        <TextField label={tr('envs.common.name')} note={tr('chat.question.optional')} placeholder="forge" error="That name is taken by another server." />
        <TextField label={tr('envs.join.link')} icon={KeyRound} defaultValue="mango://join/8Qf2" trailing={<IconButton icon={Copy} label="Copy the link" size="sm" edge="end" />} />
        <TextField label={tr('orchestrator.events.message')} value={note} onChangeText={setNote} multiline />
        <TextField label={tr('envs.host.port')} value="22" editable={false} />
      </Samples>

      <Samples title="Sheets">
        <ButtonRow>
          <Button label="Options" onPress={() => setSheet('select')} />
          <Button label="List" onPress={() => setSheet('sheet')} />
          <Button label="Form" onPress={() => setSheet('form')} />
          <Button label="Question" onPress={() => setSheet('confirm')} />
        </ButtonRow>
      </Samples>
      <OptionSheet
        visible={sheet === 'select'}
        title={tr('chat.run.permissions')}
        value="ask"
        onChange={() => {}}
        onClose={() => setSheet(undefined)}
        footer={tr('chat.run.nextMessage')}
        options={(['plan', 'ask', 'edits', 'auto'] as const).map(id => ({ value: id, label: tr(`general.modes.${id}.label`), hint: tr(`chat.run.modes.${id}`) }))}
      />
      <Sheet visible={sheet === 'sheet'} onClose={() => setSheet(undefined)} title="Fix the flaky terminal test">
        <ListSection>
          <ListRow title={tr('common.actions.rename')} leading={<FileText size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />} onPress={() => {}} accessory="none" />
          <ListRow title="Copy as Markdown" leading={<Copy size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />} onPress={() => {}} accessory="none" />
        </ListSection>
        <ListSection title={tr('shell.chat.statusGroup')} footer="Settled chats go to the end of the list.">
          <ListRow title={tr('links.state.open')} leading={<RipenessDot status="working" />} accessory="check" onPress={() => {}} />
          <ListRow title={tr('shell.status.done')} leading={<RipenessDot status="done" />} accessory="none" onPress={() => {}} />
        </ListSection>
      </Sheet>
      <Sheet visible={sheet === 'confirm'} onClose={() => setSheet(undefined)} title={tr('m.home.aChat')}>
        <ConfirmBox title={tr('shell.chat.deleteTitle')} message="It is deleted on every computer that opens this environment." actionLabel={tr('shell.chat.delete')} onKeep={() => setSheet(undefined)} onConfirm={() => setSheet(undefined)} />
      </Sheet>
      <Sheet visible={sheet === 'form'} onClose={() => setSheet(undefined)} title={tr('git.log.newBranch')} action={<Button label={tr('git.branches.create')} variant="primary" size="sm" onPress={() => setSheet(undefined)} />}>
        <View style={s.form}>
          <TextField label={tr('envs.common.name')} mono placeholder="feat/…" autoCapitalize="none" />
          <Checkbox label="Switch to it" value={amend} onChange={setAmend} />
        </View>
      </Sheet>
    </>
  )
}

/** Status, limits, what waits, messages, empty. */
export function KitMessages() {
  const tr = useT()
  const s = useStyles()
  const [undo, setUndo] = useState(0)
  return (
    <>
      <Samples title="Ripeness">
        <View style={s.dots}>
          {STATUSES.map(st => (
            <View key={st} style={s.dotCell}>
              <RipenessDot status={st} />
              <Text variant="caption" tone="subtle">{st}</Text>
            </View>
          ))}
        </View>
        <View style={s.dots}>
          {STATUSES.slice(3, 7).map(st => <RipenessDot key={st} status={st} size={32} />)}
          <MangoMark size={32} />
          <FolderIcon size={32} />
          <FolderIcon />
          <FolderIcon line />
          <FolderIcon plus />
        </View>
      </Samples>

      <Samples title="Status in words">
        <View style={s.words}>
          <Status label={tr('agents.cli.signedIn')} tone="good" />
          <Status label="Update available" tone="warn" />
          <Status label={tr('envs.state.cantReach')} tone="bad" />
          <Status label={tr('envs.kit.installing')} tone="busy" />
          <Status label={tr('envs.status.stopped')} />
        </View>
        <View style={s.words}>
          <Badge label={tr('shell.usage.simulated')} dashed />
          <Badge label={tr('shell.status.running')} tone="running" />
          <Badge label={tr('shell.status.waiting')} tone="waiting" />
          <Badge label={tr('shell.status.done')} tone="done" />
          <Badge label={tr('shell.status.error')} tone="error" />
          <Badge label={tr('shell.status.queued')} tone="queued" />
          <Badge label="12" tone="accent" />
        </View>
      </Samples>

      <Samples title="Limits">
        {([['Session', 34, 'ok'], ['Week', 86, 'short'], ['Opus, week', 100, 'out'], ['Untouched', 0, 'ok']] as const).map(([name, percent, tone]) => (
          <View key={name} style={s.limit}>
            <View style={s.limitHead}>
              <Text variant="bodySm" tone="muted">{name}</Text>
              <Text variant="bodySm" tone={tone === 'out' ? 'error' : tone === 'short' ? 'running' : 'fg'} tabular>{percent}%</Text>
            </View>
            <Level label={name} percent={percent} tone={tone} />
          </View>
        ))}
      </Samples>

      <Samples title="What a chat waits for">
        <Strip title="Run this command?" detail="cargo test --manifest-path src-tauri/Cargo.toml pty::tests" detailMono leading={<RipenessDot status="waiting" />}>
          <Button label={tr('chat.approval.deny')} variant="ghost" size="sm" />
          <Button label={tr('chat.approval.allow')} variant="primary" size="sm" />
        </Strip>
        <Strip title={tr('orchestrator.state.paused')}>
          <Button label={tr('orchestrator.overview.resume')} variant="primary" size="sm" />
        </Strip>
        <Strip title="Two questions before it starts" detail="Where to keep the history, and which systems to support." leading={<RipenessDot status="waiting" />}>
          <Button label={tr('chat.question.answer')} variant="primary" size="sm" />
        </Strip>
      </Samples>

      <Samples title="Messages">
        <Banner tone="error" title="Could not connect" message="ssh: connect to host forge.example.com port 22: Operation timed out. Check the host and that the server is up, then try again." action={<Button label={tr('common.actions.retry')} size="sm" />} onDismiss={() => {}} />
        <Banner tone="error" message="Not refreshed: the environment did not answer." />
        <Banner tone="waiting" message="2 chats need you: an approval and a question." />
        <Banner message="Replies here are simulated: there is no server behind the web preview." />
        <UndoBar key={undo} message={tr('m.home.didSettle', { title: 'Release notes for 0.60' })} onUndo={() => setUndo(undo + 1)} />
      </Samples>

      <Samples title="Empty">
        <EmptyState title={tr('m.home.empty')} body="Start one here, or on the desktop: chats in an environment show up on every computer that opens it." action={<Button label={tr('shell.chat.new')} variant="primary" icon={Plus} />} />
        <EmptyState icon={Search} title={tr('m.home.noMatch')} />
      </Samples>
    </>
  )
}

/** The type scale in its inks. */
export function KitType() {
  const s = useStyles()
  return (
    <Samples title="Type">
      <View style={s.type}>
        <Text variant="headline">Title: one per screen</Text>
        <Text variant="chat">Reading: agent prose, your messages and the composer, with lines far enough apart for a paragraph.</Text>
        <Text variant="bodySm">Body: rows, fields, buttons</Text>
        <Text variant="label">Name: what leads a row</Text>
        <Text variant="caption" tone="muted">Second: meta, counts, ages</Text>
        <Text variant="captionStrong" tone="muted">Heading in a list</Text>
        <Text variant="code">git push origin feat/terminal</Text>
        <Text variant="bodySm" tone="muted">Muted <Text variant="bodySm" tone="subtle">subtle</Text> <Text variant="bodySm" tone="accent">a link</Text></Text>
      </View>
    </Samples>
  )
}

const useStyles = makeStyles(() => ({
  samples: { gap: space[3], paddingTop: space[2] },
  wide: { marginHorizontal: -space[4], gap: space[6] },
  barText: { paddingHorizontal: space[4] },
  form: { gap: space[2] },
  dots: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space[4] },
  dotCell: { alignItems: 'center', gap: space[1], minWidth: 56 },
  words: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space[4], rowGap: space[2] },
  limit: { gap: space[1] },
  limitHead: { flexDirection: 'row', justifyContent: 'space-between' },
  type: { gap: space[2] },
}))

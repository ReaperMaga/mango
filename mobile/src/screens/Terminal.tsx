import { useEffect, useRef, useState } from 'react'
import { KeyboardAvoidingView, Platform, ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native'
import * as Linking from 'expo-linking'
import { Stack, useRouter } from 'expo-router'
import { useHeaderHeight } from 'expo-router/react-navigation'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { ArrowDown, ArrowUp, Bookmark, CornerDownLeft, Globe, Trash2 } from 'lucide-react-native'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { loginPage, previewPorts, type Setup } from '@/remote/sessions'
import type { ExecProcess } from '@/ssh/types'
import { makeStyles, space } from '@/theme'
import { Bar, Button, edge, EmptyState, haptic, height, IconButton, line, ListRow, ListSection, Sheet, Status, Text, TextField, type StatusTone } from '@/ui'
import { useAndroidKeyboard } from '@/ui/useAndroidKeyboard'
import { messageOf } from './names'

type State = 'connecting' | 'connected' | 'disconnected'
/** What stands under the output once: how the shell ended, or why something did not reach it. */
type Note = { code: number } | { error: string } | null

/** The saved commands as the phone keeps them; anything else in their place is none. */
function commandsFrom(json: string | null): string[] {
  try {
    const list: unknown = JSON.parse(json ?? '[]')
    return Array.isArray(list) ? list.filter(c => typeof c === 'string') : []
  } catch { return [] }
}

/**
 * A shell in a project's folder, or with `setup` an agent's own installer or sign-in. A project's fills the screen: the
 * output, and at the bottom the keys a phone lacks and one line to type in. A setup's stands in the flow of its sheet.
 */
export function Terminal({ path, setup, onEnd, onOutput }: {
  path: string
  setup?: Setup
  onEnd?: (code: number | null) => void
  /** Each piece of output as it came. */
  onOutput?: (data: string) => void
}) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const [output, setOutput] = useState('')
  const [note, setNote] = useState<Note>(null)
  const [input, setInput] = useState('')
  const [state, setState] = useState<State>('connecting')
  const [attempt, retry] = useState(0)
  const [saved, setSaved] = useState<string[]>([])
  const [picking, setPicking] = useState(false)
  const session = useRef<ExecProcess | null>(null)
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  /** The end is followed until the person scrolls up to read. */
  const atEnd = useRef(true)
  const key = 'commands.' + path

  const heard = useRef(onOutput)
  heard.current = onOutput
  const append = (data: string) => {
    heard.current?.(data)
    setOutput(old => (old + data).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n').slice(-32000))
  }
  useEffect(() => {
    if (setup) return
    let live = true
    void AsyncStorage.getItem(key).then((json) => { if (live) setSaved(commandsFrom(json)) }).catch(() => {})
    return () => { live = false }
  }, [key, setup])
  useEffect(() => {
    let closed = false
    setState('connecting')
    setOutput('')
    setNote(null)
    atEnd.current = true
    void backend.terminal(path, {
      onLine: append, onStderr: append,
      onExit(code) {
        if (closed) return
        closed = true
        session.current = null
        setState('disconnected')
        if (code != null) setNote({ code })
        onEnd?.(code)
      },
    }, setup).then(proc => {
      if (closed) return proc.kill()
      session.current = proc
      setState('connected')
    }).catch(e => { if (!closed) { setNote({ error: messageOf(e) }); setState('disconnected') } })
    return () => {
      closed = true
      void session.current?.kill().catch(() => {})
      session.current = null
    }
  }, [path, attempt, setup])

  const failed = (e: unknown) => setNote({ error: messageOf(e) })
  const write = async (data: string) => {
    atEnd.current = true
    try { await session.current?.write(data) } catch (e) { failed(e) }
  }
  const send = () => {
    if (!connected || (browserLogin && (!input.trim() || /[\r\n\0]/.test(input)))) return
    void write((browserLogin ? input.trim() : input) + '\n')
    setInput('')
  }
  const keep = (items: string[]) => { setSaved(items); void AsyncStorage.setItem(key, JSON.stringify(items)).catch(failed) }

  const connected = state === 'connected'
  const browserLogin = setup?.action === 'login' && 'agent' in setup && (setup.agent === 'claude' || setup.agent === 'codex')
  const page = connected && loginPage(setup, output)
  const broke = !!note && 'error' in note
  const [word, tone]: [string, StatusTone] = connected
    ? [tr('envs.state.connected'), 'good']
    : state === 'connecting' ? [tr('m.tools.connecting'), 'busy'] : [tr('m.tools.disconnected'), broke ? 'bad' : 'idle']
  const ports = setup ? [] : previewPorts(output)
  const browse = (port?: number) => router.push({
    pathname: '/workspace',
    params: { path, tool: 'browser', ports: ports.join(','), ...(port ? { port: String(port) } : {}) },
  })
  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent
    atEnd.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - space[8]
  }

  const bar = (
    <Bar
      style={s.bar}
      end={state === 'disconnected'
        ? setup ? null : <Button label={tr('m.tools.reconnect')} size="sm" style={s.barButton} onPress={() => retry(attempt + 1)} />
        : (
            <>
              {ports.length ? <Button label={`localhost:${ports.at(-1)}`} icon={Globe} variant="ghost" size="sm" accessibilityHint={tr('m.tools.openPreview')} onPress={() => browse(ports.at(-1))} /> : null}
              <Button label={tr('common.actions.close')} variant="ghost" size="sm" disabled={!connected} onPress={() => { void session.current?.kill().catch(failed) }} />
            </>
          )}
    >
      <Status label={word} tone={tone} />
    </Bar>
  )
  const screen = (
    <ScrollView
      ref={scroll}
      nestedScrollEnabled
      style={[s.output, setup ? s.outputInSheet : s.fill]}
      contentContainerStyle={s.text}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode={setup ? 'none' : 'interactive'}
      scrollEventThrottle={64}
      onScroll={onScroll}
      onContentSizeChange={() => { if (atEnd.current) scroll.current?.scrollToEnd({ animated: false }) }}
      onLayout={() => { if (atEnd.current) scroll.current?.scrollToEnd({ animated: false }) }}
      accessibilityLabel={tr('terminal.label')}
    >
      {output ? <Text variant="mono" selectable style={s.ink}>{output}</Text> : null}
      {note ? <Text variant="mono" selectable style={'error' in note ? s.bad : s.ink} accessibilityLiveRegion="polite">{'error' in note ? note.error : tr('m.tools.exited', { code: note.code })}</Text> : null}
    </ScrollView>
  )
  const keys = (
    <View style={s.keys}>
      {([['Ctrl+C', '\x03'], ['Ctrl+D', '\x04']] as const).map(([label, code], i) =>
        <Button key={label} edge={i ? undefined : 'start'} label={label} variant="ghost" size="sm" style={s.key} disabled={!connected} onPress={() => { void write(code) }} />)}
      <IconButton icon={ArrowUp} disabled={!connected} label={tr('m.tools.previousCommand')} onPress={() => { void write('\x1b[A') }} />
      <IconButton icon={ArrowDown} disabled={!connected} label={tr('m.tools.nextCommand')} onPress={() => { void write('\x1b[B') }} />
      {setup ? null : <View style={s.last}><IconButton icon={Bookmark} label={tr('m.tools.savedCommands')} edge="end" onPress={() => setPicking(true)} /></View>}
    </View>
  )
  const field = (
    <TextField
      accessibilityLabel={tr(setup ? 'm.tools.answerCli' : 'm.tools.command')}
      placeholder={tr(setup ? 'm.tools.answerCli' : 'm.tools.command')}
      hint={browserLogin ? tr('m.tools.claudeCodeHint') : setup ? tr('m.tools.cliHint') : undefined}
      mono
      secureTextEntry={browserLogin}
      autoCorrect={false}
      autoCapitalize="none"
      autoComplete="off"
      spellCheck={false}
      returnKeyType="send"
      submitBehavior="submit"
      value={input}
      onChangeText={setInput}
      onSubmitEditing={send}
      trailing={<IconButton icon={CornerDownLeft} label={tr('chat.composer.send')} size="sm" edge="end" disabled={!connected} onPress={send} />}
    />
  )

  if (setup) return (
    <View style={s.sheet}>
      <View style={s.frame}>{bar}{screen}</View>
      <View>
        {page ? <Button label={tr('m.server.openBrowser')} variant="primary" block onPress={() => { void Linking.openURL(page).catch(failed) }} /> : null}
        {browserLogin ? null : keys}
        {browserLogin && setup.agent === 'codex' ? null : field}
      </View>
    </View>
  )
  return (
    <Frame>
      <Stack.Screen options={{ headerRight: () => <IconButton icon={Globe} label={tr('terminal.browser.label')} onPress={() => browse()} /> }} />
      {bar}
      {screen}
      <View style={s.foot}><View style={s.field}>{keys}{field}</View></View>
      <SavedCommands
        visible={picking}
        saved={saved}
        input={input}
        onSave={() => keep([...saved, input])}
        onRemove={cmd => keep(saved.filter(c => c !== cmd))}
        onPick={(cmd) => { setInput(cmd); setPicking(false) }}
        onClose={() => setPicking(false)}
      />
    </Frame>
  )
}

/** The whole screen, its foot above the keyboard or the home indicator. */
function Frame({ children }: { children: React.ReactNode }) {
  const s = useStyles()
  const header = useHeaderHeight()
  const insets = useSafeAreaInsets()
  const keyboard = useAndroidKeyboard()
  const ios = Platform.OS === 'ios'
  return (
    <KeyboardAvoidingView
      style={[s.screen, { paddingBottom: ios ? 0 : keyboard || insets.bottom }]}
      behavior={ios ? 'padding' : undefined}
      // The home indicator's room is under the keyboard while that is up.
      keyboardVerticalOffset={header - insets.bottom}
    >
      <View style={[s.fill, ios && { paddingBottom: insets.bottom }]}>{children}</View>
    </KeyboardAvoidingView>
  )
}

/** The commands kept on this phone for one project. A tap only fills in the field: nothing runs from here. */
function SavedCommands({ visible, saved, input, onSave, onRemove, onPick, onClose }: {
  visible: boolean
  saved: readonly string[]
  /** What stands in the terminal's field: it can be saved. */
  input: string
  onSave: () => void
  onRemove: (command: string) => void
  onPick: (command: string) => void
  onClose: () => void
}) {
  const tr = useT()
  const s = useStyles()
  const isNew = !!input.trim() && !saved.includes(input)
  return (
    <Sheet visible={visible} title={tr('m.tools.savedCommands')} onClose={onClose}>
      {isNew
        ? (
            <View style={s.save}>
              <Text variant="code" numberOfLines={3} selectable>{input}</Text>
              <Button label={tr('m.tools.saveCommand')} onPress={() => { haptic('success'); onSave() }} />
            </View>
          )
        : null}
      {saved.length
        ? (
            <ListSection footer={`${tr('m.tools.savedPick')} ${tr('m.tools.savedHint')}`}>
              {saved.map(cmd => (
                <ListRow
                  key={cmd}
                  title={cmd}
                  mono
                  accessory="none"
                  onPress={() => onPick(cmd)}
                  trailing={<IconButton icon={Trash2} label={tr('m.tools.removeNamed', { name: cmd })} edge="end" onPress={() => { haptic('select'); onRemove(cmd) }} />}
                />
              ))}
            </ListSection>
          )
        : isNew
            ? <Text variant="caption" tone="subtle">{tr('m.tools.savedHint')}</Text>
            : <EmptyState title={tr('m.tools.noSaved')} body={`${tr('m.tools.noSavedHint')} ${tr('m.tools.savedHint')}`} />}
    </Sheet>
  )
}

const useStyles = makeStyles(t => ({
  screen: { flex: 1, backgroundColor: t.colors.bgCanvas, backgroundImage: t.paint.sheet },
  fill: { flex: 1 },
  bar: { paddingLeft: edge.start },
  barButton: { marginRight: space[3] },
  output: { backgroundColor: t.colors.termBg },
  outputInSheet: { height: 280 },
  text: { paddingHorizontal: edge.start, paddingVertical: space[3] },
  ink: { color: t.colors.termFg },
  bad: { color: t.colors.termRed },
  foot: { borderTopWidth: line.hair, borderTopColor: t.colors.lineSoft, paddingBottom: space[2] },
  field: { paddingHorizontal: edge.start },
  keys: { flexDirection: 'row', alignItems: 'center', minHeight: height.row },
  key: { alignSelf: 'center' },
  last: { marginLeft: 'auto' },
  sheet: { gap: space[2] },
  /** In a sheet the terminal is a box to read, like any code; on its own screen it runs edge to edge. */
  frame: { overflow: 'hidden', borderWidth: line.box, borderColor: t.colors.line, borderRadius: t.radius.lg, borderCurve: 'continuous' },
  save: { gap: space[2], alignItems: 'flex-start', paddingBottom: space[4] },
}))

import { useEffect, useRef, useState } from 'react'
import { ScrollView, View } from 'react-native'
import AsyncStorage from '@react-native-async-storage/async-storage'
import { backend } from '@/remote'
import type { ExecProcess } from '@/ssh/types'
import { previewPorts, validPort, type Setup } from '@/remote/sessions'
import { useStrings } from '@/state/strings'
import { ArrowUp, ArrowDown } from 'lucide-react-native'
import { IconButton, Button, ButtonRow, ListSection, ListRow, Text, TextField, Sheet, Banner } from '@/ui'
import { space } from '@/theme'
import { messageOf } from './names'
import { Preview } from './Preview'

export function Browser({ path, output = '' }: { path: string; output?: string }) {
  const tr = useStrings()
  const [port, setPort] = useState('')
  const [active, open] = useState<number>()
  const [error, setError] = useState('')
  return <>
    <TextField label={tr('Development server port')} value={port} keyboardType="number-pad" placeholder="3000" maxLength={5} onChangeText={setPort} />
    {previewPorts(output).map(n => <Button key={n} label={'localhost:' + n} onPress={() => setPort(String(n))} />)}
    <Text variant="caption" tone="subtle">{tr('While open, this port is accessible to other apps on this phone. Only open trusted HTTP development servers.')}</Text>
    {error ? <Banner message={error} /> : null}
    <Button label={tr('Open preview')} disabled={!port} onPress={() => {
      try { setError(''); open(validPort(port)) } catch (e) { setError(messageOf(e)) }
    }} />
    {active ? <Sheet visible size="large" title={'localhost:' + active} onClose={() => open(undefined)}>
      <Preview path={path} port={active} />
    </Sheet> : null}
  </>
}

export function Terminal({ path, setup, onEnd }: { path: string; setup?: Setup; onEnd?: () => void }) {
  const tr = useStrings()
  const [output, setOutput] = useState('')
  const [input, setInput] = useState('')
  const [saved, setSaved] = useState<string[]>([])
  const [state, status] = useState('Connecting')
  const [attempt, retry] = useState(0)
  const session = useRef<ExecProcess | null>(null)
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const key = 'commands.' + path
  const append = (data: string) => setOutput(old => (old + data).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '').replace(/\r\n?/g, '\n').slice(-32000))
  useEffect(() => {
    let closed = false
    if (!setup) void AsyncStorage.getItem(key).then(data => { if (data) setSaved(JSON.parse(data)) }).catch(() => {})
    status('Connecting')
    setOutput('')
    void backend.terminal(path, {
      onLine: append, onStderr: append,
      onExit(code) {
        if (closed) return
        closed = true
        session.current = null
        status('Disconnected')
        if (code != null) append('\nExit ' + code)
        onEnd?.()
      },
    }, setup).then(proc => {
      if (closed) return proc.kill()
      session.current = proc
      status('Connected')
    }).catch(e => { if (!closed) { append(messageOf(e)); status('Disconnected') } })
    return () => {
      closed = true
      void session.current?.kill().catch(() => {})
      session.current = null
    }
  }, [path, attempt, setup])
  const write = async (data: string) => {
    try { await session.current?.write(data) } catch (e) { append(messageOf(e)) }
  }
  const save = (items: string[]) => { setSaved(items); void AsyncStorage.setItem(key, JSON.stringify(items)).catch(e => append(messageOf(e))) }
  const connected = state === 'Connected'
  return <View style={{ gap: space[3] }}>
    <ScrollView nestedScrollEnabled ref={scroll} style={{ maxHeight: 280 }} onContentSizeChange={() => scroll.current?.scrollToEnd()}>
      <Text variant="monoSm" selectable>{output}</Text>
    </ScrollView>
    <TextField mono autoCorrect={false} autoCapitalize="none" label={'SSH · ' + tr(state)} value={input} onChangeText={setInput}
      hint={setup ? tr('Follow the CLI instructions. Do not enter a password or API key here.') : tr('Saved commands stay on this device. Avoid secrets.')} />
    <ButtonRow>
      <Button disabled={!connected} label={tr('Send')} variant="primary" onPress={() => { void write(input + '\n'); setInput('') }} />
      {!setup ? <Button disabled={!input || saved.includes(input)} label={tr('Save')} onPress={() => save([...saved, input])} /> : null}
      {state === 'Disconnected' && !setup ? <Button label={tr('Reconnect')} onPress={() => retry(attempt + 1)} /> :
        <Button disabled={!connected} label={tr('Close')} onPress={() => void session.current?.kill().catch(e => append(messageOf(e)))} />}
    </ButtonRow>
    <ButtonRow>
      {Object.entries({ 'Ctrl+C': '\x03', 'Ctrl+D': '\x04' }).map(([label, code]) =>
        <Button key={label} disabled={!connected} label={label} onPress={() => void write(code)} />)}
      <IconButton icon={ArrowUp} disabled={!connected} label={tr('Previous command')} onPress={() => void write('\x1b[A')} />
      <IconButton icon={ArrowDown} disabled={!connected} label={tr('Next command')} onPress={() => void write('\x1b[B')} />
    </ButtonRow>
    {!setup && saved.length ? <ListSection title={tr('Saved commands')} footer={tr('Tap to edit before sending. Long press to remove.')}>
      {saved.map(cmd => <ListRow key={cmd} title={cmd} mono onPress={() => setInput(cmd)} onLongPress={() => save(saved.filter(c => c !== cmd))} />)}
    </ListSection> : null}
    {!setup ? <Browser path={path} output={output} /> : null}
  </View>
}

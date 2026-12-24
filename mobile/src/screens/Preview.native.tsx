import { useState, useCallback } from 'react'
import { useFocusEffect } from 'expo-router'
import { AppState, View } from 'react-native'
import Tcp from 'react-native-tcp-socket'
import { WebView } from 'react-native-webview'
import { backend } from '@/remote'
import { useT, type Key } from '@/i18n'
import { makeStyles } from '@/theme'
import { Banner, Button, edge, Status } from '@/ui'
import { messageOf } from './names'

/** Why there is no page: one of Mango's reasons, or what the system said. */
type Failure = { key: Key } | { text: string }

// Bind only for the lifetime of the visible preview. Every connection has its own pinned SSH channel.
export function Preview({ path, port }: { path: string; port: number }) {
  const tr = useT()
  const s = useStyles()
  const [url, setUrl] = useState('')
  const [error, setError] = useState<Failure | null>(null)
  useFocusEffect(useCallback(() => {
    if (error) return
    let closed = false
    const sockets = new Set<InstanceType<typeof Tcp.Socket>>()
    const server = Tcp.createServer(socket => {
      if (closed || sockets.size >= 24) { socket.destroy(); return }
      sockets.add(socket)
      socket.setEncoding('base64')
      const channel = backend.forward(path, port, {
        onLine(data) { if (sockets.has(socket)) socket.write(data, 'base64') },
        onExit(code) {
          if (!closed && code && sockets.has(socket)) setError({ key: 'm.errors.sshEnded' })
          socket.end()
        },
      })
      const fail = () => { socket.destroy(); if (!closed) setError({ key: 'm.errors.devServer' }) }
      void channel.catch(fail)
      let writes: Promise<unknown> = channel
      socket.on('data', data => {
        socket.pause()
        writes = writes.then(async () => {
          const proc = await channel
          if (sockets.has(socket)) { await proc.write(String(data) + '\n'); socket.resume() }
        }).catch(fail)
      })
      socket.on('error', () => socket.destroy())
      socket.on('close', () => {
        sockets.delete(socket)
        void channel.then(proc => proc.kill()).catch(() => {})
      })
    })
    server.on('error', e => { if (!closed) setError({ text: messageOf(e) }) })
    server.listen({ host: '127.0.0.1', port: 0 }, () => {
      const bound = server.address()
      if (closed || !bound?.port) { server.close(); return }
      setUrl('http://127.0.0.1:' + bound.port)
    })
    const close = () => {
      if (closed) return
      closed = true
      for (const socket of sockets) socket.destroy()
      if (server.address()) server.close()
      setUrl('')
    }
    const sub = AppState.addEventListener('change', state => {
      if (state === 'background') { close(); setError({ key: 'm.tools.previewClosed' }) }
    })
    return () => { sub.remove(); close() }
  }, [path, port, error]))
  if (error) {
    return (
      <View style={s.note}>
        <Banner
          tone="error"
          title={tr('m.tools.previewEnded')}
          message={'key' in error ? tr(error.key) : error.text}
          action={<Button label={tr('common.actions.retry')} size="sm" onPress={() => setError(null)} />}
        />
      </View>
    )
  }
  if (!url) return <View style={s.note}><Status label={tr('m.tools.connecting')} tone="busy" /></View>
  return <WebView style={s.page} source={{ uri: url + '/' }} incognito
    originWhitelist={['*']} onShouldStartLoadWithRequest={req => req.url.startsWith(url + '/')}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    javaScriptCanOpenWindowsAutomatically={false} onOpenWindow={() => {}} onError={e => setError({ text: e.nativeEvent.description })} />
}

const useStyles = makeStyles(() => ({
  note: { padding: edge.start },
  page: { flex: 1 },
}))

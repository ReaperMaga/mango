import { useState, useCallback } from 'react'
import { useFocusEffect } from 'expo-router'
import { AppState } from 'react-native'
import Tcp from 'react-native-tcp-socket'
import { WebView } from 'react-native-webview'
import { backend } from '@/remote'
import { Banner, Spinner } from '@/ui'
import { useStrings } from '@/state/strings'
import { messageOf } from './names'

// Bind only for the lifetime of the visible preview. Every connection has its own pinned SSH channel.
export function Preview({ path, port }: { path: string; port: number }) {
  const tr = useStrings()
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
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
          if (!closed && code && sockets.has(socket)) setError('The SSH connection ended. Check the server and port.')
          socket.end()
        },
      })
      const fail = () => { socket.destroy(); if (!closed) setError('Unable to connect to the development server.') }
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
    server.on('error', e => { if (!closed) setError(messageOf(e)) })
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
      if (state === 'background') { close(); setError('Preview closed in the background. Reopen to reconnect.') }
    })
    return () => { sub.remove(); close() }
  }, [path, port, error]))
  if (error) return <Banner tone="error" message={tr(error)} />
  if (!url) return <Spinner label={tr('Connecting')} />
  return <WebView style={{ height: 480 }} source={{ uri: url + '/' }} incognito
    originWhitelist={['*']} onShouldStartLoadWithRequest={req => req.url.startsWith(url + '/')}
    allowFileAccess={false} allowFileAccessFromFileURLs={false} allowUniversalAccessFromFileURLs={false}
    javaScriptCanOpenWindowsAutomatically={false} onOpenWindow={() => {}} onError={e => setError(e.nativeEvent.description)} />
}

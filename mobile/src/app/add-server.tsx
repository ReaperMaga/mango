import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Banner, Button, Text, TextField, haptic } from '@/ui'
import { ListGround } from '@/ui/List'
import { validSshDest } from '@/remote/shell'
import { useEnvs, type ServerDraft } from '@/state/envs'
import { CodeBox } from '@/screens/EnvActions'
import { HeaderButton, ScreenScroll } from '@/screens/Screen'
import { messageOf } from '@/screens/names'

/** `user@host`, checked while it can still be corrected; the store and the native side check it again. */
function goodDest(dest: string): boolean {
  if (!/^[^@\s]+@[^@\s]+$/.test(dest)) return false
  try { validSshDest(dest); return true } catch { return false }
}

/**
 * Adding a server by hand, in two steps. First where it is; Mango then makes this phone's own key
 * for it and reads the key the server presents. Nothing is saved until the person has put this
 * phone's key on the server and compared the server's fingerprint: then "Trust and add".
 */
export default function AddServer() {
  const s = useStyles()
  const tr = useT()
  const router = useRouter()
  const [name, setName] = useState('')
  const [dest, setDest] = useState('')
  const [port, setPort] = useState('')
  const [remote, setRemote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<ServerDraft | null>(null)
  const [wrong, setWrong] = useState<{ dest?: boolean; port?: boolean }>({})

  // A draft left behind (Cancel, a swipe down) takes its new key with it.
  const pending = useRef<ServerDraft | null>(null)
  useEffect(() => () => { if (pending.current) void useEnvs.getState().cancelServer(pending.current) }, [])

  const portNumber = port.trim() ? Number(port.trim()) : null

  const next = async () => {
    const bad = { dest: !goodDest(dest.trim()), port: portNumber !== null && (portNumber < 1 || portNumber > 65535) }
    setWrong(bad)
    if (bad.dest || bad.port || busy) return
    setBusy(true)
    setError(null)
    try {
      const d = await useEnvs.getState().addServer({ name, ssh: dest, port: portNumber, incusRemote: remote })
      pending.current = d
      setDraft(d)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  const back = async () => {
    if (pending.current) await useEnvs.getState().cancelServer(pending.current)
    pending.current = null
    setDraft(null)
    setError(null)
  }

  const trust = async () => {
    if (!draft) return
    setBusy(true)
    setError(null)
    try {
      const env = await useEnvs.getState().trustServer(draft)
      pending.current = null
      haptic('success')
      void useEnvs.getState().refresh(env.id)
      router.back()
      router.push({ pathname: '/env/[id]', params: { id: env.id } })
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }

  const user = draft?.env.endpoint.user ?? ''
  const host = draft?.env.endpoint.host ?? ''

  return (
    <ListGround.Provider value="raised">
      <Stack.Screen options={{ headerLeft: () => <HeaderButton label={tr('common.actions.cancel')} onPress={() => router.back()} /> }} />
      <ScreenScroll raised>
        {!draft
          ? (
              <>
                <Text variant="bodySm" tone="muted">{tr('m.envs.addLede')}</Text>
                <TextField
                  label={tr('envs.host.ssh')}
                  value={dest}
                  onChangeText={(v) => { setDest(v); setWrong(w => ({ ...w, dest: false })) }}
                  onSubmitEditing={next}
                  returnKeyType="go"
                  placeholder="ops@203.0.113.10"
                  mono
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  keyboardType="email-address"
                  textContentType="URL"
                  hint={tr('m.envs.destHint')}
                  error={wrong.dest ? tr('m.envs.destInvalid') : null}
                />
                <TextField
                  label={tr('envs.host.port')}
                  value={port}
                  onChangeText={(v) => { setPort(v.replace(/[^0-9]/g, '')); setWrong(w => ({ ...w, port: false })) }}
                  placeholder="22"
                  keyboardType="number-pad"
                  maxLength={5}
                  error={wrong.port ? tr('envs.host.portInvalid') : null}
                />
                <TextField
                  label={tr('envs.common.name')}
                  note={tr('envs.join.optional')}
                  value={name}
                  onChangeText={setName}
                  onSubmitEditing={next}
                  returnKeyType="go"
                  placeholder={goodDest(dest.trim()) ? dest.trim().split('@').pop() : 'forge'}
                  hint={tr('m.envs.nameHint')}
                />
                <TextField
                  label={tr('envs.host.remote')}
                  note={tr('envs.join.optional')}
                  value={remote}
                  onChangeText={setRemote}
                  onSubmitEditing={next}
                  returnKeyType="go"
                  placeholder={tr('envs.common.default')}
                  mono
                  autoCapitalize="none"
                  autoCorrect={false}
                  hint={tr('envs.host.remoteHint')}
                />
                {error ? <Banner tone="error" message={error} /> : null}
                <Button label={tr('m.tools.continue')} variant="primary" block loading={busy} disabled={!dest.trim()} onPress={next} />
              </>
            )
          : (
              <>
                <View style={s.part}>
                  <Text variant="label" accessibilityRole="header">{tr('m.envs.giveKey')}</Text>
                  <Text variant="bodySm" tone="muted">{tr('m.envs.keyHint', { user, host })}</Text>
                  <CodeBox text={draft.publicKey} copy={tr('m.envs.copyKey')} />
                </View>
                <View style={s.part}>
                  <Text variant="label" accessibilityRole="header">{tr('m.envs.compare')}</Text>
                  <Text variant="bodySm" tone="muted">
                    {tr('m.envs.compareHint', { host })} <Text variant="mono" selectable>ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub</Text>
                  </Text>
                  <CodeBox text={`${draft.hostKey.type}\n${draft.hostKey.fingerprint}`} />
                </View>

                {error ? <Banner tone="error" message={error} /> : null}
                <View style={s.buttons}>
                  <Button label={tr('m.envs.trust')} variant="primary" block loading={busy} onPress={trust} />
                  <Button label={tr('common.actions.back')} variant="ghost" block disabled={busy} onPress={back} />
                </View>
              </>
            )}
      </ScreenScroll>
    </ListGround.Provider>
  )
}

const useStyles = makeStyles(() => ({
  part: { gap: space[2], marginBottom: space[2] },
  buttons: { gap: space[2] },
}))

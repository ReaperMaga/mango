import { useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import * as Linking from 'expo-linking'
import { envPath } from '~/utils/envPath'
import { newSignIn, pageName, readSignIn } from '~/utils/envSignIn'
import { useT } from '@/i18n'
import { loreServer, type Setup } from '@/remote/sessions'
import { AGENT_HOME } from '@/remote/shell'
import type { Env } from '@/remote/types'
import { useServer } from '@/state/server'
import { space } from '@/theme'
import { Banner, Button, Sheet, Status, Text, TextField } from '@/ui'
import { CodeBox } from './EnvActions'
import { messageOf } from './names'
import { Terminal } from './Terminal'

/**
 * Lore's own sign-in inside an environment (the desktop's Lore row): which server, then its terminal. The CLI has no
 * browser there, so the page and the code it prints are offered above it. Mango never sees a credential.
 */
export function LoreSignIn({ env, instance, onClose }: { env: Env; instance: string; onClose: () => void }) {
  const tr = useT()
  const known = useServer(st => st.seen?.lore ?? '')
  const [server, setServer] = useState(known)
  const [error, setError] = useState<string | null>(null)
  /** Counts the tries, so that each has a terminal of its own. */
  const [run, setRun] = useState<{ setup: Setup; attempt: number } | null>(null)
  const [code, setCode] = useState<number | null | undefined>(undefined)
  const said = useRef(newSignIn())
  const [page, setPage] = useState<{ link: string | null; code: string | null }>({ link: null, code: null })
  useEffect(() => { void useServer.getState().load() }, [])

  const start = () => {
    try {
      const lore = loreServer(server)
      said.current = newSignIn()
      setPage({ link: null, code: null })
      setCode(undefined)
      setError(null)
      setRun(r => ({ setup: { lore, action: 'login' }, attempt: (r?.attempt ?? 0) + 1 }))
    } catch (e) {
      setError(messageOf(e))
    }
  }
  const read = (chunk: string) => {
    readSignIn(said.current, chunk)
    const { link, code: asked } = said.current
    // Printed by a program in the environment: opened only over https and by a tap that names the page.
    setPage({ link: link && /^https:\/\//i.test(link) ? link : null, code: asked })
  }
  const place = env.joined ? env.name : tr('envs.place.where', { instance, host: env.name })

  return (
    <Sheet visible size={run ? 'large' : 'auto'} title={tr('m.server.loreTitle')} onClose={onClose}>
      <View style={{ gap: space[4] }}>
        {!run
          ? (
              <>
                <Text variant="bodySm" tone="muted">{tr('m.server.loreHint', { place })}</Text>
                <TextField
                  label={tr('m.server.lore')}
                  value={server}
                  onChangeText={(v) => { setServer(v); setError(null) }}
                  onSubmitEditing={start}
                  returnKeyType="go"
                  placeholder="lores://lore.example.com:41337"
                  mono
                  autoCapitalize="none"
                  autoCorrect={false}
                  spellCheck={false}
                  keyboardType="url"
                  error={error}
                />
                <Button label={tr('common.actions.signIn')} variant="primary" block disabled={!server.trim()} onPress={start} />
              </>
            )
          : (
              <>
                {code === undefined
                  ? page.link
                    ? (
                        <>
                          {page.code ? <><Text variant="bodySm" tone="muted">{tr('m.server.loreCode')}</Text><CodeBox text={page.code} /></> : null}
                          <Button label={tr('m.server.openPage', { page: pageName(page.link) })} variant="primary" block onPress={() => { Linking.openURL(page.link!).catch(() => {}) }} />
                        </>
                      )
                    : null
                  : code === 0
                    ? <Status label={tr('agents.cli.signedIn')} tone="good" />
                    : <Banner tone="error" message={tr('agents.cli.signInUnfinished')} action={<Button label={tr('common.actions.retry')} size="sm" onPress={start} />} />}
                <Terminal
                  key={run.attempt}
                  path={envPath({ hostId: env.id, instance, dir: AGENT_HOME })}
                  setup={run.setup}
                  onOutput={read}
                  onEnd={end => setCode(end)}
                />
              </>
            )}
      </View>
    </Sheet>
  )
}

import { useCallback, useState } from 'react'
import { View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import * as Linking from 'expo-linking'
import { ExternalLink, Laptop, LogOut, Server, User } from 'lucide-react-native'
import { formatLocale, useT, type Key } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { allowPage, hostOf, isAdmin } from '@/remote/mangoCloud'
import { serverRows, type ServerRow } from '@/remote/serverEnvs'
import { ConfirmBox } from '@/screens/ConfirmBox'
import { messageOf } from '@/screens/names'
import { SettingsPage } from '@/screens/settings/SettingsPage'
import { useEnvs } from '@/state/envs'
import { useServer, type ServerAccount, type WaitingSignIn } from '@/state/server'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, EmptyState, haptic, icon, ListRow, ListSection, Sheet, Status, Text, TextField } from '@/ui'

/**
 * Settings > Mango Cloud: this phone as a client of one. Its address and a code to compare in the browser; then who is
 * signed in and the server's environments they may use, to add to this phone. Everything else is the dashboard's, a tap away.
 */
export default function ServerSettings() {
  const tr = useT()
  const { loaded, account, waiting, looking } = useServer()
  const [pulled, setPulled] = useState(false)
  useFocusEffect(useCallback(() => {
    void useServer.getState().load().then(() => useServer.getState().look())
  }, []))

  const refresh = async () => {
    setPulled(true)
    try { await useServer.getState().look() } finally { setPulled(false) }
  }
  const connected = !!account && !account.signedOut && !waiting
  return (
    <SettingsPage id="server" refreshing={pulled && looking} onRefresh={connected ? () => void refresh() : undefined}>
      {!loaded
        ? <Status label={tr('common.actions.loading')} tone="busy" />
        : waiting ? <Waiting at={waiting} /> : connected ? <Connected account={account} /> : <Connect account={account} />}
    </SettingsPage>
  )
}

/** Where the server is, or that this phone was signed out there. */
function Connect({ account }: { account: ServerAccount | null }) {
  const tr = useT()
  const s = useStyles()
  const { ended, problem, left } = useServer()
  const [address, setAddress] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const connect = async (to: string) => {
    if (busy || !to.trim()) return
    setBusy(true)
    setError(null)
    try { await useServer.getState().connect(to) } catch (e) { setError(messageOf(e)) } finally { setBusy(false) }
  }
  const failed = error ?? (problem && sayText(problem, tr))
  const notes = (
    <>
      {ended ? <Banner tone="waiting" title={tr(`m.server.${ended}`)} message={tr(`m.server.${ended}Hint`)} /> : null}
      {failed ? <Banner tone="error" message={failed} /> : null}
    </>
  )

  if (account) {
    const host = hostOf(account.url)
    return (
      <>
        <Banner
          tone="waiting"
          title={tr('m.server.signedOut')}
          message={tr('m.server.signedOutHint', { host })}
          action={<Button label={tr('m.server.again')} variant="primary" size="sm" loading={busy} onPress={() => void connect(account.url)} />}
        />
        {notes}
        <Leave account={account} />
      </>
    )
  }
  return (
    <>
      {left.length ? <Banner title={tr('m.server.leftTitle')} message={tr('m.server.left', { names: left.join(', ') })} onDismiss={() => useServer.getState().dismissLeft()} /> : null}
      {notes}
      <View style={s.top}><Text variant="bodySm" tone="muted">{tr('m.server.lede')}</Text></View>
      <TextField
        label={tr('m.server.address')}
        value={address}
        onChangeText={(v) => { setAddress(v); setError(null) }}
        onSubmitEditing={() => void connect(address)}
        returnKeyType="go"
        placeholder="mango.example.com"
        mono
        autoCapitalize="none"
        autoCorrect={false}
        spellCheck={false}
        keyboardType="url"
        textContentType="URL"
        hint={tr('m.server.addressHint')}
      />
      <Button label={tr('m.server.connect')} variant="primary" block loading={busy} disabled={!address.trim()} onPress={() => void connect(address)} />
    </>
  )
}

/** The code to compare, and the way to the page that asks for it. */
function Waiting({ at }: { at: WaitingSignIn }) {
  const tr = useT()
  const s = useStyles()
  const problem = useServer(st => st.problem)
  const [unopened, setUnopened] = useState(false)
  const url = allowPage(at.url, at.userCode)
  const time = new Date(at.expiresAt).toLocaleTimeString(formatLocale(), { hour: '2-digit', minute: '2-digit' })
  const open = () => {
    haptic('select')
    setUnopened(false)
    Linking.openURL(url).catch(() => setUnopened(true))
  }
  return (
    <>
      <View style={[s.part, s.top]}>
        <Text variant="label" accessibilityRole="header">{tr('m.server.compare')}</Text>
        <Text variant="bodySm" tone="muted">{tr('m.server.compareHint', { host: hostOf(at.url) })}</Text>
      </View>
      <Text variant="headline" selectable accessibilityLabel={tr('m.server.code', { code: [...at.userCode].join(' ') })} style={s.code}>{at.userCode}</Text>
      {unopened ? <Banner tone="error" message={tr('m.server.browserFailed', { url })} /> : null}
      <View style={s.part}>
        <Button label={tr('m.server.openBrowser')} icon={ExternalLink} variant="primary" block onPress={open} />
        <Button label={tr('common.actions.cancel')} variant="ghost" block onPress={() => void useServer.getState().cancel()} />
      </View>
      <Status label={tr('m.server.waiting', { time })} tone="busy" />
      {problem ? <Text variant="caption" tone="subtle">{sayText(problem, tr)}</Text> : null}
    </>
  )
}

const ROLE: Record<ServerAccount['me']['role'], Key> = { owner: 'm.server.owner', admin: 'm.server.admin', member: 'm.server.member' }

function Connected({ account }: { account: ServerAccount }) {
  const t = useTheme()
  const tr = useT()
  const { seen, looking, problem } = useServer()
  const { me, url } = account
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  return (
    <>
      {problem
        ? <Banner tone="error" message={sayText(problem, tr)} action={<Button label={tr('common.actions.retry')} size="sm" loading={looking} onPress={() => void useServer.getState().look()} />} />
        : null}
      <ListSection title={hostOf(url)} footer={seen && !seen.envs ? tr('m.server.forMembers') : undefined}>
        <ListRow title={me.name} subtitle={me.handle} leading={<User {...gray} />} detail={tr(ROLE[me.role])} />
        {seen?.lore ? <ListRow title={tr('m.server.lore')} subtitle={seen.lore} subtitleMono subtitleLines={2} /> : null}
        <ListRow title={tr('m.server.dashboard')} leading={<ExternalLink {...gray} />} accessory="none" onPress={() => { Linking.openURL(url).catch(() => {}) }} />
      </ListSection>
      {seen?.envs ? <Envs account={account} /> : seen || problem ? null : <Status label={tr('m.server.asking')} tone="busy" />}
      <Leave account={account} />
    </>
  )
}

/** The server's environments beside this phone's, each with the one thing to do for it. */
function Envs({ account }: { account: ServerAccount }) {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const entries = useServer(st => st.seen?.envs)
  const taking = useServer(st => st.taking)
  const envs = useEnvs(st => st.envs)
  const [failed, setFailed] = useState<{ name: string; why: string } | null>(null)
  const { rows, gone } = serverRows(entries ?? [], envs, account)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }
  const open = (id: string) => router.push({ pathname: '/env/[id]', params: { id } })

  const take = async ({ id, data }: ServerRow) => {
    setFailed(null)
    try {
      const env = await useServer.getState().take(id)
      haptic('success')
      void useEnvs.getState().refresh(env.id)
    } catch (e) {
      setFailed({ name: data.name, why: messageOf(e) })
    }
  }
  const admin = isAdmin(account.me)
  const DO: Record<Exclude<ServerRow['state'], 'here'>, { label: Key; named: Key; hint?: Key }> = {
    add: { label: 'common.actions.add', named: 'm.server.addNamed' },
    again: { label: 'm.server.letIn', named: 'm.server.letInNamed', hint: 'm.server.letInHint' },
    moved: { label: 'agents.row.update', named: 'm.server.updateNamed', hint: 'm.server.movedHint' },
  }

  if (!rows.length && !gone.length) return <EmptyState title={tr('m.server.noEnvs')} body={tr(admin ? 'm.server.noEnvsHint' : 'm.server.noEnvsGiven')} />
  return (
    <>
      {failed ? <Banner tone="error" title={tr('m.server.failed', { name: failed.name })} message={failed.why} onDismiss={() => setFailed(null)} /> : null}
      {rows.length
        ? (
            <ListSection title={tr('m.server.envs')} footer={[tr('m.server.envsHint'), admin ? tr('m.server.envsNew') : null].filter(Boolean).join(' ')}>
              {rows.map((row) => {
                const Icon = row.data.kind === 'machine' ? Laptop : Server
                const act = row.state === 'here' ? null : DO[row.state]
                return (
                  <ListRow
                    key={row.id}
                    title={row.data.name}
                    subtitle={[tr(act?.hint ?? (row.data.kind === 'machine' ? 'm.server.machine' : 'm.server.incus')), row.owner && tr('m.server.by', { name: row.owner })].filter(Boolean).join(' · ')}
                    leading={<Icon {...gray} />}
                    detail={act ? undefined : tr('m.server.here')}
                    trailing={act
                      ? <Button label={tr(act.label)} accessibilityLabel={tr(act.named, { name: row.data.name })} size="sm" loading={taking === row.id} disabled={!!taking} onPress={() => void take(row)} />
                      : undefined}
                    accessory={act ? 'none' : undefined}
                    onPress={row.env && !act ? () => open(row.env!.id) : undefined}
                  />
                )
              })}
            </ListSection>
          )
        : null}
      {gone.length
        ? (
            <ListSection title={tr('m.server.gone')} footer={tr('m.server.goneHint')}>
              {gone.map(e => <ListRow key={e.id} title={e.name} leading={<Server {...gray} />} onPress={() => open(e.id)} />)}
            </ListSection>
          )
        : null}
    </>
  )
}

/** Leaving the server: what goes, and which environments stop working with it. */
function Leave({ account }: { account: ServerAccount }) {
  const t = useTheme()
  const tr = useT()
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const names = useEnvs(st => st.envs).filter(e => e.fromServer && e.endpoint.keyId === account.keyId).map(e => e.name)
  const host = hostOf(account.url)
  const close = () => { if (!busy) setAsking(false) }

  const leave = async () => {
    setBusy(true)
    try {
      await useServer.getState().disconnect(!!error)
      haptic('success')
      setAsking(false)
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <ListSection>
        <ListRow
          title={tr('m.server.disconnect')}
          destructive
          leading={<LogOut size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
          accessory="none"
          onPress={() => { haptic('warning'); setError(null); setAsking(true) }}
        />
      </ListSection>
      <Sheet visible={asking} onClose={close} title={host}>
        <View style={{ gap: space[4] }}>
          {error ? <Banner tone="error" message={`${error} ${tr('m.server.anywayHint')}`} /> : null}
          <ConfirmBox
            title={tr('m.server.disconnectTitle', { host })}
            message={[tr('m.server.disconnectHint'), names.length ? tr('m.server.staying', { names: names.join(', ') }, names.length) : null].filter(Boolean).join(' ')}
            keepLabel={tr('common.actions.cancel')}
            actionLabel={tr(error ? 'm.server.anyway' : 'm.server.disconnectNow')}
            busy={busy}
            onKeep={close}
            onConfirm={() => void leave()}
          />
        </View>
      </Sheet>
    </>
  )
}

const useStyles = makeStyles(() => ({
  part: { gap: space[2] },
  /** Text right under the sections' bar, which a heading's own space would otherwise keep off it. */
  top: { paddingTop: space[2] },
  code: { textAlign: 'center', paddingVertical: space[2] },
}))

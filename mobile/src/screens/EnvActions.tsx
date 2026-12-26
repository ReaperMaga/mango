import { useCallback, useEffect, useRef, useState } from 'react'
import { useWindowDimensions, View } from 'react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import * as Clipboard from 'expo-clipboard'
import { Copy, KeyRound, LogOut, Pencil, RefreshCw, Trash2 } from 'lucide-react-native'
import { AGENTS, type AgentId } from '~/types/chat'
import { useT } from '@/i18n'
import { sayText } from '@/i18n/ofText'
import { ssh } from '@/ssh'
import { makeStyles, space, useTheme } from '@/theme'
import {
  Banner, Button, DRAWN, haptic, height, icon, line, ListRow, ListSection, RipenessDot, Sheet, Status, Strip, Text, TextField, type DotStatus, type StatusTone,
} from '@/ui'
import { backend } from '@/remote'
import type { AgentAuth } from '@/remote/auth'
import type { Env } from '@/remote/types'
import { hostOf } from '@/remote/mangoServer'
import { isOwner } from '@/remote/shell'
import { useEnvs } from '@/state/envs'
import { isCutOff, useServer } from '@/state/server'
import { useNetwork } from '@/state/network'
import { ConfirmBox } from './ConfirmBox'
import { envNext, instanceOf, type EnvStep } from './envNext'
import { connectionWord, dayText, messageOf, OFFLINE, reconnectingText } from './names'

/** What the pages of an environment share: the line that says what is next, a fact, a box with a key in it, and the sheet that changes one. */

/**
 * What is next for an environment, or for one instance of a server, while its page is open. Its agents' sign-ins are read
 * once per visit and again when it is pulled down: until they are here, or when they can't be read, the page says nothing about them.
 */
export function useNextStep(env: Env | null, instance: string | null, retry: () => Promise<void>) {
  const id = env?.id ?? ''
  const status = useEnvs(st => st.status[id])
  const instances = useEnvs(st => st.instances[id])
  const online = useNetwork(st => st.online)
  const cut = useServer(st => !!env && isCutOff(env, st))
  const [agents, setAgents] = useState<AgentAuth[] | null>(null)
  const [retrying, setRetrying] = useState(false)
  const [visit, setVisit] = useState(0)
  const read = useRef(0)
  useFocusEffect(useCallback(() => { setVisit(v => v + 1) }, []))
  const at = instanceOf(instance, instances)

  const up = online !== false && (status?.state === 'ok' || status?.state === 'checking')
    && !!at && instances?.find(i => i.name === at)?.state === 'running'
  useEffect(() => {
    if (!up || !env || !at || read.current === visit) return
    read.current = visit
    backend.agentAuth(env, at).then(setAgents, () => {})
  }, [up, env, at, visit])

  const fresh = env ? envNext({ env, cut, online, status, instances, instance, agents, now: Date.now() }) : null
  // While it is tried again the line stays, with its button at work, instead of going and coming back.
  const last = useRef(fresh)
  if (!retrying) last.current = fresh
  const again = async () => {
    setRetrying(true)
    try { await retry() } finally { setRetrying(false) }
  }
  /** Pulled down: everything of the page again, its sign-ins too. */
  const refresh = async () => {
    setVisit(v => v + 1)
    await retry()
  }
  return { step: retrying ? last.current : fresh, retrying, again, refresh }
}

const DOT: Record<EnvStep['kind'], DotStatus> = {
  offline: 'idle', reconnecting: 'running', unreachable: 'error', ended: 'waiting', cut: 'waiting', gone: 'waiting', stopped: 'idle', moving: 'running', install: 'waiting', sign: 'waiting',
}

/** The one line that says what is next, with the button that does it (the desktop's `EnvStrip`). */
export function NextStrip({ env, instance, step, retrying, starting, onRetry, onStart }: {
  env: Env
  /** The instance the page is about; null on the page of a server. */
  instance: string | null
  step: EnvStep
  retrying: boolean
  /** It is being started. */
  starting: boolean
  onRetry: () => void
  onStart: (instance: string) => void
}) {
  const tr = useT()
  const s = useStyles()
  const router = useRouter()
  const name = env.joined ? env.name : instance ?? env.name
  const owner = isOwner(env)
  const from = env.joined?.sharedFrom

  const say = ((): { title: string; detail?: string } => {
    switch (step.kind) {
      case 'offline': return { title: OFFLINE.title, detail: OFFLINE.message }
      case 'reconnecting': return { title: reconnectingText([env.name]) }
      case 'unreachable': return { title: tr('envs.instance.unreachable', { name: env.name }) }
      case 'ended': return { title: tr('envs.instance.expired', { day: dayText(step.at) }), detail: from ? tr('m.envs.askNew', { from }) : undefined }
      case 'cut': return { title: tr('m.server.cut'), detail: tr('m.server.cutHint', { host: hostOf(env.fromServer?.url ?? '') }) }
      case 'gone': return { title: tr('envs.instance.gone', { host: env.name }) }
      case 'stopped': return { title: tr(step.broken ? 'envs.next.broken' : 'envs.next.stopped') }
      case 'moving': return { title: tr(`envs.status.${step.to}`) }
      case 'install': return { title: tr('m.tools.noAgents'), detail: owner ? undefined : tr('m.envs.ownerInstalls') }
      case 'sign': {
        const [a, b] = step.agents.map(x => AGENTS[x].name)
        return { title: tr('envs.next.sign', { names: b ? tr('m.tools.and', { a: a!, b }) : a! }) }
      }
    }
  })()

  /** To the one agent there is something to do for; several to choose from are a list. */
  const agents = (at: string, only?: AgentId) => router.push(only
    ? { pathname: '/settings/agent', params: { agent: only, env: env.id, instance: at } }
    : { pathname: '/settings/agents', params: { env: env.id, instance: at } })
  const button = (() => {
    switch (step.kind) {
      case 'unreachable':
      case 'gone': return <Button label={tr('envs.common.checkAgain')} size="sm" loading={retrying} onPress={onRetry} />
      case 'ended': return <Button label={tr('envs.instance.joinNew')} size="sm" variant="primary" onPress={() => router.push('/join')} />
      case 'cut': return <Button label={tr('common.actions.open')} accessibilityHint={tr('settings.nav.server')} size="sm" variant="primary" onPress={() => router.push('/settings/server')} />
      case 'stopped': return owner ? <Button label={tr('envs.instance.start')} size="sm" variant="primary" loading={starting} onPress={() => onStart(step.instance)} /> : null
      case 'install': return owner ? <Button label={tr('common.actions.install')} size="sm" variant="primary" onPress={() => agents(step.instance)} /> : null
      case 'sign': return <Button label={tr('common.actions.signIn')} size="sm" variant="primary" onPress={() => agents(step.instance, step.agents.length === 1 ? step.agents[0] : undefined)} />
      default: return null
    }
  })()

  // What failed is said in full and can be copied; a strip keeps to three lines.
  const why = step.kind === 'unreachable' && step.why ? sayText(step.why, tr) : null
  return (
    <View style={s.next}>
      <Strip {...say} leading={<RipenessDot status={DOT[step.kind]} size={14} />}>{button}</Strip>
      {why ? <Text variant="caption" tone="subtle" selectable>{why}</Text> : null}
    </View>
  )
}

/** A name in the navigation bar, cut off before the buttons beside it: two at each side's width, as it stands in the middle. */
export function BarTitle({ text }: { text: string }) {
  const { width } = useWindowDimensions()
  return <Text variant="label" numberOfLines={1} maxFontSizeMultiplier={1.2} accessibilityRole="header" style={{ maxWidth: width - 2 * (2 * height.row + space[4]) }}>{text}</Text>
}

/** How something stands at the end of its row: the row says it to a screen reader. */
export function StateEnd({ label, tone }: { label: string; tone: StatusTone }) {
  const s = useStyles()
  return <View style={s.shrink} {...DRAWN}><Status label={label} tone={tone} /></View>
}

/** One known thing about an environment (the desktop's `EnvFact`): what it is, and its value at the end of the line. */
export function Fact({ label, value, mono, tone = 'muted' }: { label: string; value: string; mono?: boolean; tone?: 'muted' | 'waiting' }) {
  const s = useStyles()
  return (
    <ListRow
      title={label}
      trailing={<Text variant={mono ? 'mono' : 'bodySm'} tone={tone} numberOfLines={mono ? 1 : 2} ellipsizeMode={mono ? 'middle' : 'tail'} selectable style={s.value}>{value}</Text>}
    />
  )
}

/** A key or a fingerprint: one flat box of machine text, and a button to copy it when it is wanted elsewhere. */
export function CodeBox({ text, copy }: { text: string; copy?: string }) {
  const s = useStyles()
  const tr = useT()
  const [copied, setCopied] = useState(false)
  return (
    <View style={s.code}>
      <View style={s.box}><Text variant="mono" selectable>{text}</Text></View>
      {copy
        ? (
            <Button
              label={copied ? tr('common.actions.copied') : copy}
              icon={Copy}
              onPress={() => { void Clipboard.setStringAsync(text).then(() => { setCopied(true); haptic('success') }, () => {}) }}
            />
          )
        : null}
    </View>
  )
}

/**
 * What can be done to a saved environment (its page's "more" button, a long press in Settings): rename it, check its
 * connection, see this phone's key for a server again, remove it. The name, the key and the question take the place of
 * the rows. Removing deletes this phone's key for it; a shared one needs a new link after.
 */
export function EnvActions({ envId, visible, onClose, onRemoved }: {
  envId: string
  visible: boolean
  onClose: () => void
  onRemoved?: () => void
}) {
  const t = useTheme()
  const tr = useT()
  const env = useEnvs(st => st.envs.find(e => e.id === envId) ?? null)
  const status = useEnvs(st => st.status[envId])
  const [step, setStep] = useState<'rename' | 'key' | 'remove' | null>(null)
  const [name, setName] = useState('')
  const [publicKey, setPublicKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState(false)

  useEffect(() => { if (visible) { setStep(null); setError(null) } }, [visible, envId])

  if (!env) return null
  const shared = !!env.joined && !env.fromServer
  const word = connectionWord(env, status)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const save = async () => {
    if (!name.trim()) return
    try {
      if (name.trim() !== env.name) {
        await useEnvs.getState().rename(env.id, name)
        haptic('success')
      }
      onClose()
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const showKey = async () => {
    setPublicKey(null)
    setError(null)
    setStep('key')
    try {
      const line = await ssh.publicKey(env.endpoint.keyId)
      if (line) setPublicKey(line)
      else setError(tr('m.envs.keyMissing'))
    } catch (e) {
      setError(messageOf(e))
    }
  }

  const remove = async () => {
    setRemoving(true)
    setError(null)
    try {
      await useEnvs.getState().remove(env.id)
      haptic('success')
      onClose()
      onRemoved?.()
    } catch (e) {
      setError(messageOf(e))
    } finally {
      setRemoving(false)
    }
  }

  if (step === 'rename') {
    return (
      <Sheet visible={visible} onClose={onClose} title={tr('common.actions.rename')}>
        <View style={{ gap: space[4] }}>
          <TextField
            label={tr('envs.common.name')}
            value={name}
            onChangeText={(v) => { setName(v); setError(null) }}
            onSubmitEditing={save}
            returnKeyType="done"
            autoCorrect={false}
            autoFocus
            selectTextOnFocus
            error={error}
          />
          <Button label={tr('common.actions.save')} variant="primary" block disabled={!name.trim()} onPress={save} />
        </View>
      </Sheet>
    )
  }

  if (step === 'key') {
    return (
      <Sheet visible={visible} onClose={onClose} title={tr('m.envs.key')}>
        <View style={{ gap: space[4] }}>
          {error ? <Banner tone="error" message={error} /> : null}
          {publicKey
            ? (
                <>
                  <Text variant="bodySm" tone="muted">{tr('m.envs.keyHint', { user: env.endpoint.user, host: env.endpoint.host })}</Text>
                  <CodeBox text={publicKey} copy={tr('m.envs.copyKey')} />
                </>
              )
            : null}
        </View>
      </Sheet>
    )
  }

  // The question takes the place of the rows, as a dialog takes the place of the desktop's menu.
  if (step === 'remove') {
    return (
      <Sheet visible={visible} onClose={() => { if (!removing) onClose() }} title={env.name}>
        <View style={{ gap: space[4] }}>
          {error ? <Banner tone="error" message={error} /> : null}
          <ConfirmBox
            title={tr(shared ? 'envs.instance.leaveTitle' : 'envs.server.removeTitle', { name: env.name })}
            message={env.fromServer ? tr('m.server.removeHint') : shared ? `${tr('envs.instance.leaveBody')} ${tr('m.envs.leaveNote')}` : `${tr('envs.server.removeBody')} ${tr('m.envs.removeKey')}`}
            actionLabel={tr(shared ? 'envs.instance.leave' : 'envs.server.remove')}
            busy={removing}
            onKeep={() => setStep(null)}
            onConfirm={() => void remove()}
          />
        </View>
      </Sheet>
    )
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={env.name}>
      <ListSection>
        <ListRow
          title={tr('envs.instance.rename')}
          leading={<Pencil {...gray} />}
          accessory="none"
          onPress={() => { setName(env.name); setError(null); setStep('rename') }}
        />
        <ListRow
          title={tr('m.envs.check')}
          leading={<RefreshCw {...gray} />}
          trailing={<StateEnd {...word} />}
          accessibilityLabel={`${tr('m.envs.check')}, ${word.label}`}
          accessory="none"
          disabled={status?.state === 'checking'}
          onPress={() => { void useEnvs.getState().check(env.id).catch(() => {}) }}
        />
        {env.server && !env.fromServer ? <ListRow title={tr('m.envs.key')} leading={<KeyRound {...gray} />} onPress={() => void showKey()} /> : null}
      </ListSection>
      <ListSection>
        <ListRow
          title={tr(shared ? 'envs.instance.leaveMore' : 'envs.server.removeMore')}
          destructive
          leading={shared ? <LogOut {...gray} /> : <Trash2 {...gray} />}
          accessory="none"
          onPress={() => { haptic('warning'); setError(null); setStep('remove') }}
        />
      </ListSection>
    </Sheet>
  )
}

const useStyles = makeStyles(t => ({
  next: { gap: space[2] },
  shrink: { flexShrink: 1 },
  value: { flexShrink: 1, textAlign: 'right' },
  code: { gap: space[2] },
  box: {
    padding: space[3],
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    borderWidth: line.box,
    borderColor: t.colors.line,
    backgroundColor: t.colors.bgInset,
  },
}))

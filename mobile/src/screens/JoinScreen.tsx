import { useEffect, useMemo, useRef, useState } from 'react'
import { Linking, Platform, View } from 'react-native'
import { Stack, useRouter } from 'expo-router'
import { CameraView, useCameraPermissions } from 'expo-camera'
import * as Clipboard from 'expo-clipboard'
import { ClipboardPaste, QrCode, ScanLine } from 'lucide-react-native'
import { useT } from '@/i18n'
import { makeStyles, space, useTheme } from '@/theme'
import { Banner, Button, haptic, icon, line, ListSection, Spinner, Text, TextField } from '@/ui'
import { ListGround } from '@/ui/List'
import { joinLinkOf } from '@/remote/shareLink'
import { syncEnv } from '@/remote/chatSync'
import { useEnvs } from '@/state/envs'
import { Fact } from './EnvActions'
import { HeaderButton, ScreenScroll } from './Screen'
import { expiryText, linkProblem, messageOf } from './names'

/**
 * Joining an environment someone shared: scan the QR code Mango shows on the computer, or paste
 * its `mango://join/…` link (a deep link lands here with it filled in). The link is read before
 * anything is saved, so the person sees what they are joining (the environment, who shared it,
 * where it connects, until when) and can name it; then "Join" saves it with the link's key.
 */
export function JoinScreen({ initialLink, scan = false }: { initialLink?: string; scan?: boolean }) {
  const s = useStyles()
  const tr = useT()
  const router = useRouter()
  const envs = useEnvs(st => st.envs)
  const [link, setLink] = useState(initialLink ?? '')
  const [name, setName] = useState('')
  const [joining, setJoining] = useState(false)
  const [joinError, setJoinError] = useState<string | null>(null)
  const [pasteNote, setPasteNote] = useState<string | null>(null)
  const [camera, setCamera] = useState(scan && !initialLink)

  // What the link would join, or why it can't be read. Recomputed as the saved list changes ("already joined").
  const read = useMemo(() => {
    if (!link.trim()) return null
    try {
      return { preview: useEnvs.getState().previewLink(link), error: null }
    } catch (e) {
      return { preview: null, error: linkProblem(link, messageOf(e)) }
    }
  }, [link, envs, tr]) // eslint-disable-line react-hooks/exhaustive-deps
  const preview = read?.preview ?? null
  const expired = preview?.expiresAt != null && preview.expiresAt <= Date.now()

  const paste = async (quiet: boolean) => {
    try {
      const text = (await Clipboard.getStringAsync()).trim()
      const found = joinLinkOf(text)
      if (found) { setLink(found); setPasteNote(null); setCamera(false) }
      else if (!quiet) setPasteNote(tr('m.envs.noLinkCopied'))
    } catch {
      if (!quiet) setPasteNote(tr('m.envs.clipboardFailed'))
    }
  }

  // Opened to paste: take a share link straight from the clipboard when there is one.
  useEffect(() => {
    if (initialLink || scan) return
    void Clipboard.hasStringAsync().then((has) => { if (has) void paste(true) }, () => {})
  }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const join = async () => {
    if (joining) return
    setJoining(true)
    setJoinError(null)
    try {
      const env = await useEnvs.getState().join(link, name)
      haptic('success')
      // Connect and pull its chats in the background while the env screen opens.
      void useEnvs.getState().refresh(env.id)
      if (env.joined) void syncEnv({ hostId: env.id, instance: env.joined.instance }).catch(() => {})
      router.back()
      router.push({ pathname: '/env/[id]', params: { id: env.id } })
    } catch (e) {
      setJoinError(messageOf(e).replace(/\.$/, ''))
      haptic('warning')
    } finally {
      setJoining(false)
    }
  }

  return (
    <ListGround.Provider value="raised">
      <Stack.Screen options={{ headerLeft: () => <HeaderButton label={tr('common.actions.cancel')} onPress={() => router.back()} /> }} />
      <ScreenScroll raised>
        {preview
          ? (
              <>
                <ListSection>
                  <Fact label={tr('envs.tool.title')} value={preview.instance} />
                  {preview.sharedFrom ? <Fact label={tr('envs.join.sharedFrom')} value={preview.sharedFrom} /> : null}
                  <Fact label={tr('envs.common.connectsTo')} value={preview.endpoint} mono />
                  <Fact label={tr('envs.common.accessEnds')} value={expiryText(preview.expiresAt)} tone={expired ? 'waiting' : 'muted'} />
                </ListSection>
                {expired
                  ? <Text variant="bodySm" tone="muted" accessibilityRole="alert">{tr('envs.join.expiredNote')}</Text>
                  : (
                      <>
                        {preview.alreadyJoined ? <Text variant="bodySm" tone="muted">{tr('envs.join.already')}</Text> : null}
                        <TextField
                          label={tr('envs.common.name')}
                          note={tr('envs.join.optional')}
                          value={name}
                          onChangeText={setName}
                          placeholder={preview.instance}
                          autoCorrect={false}
                          returnKeyType="join"
                          onSubmitEditing={() => { void join() }}
                        />
                      </>
                    )}
                {joinError ? <Banner tone="error" message={tr('envs.join.failed', { error: joinError })} /> : null}
                <View style={s.buttons}>
                  {expired ? null : <Button label={tr('envs.join.submit')} variant="primary" block loading={joining} onPress={join} />}
                  <Button label={tr('m.envs.otherLink')} variant={expired ? 'primary' : 'ghost'} block disabled={joining} onPress={() => { setLink(''); setJoinError(null) }} />
                </View>
              </>
            )
          : (
              <>
                <Scanner
                  active={camera}
                  onStart={() => setCamera(true)}
                  onScanned={(data) => { setLink(data); setCamera(false); haptic('success') }}
                />
                <View style={s.paste}>
                  <TextField
                    label={tr('m.envs.orPaste')}
                    value={link}
                    onChangeText={(v) => { setLink(v); setPasteNote(null) }}
                    placeholder="mango://join/…"
                    mono
                    multiline
                    autoCapitalize="none"
                    autoCorrect={false}
                    spellCheck={false}
                    error={read?.error ?? pasteNote}
                  />
                  <Button label={tr('m.envs.paste')} icon={ClipboardPaste} onPress={() => paste(false)} />
                </View>
              </>
            )}
      </ScreenScroll>
    </ListGround.Provider>
  )
}

/**
 * The QR scanner: off until asked for (the camera prompt comes only when the person wants it),
 * then the camera with the permission's every state handled. A code that isn't a share link is
 * named, and scanning goes on.
 */
function Scanner({ active, onStart, onScanned }: { active: boolean; onStart: () => void; onScanned: (link: string) => void }) {
  const t = useTheme()
  const s = useStyles()
  const tr = useT()
  const [permission, request] = useCameraPermissions()
  const [note, setNote] = useState<string | null>(null)
  const busy = useRef(false)

  useEffect(() => {
    if (active && permission && !permission.granted && permission.canAskAgain) void request()
  }, [active, permission?.granted]) // eslint-disable-line react-hooks/exhaustive-deps

  if (!active) {
    return (
      <View style={[s.frame, s.idle]}>
        <QrCode size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
        <Text variant="bodySm" tone="muted" style={s.center}>{tr('m.envs.scanHint')}</Text>
        <Button label={tr('m.home.scan')} variant="primary" icon={ScanLine} onPress={onStart} style={s.centered} />
      </View>
    )
  }

  if (!permission) {
    return <View style={[s.frame, s.idle]}><Spinner size={18} label={tr('m.envs.startingCamera')} /></View>
  }

  if (!permission.granted) {
    return (
      <View style={[s.frame, s.idle]}>
        <Text variant="label" style={s.center}>{tr('m.envs.needsCamera')}</Text>
        <Text variant="bodySm" tone="muted" style={s.center}>{tr(permission.canAskAgain ? 'm.envs.cameraUse' : 'm.envs.cameraOff')}</Text>
        {permission.canAskAgain || Platform.OS === 'web'
          ? <Button label={tr('m.envs.allowCamera')} variant="primary" onPress={() => { void request() }} style={s.centered} />
          : <Button label={tr('m.envs.openSettings')} onPress={() => { void Linking.openSettings() }} style={s.centered} />}
      </View>
    )
  }

  return (
    <View style={s.cameraWrap}>
      <View style={[s.frame, s.square]}>
        <CameraView
          style={s.camera}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={({ data }) => {
            if (busy.current) return
            const found = joinLinkOf(data)
            if (found) { busy.current = true; onScanned(found); return }
            setNote(tr('m.envs.notACode'))
          }}
          onMountError={e => setNote(tr('m.envs.cameraFailed', { why: e.message }))}
        />
      </View>
      <Text variant="caption" tone={note ? 'error' : 'subtle'} style={s.center} accessibilityLiveRegion="polite">
        {note ?? tr('m.envs.pointCamera')}
      </Text>
    </View>
  )
}

const useStyles = makeStyles(t => ({
  buttons: { gap: space[2] },
  paste: { gap: space[2] },
  cameraWrap: { gap: space[2] },
  frame: {
    width: '100%',
    borderRadius: t.radius.lg,
    borderCurve: 'continuous',
    overflow: 'hidden',
    backgroundColor: t.colors.bgInset,
    borderWidth: line.box,
    borderColor: t.colors.line,
  },
  /** The live camera: a square viewfinder. */
  square: { aspectRatio: 1, maxHeight: 340, alignSelf: 'center' },
  /** Before the camera starts: a compact panel that asks for it. */
  idle: { alignItems: 'center', justifyContent: 'center', gap: space[3], paddingVertical: space[8], paddingHorizontal: space[6] },
  centered: { alignSelf: 'center' },
  camera: { flex: 1 },
  center: { textAlign: 'center' },
}))

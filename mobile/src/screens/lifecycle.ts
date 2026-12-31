import { useEffect } from 'react'
import { AppState, Platform, type AppStateStatus } from 'react-native'
import Constants from 'expo-constants'
import { addNetworkStateListener, getNetworkStateAsync, type NetworkState } from 'expo-network'
import { create } from 'zustand'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { nameDevice, useServer } from '@/state/server'
import { setStatusHook, useThreads } from '@/state/threads'
import { useLinks } from '@/state/links'
import { useReleases } from '@/state/releases'
import { notifyChange } from '@/notify'
import { setApprovalRules } from '@/agents/turn'
import { usePrefs } from '@/state/prefs'
import { backend } from '@/remote'
import { deviceWords } from '@/device'
import { envOf, flushRemoteChats, syncEnv } from '@/remote/chatSync'
import type { EnvRemote } from '@/remote/types'
import { stopDictation } from '@/voice'
import { createCatchUp, watchNetwork, type NetworkSnapshot, type NetworkSource } from './connectivity'

/**
 * The app's life around its data: read the saved environments and chats once, save before iOS
 * suspends the app, and catch up when it comes back or the network does. Connections die while
 * the app is in the background or the network changes, so a network change drops them
 * (`backend.reset`): agent runs in environments keep working there and attach again
 * (`backend.reconnectNow`), and what other computers wrote is pulled, what is pending here sent.
 * A dictation in progress stops on the way out.
 */

/** Every environment instance some chat here lives in. */
function instancesWithChats(): EnvRemote[] {
  const seen = new Map<string, EnvRemote>()
  const envs = useEnvs.getState()
  for (const t of Object.values(useThreads.getState().threads)) {
    const at = envOf(t.projectPath)
    if (at && envs.byId(at.hostId)) seen.set(`${at.hostId}/${at.instance}`, at)
  }
  return [...seen.values()]
}

/** Pull the chats of every instance this phone has chats in (failures stay quiet: offline is normal). */
export function syncChatsEverywhere(): Promise<void> {
  return Promise.all(instancesWithChats().map(at => syncEnv(at).catch(() => {}))).then(() => useThreads.getState().resumeRuns())
}

/** Check every saved environment's connection, side by side. */
export function checkAllEnvs(): Promise<void> {
  const envs = useEnvs.getState()
  return Promise.all(envs.envs.map(e => envs.check(e.id).catch(() => {}))).then(() => {})
}

/**
 * Refresh everything a person can see on Home: each env's instances and projects, then the chats
 * of every running instance (pull to refresh).
 */
export async function refreshAll(): Promise<void> {
  const envs = useEnvs.getState()
  await Promise.all(envs.envs.map(async (e) => {
    await envs.refresh(e.id)
    const running = (useEnvs.getState().instances[e.id] ?? []).filter(i => i.state === 'running')
    await Promise.all(running.map(i => syncEnv({ hostId: e.id, instance: i.name }).catch(() => {})))
  }))
}

/**
 * Catch up on the way back from the background, keeping healthy connections. Reset when the
 * network returns or changes interface. Offline, only the dead connections are dropped.
 */
export const catchUp = createCatchUp({
  reset: () => backend.reset(),
  reconnectNow: () => backend.reconnectNow(),
  checkAllEnvs,
  syncChatsEverywhere,
  flushRemoteChats,
  online: () => useNetwork.getState().online,
})

/** Catch up, then read again the pull requests, releases and check logs that failed while the network was gone. */
function catchUpAndRetry(reason: 'foreground' | 'network'): Promise<void> {
  return catchUp(reason).then(() => {
    if (useNetwork.getState().online === false) return
    // Whether this phone is still signed in at its Mango Cloud; a waiting sign-in asks by itself.
    void useServer.getState().look()
    useLinks.getState().retryFailed()
    useReleases.getState().retryFailed()
  })
}

const snapshot = (s: NetworkState): NetworkSnapshot => ({
  // Connected to a network, and not known to be cut off from the internet.
  online: s.isConnected === undefined ? null : !!s.isConnected && s.isInternetReachable !== false,
  kind: String(s.type ?? 'UNKNOWN'),
})

/** The system's network state (NWPathMonitor on iOS, through expo-network). */
const systemNetwork: NetworkSource = {
  current: () => getNetworkStateAsync().then(snapshot),
  subscribe(listener) {
    const sub = addNetworkStateListener(s => listener(snapshot(s)))
    return () => sub.remove()
  },
}

/** The environments were asked for their projects and chats once since the app started (some perhaps in vain). */
export const useCaughtUp = create<{ once: boolean }>(() => ({ once: false }))

// iOS gives only the kind of device since version 16; Android its model.
nameDevice(() => Constants.deviceName?.trim().slice(0, 60) || deviceWords(Platform.OS).device)

let started: Promise<void> | null = null

/**
 * Load the saved envs, then the chats (which starts the sync), then catch up with the environments:
 * their instances and projects, and the chats of every running instance, so Home is current.
 */
export function startApp(): Promise<void> {
  started ??= (async () => {
    await usePrefs.getState().load()
    setStatusHook(notifyChange)
    // The chat store decides queue or steer inside `send`: hand it the preference now and when it changes.
    useThreads.getState().setFollowUp(usePrefs.getState().followUp)
    setApprovalRules(usePrefs.getState().rules, usePrefs.getState().projectRules)
    usePrefs.subscribe((now, before) => {
      if (now.rules !== before.rules || now.projectRules !== before.projectRules) setApprovalRules(now.rules, now.projectRules)
      if (now.followUp !== before.followUp) useThreads.getState().setFollowUp(now.followUp)
    })
    await useEnvs.getState().load()
    await useThreads.getState().load()
    void useServer.getState().look()
    void refreshAll().catch(() => {}).then(() => { useCaughtUp.setState({ once: true }); return useThreads.getState().resumeRuns() })
  })()
  return started
}

/** Mounted once, in the root layout. */
export function useAppLifecycle() {
  useEffect(() => {
    void startApp()
    // iOS may come back through 'inactive', so remember the trip to the background itself.
    let away = AppState.currentState === 'background'
    const sub = AppState.addEventListener('change', (next: AppStateStatus) => {
      if (next === 'background' && !away) {
        away = true
        useServer.getState().pause()
        // iOS takes the microphone away in the background: end a dictation, keeping its words (never sending).
        stopDictation()
        // iOS may end the app any time from here: write what is pending, here and in the environments
        // (the history first: a deletion it reports queues the environment's tombstone).
        void useThreads.getState().flush().then(() => flushRemoteChats()).catch(() => {})
      } else if (next === 'active' && away) {
        away = false
        // Back from the browser: whether this phone was allowed is known now.
        useServer.getState().resume()
        void (async () => {
          await startApp()
          await catchUpAndRetry('foreground')
        })()
      }
    })
    return () => sub.remove()
  }, [])
}

/** Mounted once, in the root layout: keeps `useNetwork` current and catches up when the network is back. */
export function useNetworkWatch() {
  useEffect(() => watchNetwork(
    systemNetwork,
    s => useNetwork.getState().set(s.online, s.kind),
    () => { void startApp().then(() => catchUpAndRetry('network')) },
  ), [])
}

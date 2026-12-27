/** Where collections can be, as the dialogs name it. */

import { computed } from 'vue'
import { useAssets } from '../context.ts'
import type { PlaceId } from '../model.ts'
import { strings } from './strings.ts'

export const reasonOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

export function usePlaces() {
  const { host, store } = useAssets()
  const find = (id: PlaceId) => store.places.value.find(p => p.id === id) ?? null
  const cloud = computed(() => find('cloud'))
  const local = computed(() => find('local'))
  /** `mango.example.com`, or empty when nobody knows. */
  const cloudHost = computed(() => host.cloud?.()?.host ?? '')
  const label = (id: PlaceId) => (id === 'cloud' ? strings.cloudOn(cloudHost.value) : strings.local)
  /** This computer is not signed in to one, and the person can change that. */
  const connect = computed(() => (!cloud.value && host.connectCloud ? () => host.connectCloud!() : null))
  return { cloud, local, cloudHost, label, connect }
}

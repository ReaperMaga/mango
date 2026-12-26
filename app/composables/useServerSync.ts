import type { Ref } from 'vue'
import { useEnvironments } from '~/stores/environments'
import { useMangoServer } from '~/stores/mangoServer'
import { useWindows } from '~/stores/windows'

const EVERY_MS = 60_000
/** Coming back to the window looks again, but not on every glance away. */
const MIN_GAP_MS = 15_000

/**
 * Keeps the environments in step with the Mango Server this computer is connected to, if any: at the start, when the
 * window comes to the front, once a minute, and soon after an entry changed here. The main window does it; the others
 * follow what it saves. Call once, from setup.
 */
export function useServerSync(ready: Ref<boolean>) {
  const server = useMangoServer()
  const envs = useEnvironments()
  const win = useWindows()
  let last = 0
  let stop: (() => void) | undefined
  let gone = false
  let timer: ReturnType<typeof setInterval> | undefined
  let soon: ReturnType<typeof setTimeout> | undefined

  const look = (gap = 0) => {
    if (!win.isMain || !server.account || server.looking || Date.now() - last < gap) return
    last = Date.now()
    void server.refresh()
  }
  const onFocus = () => look(MIN_GAP_MS)

  watch(ready, async (on) => {
    if (!on || stop) return
    const off = await server.follow()
    if (gone) return off()
    stop = off
    look()
    window.addEventListener('focus', onFocus)
    timer = setInterval(() => look(MIN_GAP_MS), EVERY_MS)
  }, { immediate: true })

  watch(() => JSON.stringify(envs.hosts.map(h => [h.id, h.name, h.ssh, h.port, h.publicAddress, h.incusRemote, h.tailscale?.tags])), () => {
    if (!server.account) return
    clearTimeout(soon)
    soon = setTimeout(look, 1500)
  })

  onBeforeUnmount(() => {
    gone = true
    stop?.()
    clearInterval(timer)
    clearTimeout(soon)
    window.removeEventListener('focus', onFocus)
  })
}

import { reactive } from 'vue'
import type { HostingCli, HostingToolId } from '~/types/ipc'
import { call } from '~/composables/useBackend'

/**
 * What Mango last knew about gh, glab and the GitLab servers, shared by the GitHub and GitLab parts of
 * Settings > Version control system. Kept for the life of the window so reopening Settings shows it while
 * the fresh answer comes in.
 */
export const hostingState = reactive({
  clis: null as HostingCli[] | null,
  loading: false,
  error: null as string | null,
  hosts: null as string[] | null,
  /** Reading the GitLab servers failed. */
  hostsError: null as string | null,
})
let seq = 0

export const hostingCli = (id: HostingToolId) => hostingState.clis?.find(c => c.id === id) ?? null

export async function loadGitlabHosts() {
  try {
    hostingState.hosts = await call('gitlab_hosts', {})
  } catch (err) {
    hostingState.hostsError = err instanceof Error ? err.message : String(err)
  }
}

/** Ask both CLIs again (one call for both), then the GitLab servers (glab's sign-ins join that list). */
export async function refreshHosting(): Promise<HostingCli[] | null> {
  const n = ++seq
  hostingState.loading = true
  try {
    const clis = await call('hosting_status', {})
    if (n === seq) {
      hostingState.clis = clis
      hostingState.error = null
    }
    await loadGitlabHosts()
    return clis
  } catch (err) {
    if (n === seq) hostingState.error = err instanceof Error ? err.message : String(err)
    return null
  } finally {
    if (n === seq) hostingState.loading = false
  }
}

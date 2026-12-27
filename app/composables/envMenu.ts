import { Download, Gauge, HardDrive, LogOut, MonitorPlay, Pencil, Play, RefreshCw, RotateCw, ScrollText, Share2, Square, Trash2 } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import { t } from '~/i18n'
import { askRemove, checkAgain, type EnvAt, installTools, placeOf, power, setupMachine } from '~/composables/envActions'
import { isGuest } from '~/composables/envAccess'
import { envState } from '~/composables/envProjects'
import { toolRows } from '~/composables/envView'
import { useEnvironments } from '~/stores/environments'
import { useEnvJobs } from '~/stores/envJobs'
import { SURFACE } from '~/utils/surface'

/** What opens over an environment's page and over the tool window (EnvDialogs.vue). */
export type EnvDialogKind = 'tools' | 'unity' | 'share' | 'rename' | 'resize' | 'delete'

/** Everything that can be done to an environment as a whole, for its ⋯ menu: on its page and beside a chat. */
export function envMenu(at: EnvAt, on: { dialog: (kind: EnvDialogKind) => void; desktop: () => void; page?: () => void; log?: () => void }): MenuItem[] {
  const envs = useEnvironments()
  const jobs = useEnvJobs()
  const host = envs.host(at.hostId)
  if (!host) return []
  const inst = envs.instance(at.hostId, at.instance)
  /** Someone else's entry, on a server: they alone change it, set it up and share it further. */
  const guest = isGuest(host)
  const busy = !!envs.busy[placeOf(at)]
  const installing = !!jobs.running(placeOf(at), 'setup')
  const up = envState(at.hostId, at.instance).tone === 'ready' && !busy
  const rows = toolRows(at)
  const desktop = SURFACE.desktopViewer && rows.some(r => (r.id === 'desktop' || r.id === 'gpu-desktop') && r.component)
  const updateAll = () => installTools(at, rows.filter(r => r.component).map(r => r.id))

  const items: MenuItem[] = [
    ...(on.page ? [{ label: t('envs.menu.page'), icon: HardDrive, onSelect: on.page }] : []),
    { label: t('envs.common.checkAgain'), icon: RefreshCw, divider: !!on.page, disabled: !!envs.probing[at.hostId], onSelect: () => void checkAgain(at) },
    ...(up && rows.some(r => r.component) ? [{ label: t('envs.menu.updateAll'), icon: Download, disabled: installing, onSelect: updateAll }] : []),
    ...(desktop && up ? [{ label: t('envs.instance.openDesktop'), icon: MonitorPlay, onSelect: on.desktop }] : []),
    ...(on.log ? [{ label: t('envs.menu.log'), icon: ScrollText, onSelect: on.log }] : []),
  ]
  if (guest && (host.direct || host.machine)) return items
  if (host.direct) {
    items.push(
      { label: t('envs.instance.rename'), icon: Pencil, divider: true, onSelect: () => { envs.dialog = { kind: 'host', id: at.hostId } } },
      { label: t('envs.instance.leaveMore'), icon: LogOut, danger: true, onSelect: () => askRemove(at.hostId) },
    )
  } else if (host.machine) {
    items.push(
      { label: t('envs.common.share'), icon: Share2, divider: true, disabled: !up, onSelect: () => on.dialog('share') },
      { label: t('envs.menu.editConnection'), icon: Pencil, onSelect: () => { envs.dialog = { kind: 'host', id: at.hostId } } },
      { label: t('envs.machine.setUpAgain'), icon: RotateCw, disabled: installing, onSelect: () => void setupMachine(at.hostId) },
      { label: t('envs.menu.remove'), icon: Trash2, danger: true, divider: true, onSelect: () => askRemove(at.hostId) },
    )
  } else {
    const running = inst?.status === 'running'
    items.push(
      ...(running
        ? [
            { label: t('envs.instance.restart'), icon: RotateCw, divider: true, disabled: busy, onSelect: () => void power(at, 'restart') },
            { label: t('envs.common.stop'), icon: Square, disabled: busy, onSelect: () => void power(at, 'stop') },
          ]
        : [{ label: t('envs.instance.start'), icon: Play, divider: true, disabled: busy || !inst, onSelect: () => void power(at, 'start') }]),
      ...(guest ? [] : [{ label: t('envs.common.share'), icon: Share2, divider: true, disabled: !up, onSelect: () => on.dialog('share') }]),
      // Without its details (a stale name, or the server didn't list it) there is nothing to rename or resize, but it can still be deleted.
      { label: t('envs.instance.rename'), icon: Pencil, divider: guest, disabled: !inst || busy || installing, onSelect: () => on.dialog('rename') },
      { label: t('envs.instance.resize'), icon: Gauge, disabled: !inst || busy, onSelect: () => on.dialog('resize') },
      { label: t('envs.instance.delete'), icon: Trash2, danger: true, divider: true, disabled: busy, onSelect: () => on.dialog('delete') },
    )
  }
  return items
}

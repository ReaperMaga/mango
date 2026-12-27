import { useState } from 'react'
import { useRouter } from 'expo-router'
import { Layers, Plus, QrCode, Server } from 'lucide-react-native'
import { useT } from '@/i18n'
import { useTheme } from '@/theme'
import { Banner, Button, EmptyState, icon, ListRow, ListSection } from '@/ui'
import type { Env } from '@/remote/types'
import { useEnvs } from '@/state/envs'
import { useNetwork } from '@/state/network'
import { EnvActions, StateEnd } from '@/screens/EnvActions'
import { connectionWord, OFFLINE } from '@/screens/names'
import { SettingsPage } from '@/screens/settings/SettingsPage'

/**
 * Settings > Environments, as the desktop's first page of it: the servers added on this phone, then what others shared.
 * Each says one thing, how it stands, and opens its own page. Joining one and adding a server start below.
 */
export default function EnvironmentsSettings() {
  const t = useTheme()
  const tr = useT()
  const router = useRouter()
  const envs = useEnvs(st => st.envs)
  const loaded = useEnvs(st => st.loaded)
  const status = useEnvs(st => st.status)
  const offline = useNetwork(st => st.online === false)
  const [editing, setEditing] = useState<string | null>(null)
  const gray = { size: icon.size, strokeWidth: icon.stroke, color: t.colors.fgSubtle }

  const row = (e: Env) => {
    const word = connectionWord(e, status[e.id])
    const Icon = e.joined ? Layers : Server
    return (
      <ListRow
        key={e.id}
        title={e.name}
        leading={<Icon {...gray} />}
        trailing={<StateEnd {...word} />}
        accessibilityLabel={`${e.name}, ${word.label}`}
        a11yActions={[{ id: 'more', label: tr('envs.instance.moreActions') }]}
        onA11yAction={() => setEditing(e.id)}
        onPress={() => router.push({ pathname: '/env/[id]', params: { id: e.id } })}
        onLongPress={() => setEditing(e.id)}
      />
    )
  }
  const own = envs.filter(e => !e.joined || e.fromServer)
  const shared = envs.filter(e => e.joined && !e.fromServer)

  return (
    <SettingsPage id="environments">
      {offline && envs.length ? <Banner title={OFFLINE.title} message={OFFLINE.message} /> : null}
      {loaded && !envs.length
        ? (
            <EmptyState
              title={tr('m.home.joinTitle')}
              body={tr('m.home.joinHint')}
              action={<Button label={tr('m.home.scan')} variant="primary" icon={QrCode} onPress={() => router.push({ pathname: '/join', params: { scan: '1' } })} />}
            />
          )
        : null}
      {own.length ? <ListSection title={tr('envs.home.machines')}>{own.map(row)}</ListSection> : null}
      {shared.length ? <ListSection title={tr('envs.common.sharedWithYou')}>{shared.map(row)}</ListSection> : null}
      <ListSection>
        <ListRow title={tr('envs.home.joinShared')} titleLines={2} leading={<QrCode {...gray} />} onPress={() => router.push('/join')} />
        <ListRow title={tr('envs.common.addServer')} leading={<Plus {...gray} />} onPress={() => router.push('/add-server')} />
      </ListSection>
      {editing ? <EnvActions envId={editing} visible onClose={() => setEditing(null)} /> : null}
    </SettingsPage>
  )
}

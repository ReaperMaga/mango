<script setup lang="ts">
import { Ellipsis, ShieldCheck, UserMinus } from 'lucide-vue-next'
import type { MenuItem } from '~/types/ui'
import SettingsGroup from '~/components/settings/SettingsGroup.vue'
import SettingsSection from '~/components/settings/SettingsSection.vue'
import SettingsItem from '~/components/settings/SettingsItem.vue'
import EnvFact from '~/components/envs/EnvFact.vue'
import { useWorkspace } from '~/stores/workspace'
import { fullDateTime, longAgo, useNow } from '~/utils/time'
import { api } from '@/api/http'
import type { Invite, PersonRow, Role } from '@/api/types'
import { useSession } from '@/stores/session'
import { cap } from '@/utils/account'

definePageMeta({ admin: true })
const { t } = useI18n()
useTitle(() => t('dashboard.nav.people'))
const session = useSession()
const ws = useWorkspace()
const now = useNow()

const { data, error, loading, load } = useRead(async () => {
  if (!session.admin) return null
  const [people, invites] = await Promise.all([api<PersonRow[]>('GET', '/api/people'), api<Invite[]>('GET', '/api/invites')])
  return { people, invites }
})
const { busy, error: failed, run } = useDo()
/** What came of the last change beyond the list itself. */
const note = ref<string | null>(null)

/** `unreachable`: machines that still take the keys of the person's devices. */
const change = (what: string, work: () => Promise<{ unreachable?: string[] } | null>, said?: string) => run(what, async () => {
  note.value = null
  const left = (await work())?.unreachable ?? []
  note.value = left.length ? t('dashboard.devices.left', { names: left.join(', ') }) : said ?? null
  await load()
})

const meta = (p: PersonRow) => [
  `@${p.handle}`,
  t(`dashboard.people.via.${p.via}`),
  p.github && t('dashboard.people.github', { login: p.github.login }),
  p.id === session.me?.id ? null : p.lastSeenAt ? t('dashboard.people.seen', { ago: longAgo(p.lastSeenAt, now.value) }) : t('dashboard.people.never'),
]
const roles = computed(() => (['admin', 'member'] as const).map(value => ({ value, label: t(`dashboard.roles.${value}`) })))
/** The owner stays the owner, and nobody changes themselves. */
const fixed = (p: PersonRow) => p.role === 'owner' || p.id === session.me?.id

function askRole(p: PersonRow, role: Role) {
  if (role === p.role) return
  ws.confirm = {
    title: t('dashboard.people.roleTitle', { name: p.name, role: t(`dashboard.roles.as${cap(role)}`) }),
    body: role === 'admin' ? t('dashboard.people.roleUp') : t('dashboard.people.roleDown'),
    label: t('dashboard.people.roleAction'),
    run: () => void change(p.id, () => api('PATCH', `/api/people/${p.id}`, { role })),
  }
}
const menu = (p: PersonRow): MenuItem[] => [
  ...(p.via === 'github-org' ? [{ label: t('dashboard.people.keep'), icon: ShieldCheck, onSelect: () => void change(p.id, () => api('PATCH', `/api/people/${p.id}`, { keep: true }), t('dashboard.people.kept', { name: p.name })) }] : []),
  {
    label: t('dashboard.people.remove'),
    icon: UserMinus,
    danger: true,
    divider: p.via === 'github-org',
    onSelect: () => {
      ws.confirm = {
        title: t('dashboard.people.removeTitle', { name: p.name }),
        body: t('dashboard.people.removeBody'),
        label: t('dashboard.people.removeAction'),
        danger: true,
        run: () => void change(p.id, () => api('DELETE', `/api/people/${p.id}`)),
      }
    },
  },
]

const inviting = ref(false)
function takeBack(i: Invite) {
  ws.confirm = {
    title: t('dashboard.people.takeBackTitle', { label: i.label }),
    body: t('dashboard.people.takeBackBody'),
    label: t('dashboard.people.takeBack'),
    danger: true,
    run: () => void change(i.id, () => api('DELETE', `/api/invites/${i.id}`)),
  }
}
</script>

<template>
  <AdminOnly>
    <SettingsSection :title="t('dashboard.nav.people')" :description="t('dashboard.people.text')">
      <template #actions><UiButton variant="primary" @click="inviting = true">{{ t('dashboard.people.invite') }}</UiButton></template>

      <PageState v-if="!data" :error="error" :busy="loading" @retry="load" />
      <template v-else>
        <div v-if="failed || note" class="m-strip" :role="failed ? 'alert' : 'status'">
          <span class="m-grow">{{ failed ? `${t('dashboard.people.failed')}. ${failed}` : note }}</span>
          <UiButton variant="ghost" @click="failed = note = null">{{ t('common.actions.close') }}</UiButton>
        </div>

        <SettingsGroup :title="t('dashboard.people.list')">
          <SettingsItem v-for="p in data.people" :key="p.id" :name="p.name" :meta="meta(p)">
            <template #name>{{ p.name }}<span v-if="p.id === session.me?.id" class="m-quiet m-small">{{ t('dashboard.people.you') }}</span></template>
            <span v-if="fixed(p)" class="m-second">{{ t(`dashboard.roles.${p.role}`) }}</span>
            <template v-else>
              <UiSelect class="pe__role" :model-value="p.role" :options="roles" :label="t('dashboard.people.role', { name: p.name })" :disabled="!!busy" @update:model-value="askRole(p, $event as Role)" />
              <UiMenu :items="menu(p)" placement="bottom-end" :width="280" :label="t('dashboard.people.more', { name: p.name })">
                <template #default="{ toggle, open }">
                  <UiIconButton :label="t('dashboard.people.more', { name: p.name })" :active="open" :disabled="!!busy" aria-haspopup="menu" :aria-expanded="open" @click="toggle"><Ellipsis /></UiIconButton>
                </template>
              </UiMenu>
            </template>
          </SettingsItem>
        </SettingsGroup>

        <SettingsGroup :title="t('dashboard.people.invites')" :note="data.invites.length ? undefined : t('dashboard.people.noInvites')">
          <SettingsItem v-for="i in data.invites" :key="i.id" :name="i.label || t(`dashboard.roles.${i.role}`)" :meta="[t(`dashboard.roles.${i.role}`), i.envs.length ? t('dashboard.people.gives', { names: i.envs.join(', ') }) : null, t('dashboard.people.expires', { when: fullDateTime(i.expiresAt) })]">
            <UiButton variant="ghost" :disabled="!!busy" @click="takeBack(i)">{{ t('dashboard.people.takeBack') }}</UiButton>
          </SettingsItem>
        </SettingsGroup>

        <SettingsGroup :title="t('dashboard.roles.title')">
          <EnvFact v-for="r in (['owner', 'admin', 'member'] as const)" :key="r" :label="t(`dashboard.roles.${r}`)" :value="t(`dashboard.roles.${r}Text`)" />
        </SettingsGroup>
      </template>
      <InviteDialog :open="inviting" @close="inviting = false" @made="load" />
    </SettingsSection>
  </AdminOnly>
</template>

<style scoped>
@media (min-width: 721px) { .m-set__c > .pe__role { width: 140px; } }
</style>

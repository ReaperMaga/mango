import { useState } from 'react'
import { AGENTS, type AgentId } from '~/types/chat'
import type { PermissionMode } from '~/agents/types'
import { useT, type Key } from '@/i18n'
import { ListRow, ListSection } from '@/ui'
import { usePrefs } from '@/state/prefs'
import { FOLLOW_UPS, HOME_VIEWS, MODES, PHONE_AGENTS, TOOL_CALLS, type FollowUp, type HomeView, type ToolCalls } from '@/state/prefsModel'
import { CommandRules } from './settings/CommandRules'
import { ModelDefaults } from './settings/ModelDefaults'
import { OptionSheet } from './OptionSheet'

const HOME: Record<HomeView, { label: Key; hint: Key }> = {
  projects: { label: 'm.settings.byProject', hint: 'm.settings.byProjectHint' },
  status: { label: 'm.settings.byStatus', hint: 'm.settings.byStatusHint' },
}
const FOLLOW: Record<FollowUp, { label: Key; hint: Key }> = {
  queue: { label: 'm.settings.queue', hint: 'm.settings.queueHint' },
  steer: { label: 'm.settings.steer', hint: 'm.settings.steerHint' },
}

/**
 * Settings > Chats (the desktop's `SettingsBehavior`): what new chats start with, the rules that answer an agent's
 * requests, what a chat shows and does with a message written meanwhile, and how Home lists the chats.
 */
export function ChatsSection() {
  const tr = useT()
  const { homeView, defaultMode, defaultAgent, toolCalls, followUp, set } = usePrefs()
  const [picking, setPicking] = useState<'home' | 'mode' | 'agent' | 'tools' | 'follow' | null>(null)
  const close = () => setPicking(null)
  return (
    <>
      <ListSection title={tr('behavior.newChats')}>
        <ListRow title={tr('behavior.agent.label')} detail={defaultAgent ? AGENTS[defaultAgent].name : tr('general.windows.ask')} onPress={() => setPicking('agent')} />
        <ListRow title={tr('behavior.permissions.label')} detail={tr(`general.modes.${defaultMode}.label`)} onPress={() => setPicking('mode')} />
      </ListSection>

      <ModelDefaults />

      <CommandRules project={null} />

      <ListSection title={tr('behavior.activity')}>
        <ListRow title={tr('behavior.toolCalls.label')} detail={tr(`behavior.toolCalls.${toolCalls}`)} onPress={() => setPicking('tools')} />
        <ListRow title={tr('m.settings.whileWorking')} titleLines={2} detail={tr(FOLLOW[followUp].label)} onPress={() => setPicking('follow')} />
      </ListSection>

      <ListSection title={tr('m.settings.home')}>
        <ListRow title={tr('m.settings.homeList')} detail={tr(HOME[homeView].label)} onPress={() => setPicking('home')} />
      </ListSection>

      <OptionSheet<AgentId | 'ask'>
        visible={picking === 'agent'}
        title={tr('behavior.agent.label')}
        options={[{ value: 'ask', label: tr('general.windows.ask') }, ...PHONE_AGENTS.map(a => ({ value: a, label: AGENTS[a].name }))]}
        value={defaultAgent ?? 'ask'}
        onChange={v => set('defaultAgent', v === 'ask' ? null : v)}
        onClose={close}
        footer={tr('behavior.agent.hint')}
      />
      <OptionSheet<PermissionMode>
        visible={picking === 'mode'}
        title={tr('behavior.permissions.label')}
        options={MODES.map(value => ({ value, label: tr(`general.modes.${value}.label`), hint: tr(`general.modes.${value}.hint`) }))}
        value={defaultMode}
        onChange={v => set('defaultMode', v)}
        onClose={close}
      />
      <OptionSheet<ToolCalls>
        visible={picking === 'tools'}
        title={tr('behavior.toolCalls.label')}
        options={TOOL_CALLS.map(value => ({ value, label: tr(`behavior.toolCalls.${value}`) }))}
        value={toolCalls}
        onChange={v => set('toolCalls', v)}
        onClose={close}
        footer={tr('behavior.toolCalls.hint')}
      />
      <OptionSheet<FollowUp>
        visible={picking === 'follow'}
        title={tr('m.settings.whileWorking')}
        options={FOLLOW_UPS.map(value => ({ value, label: tr(FOLLOW[value].label), hint: tr(FOLLOW[value].hint) }))}
        value={followUp}
        onChange={v => set('followUp', v)}
        onClose={close}
      />
      <OptionSheet<HomeView>
        visible={picking === 'home'}
        title={tr('m.settings.homeList')}
        options={HOME_VIEWS.map(value => ({ value, label: tr(HOME[value].label), hint: tr(HOME[value].hint) }))}
        value={homeView}
        onChange={v => set('homeView', v)}
        onClose={close}
      />
    </>
  )
}

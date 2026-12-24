import { useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, RefreshCw } from 'lucide-react-native'
import { AGENTS, EFFORT_LABELS, type AgentId } from '~/types/chat'
import { envPath } from '~/utils/envPath'
import { cachedCatalog, modelLabel, refreshAgentModels } from '@/agents/models'
import { modelName } from '@/chat/RunSheet'
import { useT, type Key, type Translate } from '@/i18n'
import { useTheme } from '@/theme'
import { AgentIcon, haptic, icon, IconButton, ListRow, ListSection, Sheet, Spinner, Text } from '@/ui'
import { placesOf } from '@/screens/places'
import { useEnvs } from '@/state/envs'
import { usePrefs } from '@/state/prefs'
import { modelsAcross, PHONE_AGENTS } from '@/state/prefsModel'

const effortName = (level: string, tr: Translate) => (level in EFFORT_LABELS ? tr(`chat.effort.levels.${level}` as Key) : level)

/** A model and its effort in a line: "GPT-5.5 · High". Without an effort, the model alone. */
export const runLine = (label: string, effort: string | null | undefined, tr: Translate) =>
  [modelName(label, tr), effort && effortName(effort, tr)].filter(Boolean).join(' · ')

/** Settings > Chats: a row per agent with the model and effort its new chats start with, and the sheet that sets them. */
export function ModelDefaults() {
  const t = useTheme()
  const tr = useT()
  const own = usePrefs(st => st.chatDefaults)
  const envs = useEnvs(st => st.envs)
  const instances = useEnvs(st => st.instances)
  /** An agent's CLI belongs to an instance: one path stands for each. */
  const places = useMemo(() => placesOf(envs, instances).map(p => envPath({ hostId: p.env.id, instance: p.instance, dir: '/' })), [envs, instances])
  const [open, setOpen] = useState(false)
  /** Kept while the sheet slides away. */
  const [agent, setAgent] = useState<AgentId>('claude')
  const [levels, setLevels] = useState(false)
  const [reading, setReading] = useState(false)
  const [failed, setFailed] = useState(false)

  const modelsOf = (a: AgentId) => modelsAcross(places.map(p => cachedCatalog(a, p)).filter(c => c.fetchedAt).map(c => c.models), AGENTS[a].models)
  const labelOf = (a: AgentId, id: string) => modelsOf(a).find(m => m.id === id)?.label ?? modelLabel(id)

  const refresh = async () => {
    setReading(true)
    setFailed(false)
    await Promise.all(places.map(p => refreshAgentModels(agent, p, true)))
    setFailed(places.some(p => cachedCatalog(agent, p).failed))
    setReading(false)
  }

  const models = modelsOf(agent)
  const { model = '', effort = '' } = own[agent] ?? {}
  const listed = models.filter(m => m.id !== 'default')
  const entry = models.find(m => m.id === (model || 'default'))
  // A saved level the model no longer takes still shows as what it is.
  const known = entry?.efforts ?? []
  const efforts = effort && !known.includes(effort) ? [...known, effort] : known
  const set = usePrefs.getState().setChatDefaults
  const standard = tr('settings.projects.default')
  const level = effort ? effortName(effort, tr) : standard
  const Fold = levels ? ChevronUp : ChevronDown

  return (
    <>
      <ListSection title={tr('m.settings.modelAndEffort')} footer={tr('m.settings.perAgentHint')}>
        {PHONE_AGENTS.map(a => (
          <ListRow
            key={a}
            title={AGENTS[a].name}
            leading={<AgentIcon agent={a} size={icon.size} color={t.colors.fgSubtle} />}
            detail={runLine(own[a]?.model ? labelOf(a, own[a].model) : standard, own[a]?.effort, tr)}
            onPress={() => { setAgent(a); setLevels(false); setFailed(false); setOpen(true) }}
          />
        ))}
      </ListSection>
      <Sheet
        visible={open}
        onClose={() => setOpen(false)}
        title={AGENTS[agent].name}
        action={reading
          ? <Spinner label={tr('m.composer.readingModels')} />
          : places.length ? <IconButton icon={RefreshCw} label={tr('m.composer.refreshModels')} onPress={() => { void refresh() }} /> : undefined}
      >
        {efforts.length
          ? (
              <ListSection>
                <ListRow
                  title={tr('settings.projects.effort')}
                  accessory="none"
                  expanded={levels}
                  opens={false}
                  accessibilityLabel={`${tr('settings.projects.effort')}, ${level}`}
                  trailing={(
                    <>
                      <Text variant="caption" tone="subtle" numberOfLines={1}>{level}</Text>
                      <Fold size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
                    </>
                  )}
                  onPress={() => { haptic('select'); setLevels(!levels) }}
                />
                {levels
                  ? ['', ...efforts].map(e => (
                      <ListRow
                        key={e}
                        level={1}
                        title={e ? effortName(e, tr) : standard}
                        subtitle={e in EFFORT_LABELS ? tr(`chat.effort.hints.${e}` as Key) : undefined}
                        role="radio"
                        checked={e === effort}
                        accessory={e === effort ? 'check' : 'none'}
                        onPress={() => { haptic('select'); set(agent, model, e) }}
                      />
                    ))
                  : null}
              </ListSection>
            )
          : null}
        <ListSection title={tr('settings.projects.model')} footer={failed ? tr('m.composer.modelsFailed') : tr('behavior.model.hint', { agent: AGENTS[agent].name })}>
          {[
            { id: '', label: standard, hint: tr('chat.models.configured', { agent: AGENTS[agent].name }) },
            ...listed.map(m => ({ id: m.id, label: m.label, hint: undefined })),
            ...(model && !listed.some(m => m.id === model) ? [{ id: model, label: modelLabel(model), hint: tr('m.settings.notListed') }] : []),
          ].map(m => (
            <ListRow
              key={m.id}
              title={m.label}
              subtitle={m.hint}
              role="radio"
              checked={m.id === model}
              accessory={m.id === model ? 'check' : 'none'}
              onPress={() => {
                haptic('select')
                // An effort belongs to a model: another model starts from its own level.
                if (m.id !== model) set(agent, m.id, '')
              }}
            />
          ))}
        </ListSection>
      </Sheet>
    </>
  )
}

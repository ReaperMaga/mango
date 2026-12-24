import { useState, type ComponentType } from 'react'
import { ChevronDown, ChevronUp, FilePen, Map as MapIcon, RefreshCw, ShieldCheck, Zap, type LucideProps } from 'lucide-react-native'
import { AGENTS, EFFORT_LABELS, type AgentId, type AgentModel, type ContextUsage, type PermissionMode } from '~/types/chat'
import { contextLevel, contextPercent, formatTokens } from '~/agents/context'
import type { useAgentModels } from '@/agents/models'
import { t as say, useT, type Key, type Translate } from '@/i18n'
import { messagesOf } from '@/i18n/translate'
import { useTheme } from '@/theme'
import { haptic, icon, IconButton, ListRow, ListSection, Sheet, Spinner, Text, type TextTone } from '@/ui'

const mode = (id: PermissionMode, Icon: ComponentType<LucideProps>) => ({
  get label() { return say(`general.modes.${id}.label`) },
  get hint() { return say(`chat.run.modes.${id}`) },
  icon: Icon,
})

/** The four permission modes, in the desktop's words and the language shown when they are read. */
export const PERMISSION_MODES: Record<PermissionMode, { label: string; hint: string; icon: ComponentType<LucideProps> }> = {
  plan: mode('plan', MapIcon),
  ask: mode('ask', ShieldCheck),
  edits: mode('edits', FilePen),
  auto: mode('auto', Zap),
}

const levelName = (level: string, tr: Translate) => (level in EFFORT_LABELS ? tr(`chat.effort.levels.${level}` as Key) : level)

/** Mango's own words about a model by their English text; what a CLI says about its models stays as it is. */
let words: Map<string, Key> | undefined
function modelWords(text: string | undefined, agent: string, tr: Translate): string | undefined {
  if (!text) return undefined
  words ??= new Map([...messagesOf('en')].filter(([key]) => key.startsWith('chat.models.')).map(([key, value]) => [value, key as Key]))
  if (text === say('chat.models.configured', { agent }) || text === `Whatever ${agent} is configured to use`) return tr('chat.models.configured', { agent })
  const choice = `${agent}'s choice: `
  if (text.startsWith(choice)) return tr('chat.models.choice', { agent, model: text.slice(choice.length) })
  const key = words.get(text)
  return key ? tr(key) : text
}
/** A model's name as it is shown: only "Default" is Mango's word. */
export const modelName = (label: string, tr: Translate) => (label === 'Default' ? tr('chat.models.default') : label)

export interface RunSheetProps {
  visible: boolean
  onClose: () => void
  agent: AgentId
  model: string
  effort: string | null
  catalog: ReturnType<typeof useAgentModels>
  onModel?: (model: string, efforts: string[]) => void
  onEffort?: (effort: string | null) => void
  /** The chat's context window at its last reading (null: none yet). Left out: not offered. */
  context?: ContextUsage | null
  contextPending?: boolean
  onContext?: () => void
  /** "Ask another agent": writes `/ask` into the message. */
  onAsk?: () => void
}

/** How the chat's agent runs, behind the model's button: effort, how full the conversation is, the model, and asking another agent. */
export function RunSheet({ visible, onClose, agent, model, effort, catalog, onModel, onEffort, context, contextPending, onContext, onAsk }: RunSheetProps) {
  const t = useTheme()
  const tr = useT()
  const [levels, setLevels] = useState(false)
  const name = AGENTS[agent].name
  const { current } = catalog
  const efforts = current?.efforts ?? []
  const fallback = current?.defaultEffort
  const level = effort ?? fallback
  const levelText = level ? levelName(level, tr) : tr('chat.effort.default')
  const Fold = levels ? ChevronUp : ChevronDown
  const pct = context ? contextPercent(context) : null
  const tone: TextTone = context ? { ok: 'subtle', high: 'running', full: 'error' }[contextLevel(context)] as TextTone : 'subtle'
  const used = !context ? '–' : pct !== null ? `${pct}%` : tr('chat.context.tokens', { used: formatTokens(context.used) })
  const showContext = context !== undefined && !!onContext
  const close = () => { setLevels(false); onClose() }

  const row = (m: AgentModel) => (
    <ListRow
      key={m.id}
      title={modelName(m.label, tr)}
      subtitle={modelWords(m.hint, name, tr)}
      subtitleLines={2}
      accessory={m.id === model ? 'check' : 'none'}
      onPress={() => { haptic('select'); onModel?.(m.id, m.efforts ?? []) }}
    />
  )
  return (
    <Sheet
      visible={visible}
      onClose={close}
      title={name}
      action={catalog.loading
        ? <Spinner label={tr('m.composer.readingModels')} />
        : catalog.refresh && <IconButton icon={RefreshCw} label={tr('m.composer.refreshModels')} onPress={() => { void catalog.refresh?.() }} />}
    >
      {(efforts.length && onEffort) || showContext
        ? (
            <ListSection>
              {efforts.length && onEffort
                ? (
                    <ListRow
                      title={tr('chat.effort.title')}
                      accessory="none"
                      expanded={levels}
                      opens={false}
                      accessibilityLabel={`${tr('chat.effort.title')}, ${levelText}`}
                      trailing={(
                        <>
                          <Text variant="caption" tone="subtle" numberOfLines={1}>{levelText}</Text>
                          <Fold size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />
                        </>
                      )}
                      onPress={() => { haptic('select'); setLevels(!levels) }}
                    />
                  )
                : null}
              {levels && efforts.length && onEffort
                ? [null, ...efforts].map(e => (
                    <ListRow
                      key={e ?? 'default'}
                      level={1}
                      title={e ? levelName(e, tr) : tr('chat.effort.useDefault')}
                      subtitle={e ? (e in EFFORT_LABELS ? tr(`chat.effort.hints.${e}` as Key) : undefined) : tr('chat.effort.configured', { agent: name })}
                      subtitleLines={2}
                      detail={!e && fallback ? levelName(fallback, tr) : undefined}
                      accessory={e === effort ? 'check' : 'none'}
                      onPress={() => { haptic('select'); onEffort(e) }}
                    />
                  ))
                : null}
              {showContext
                ? <ListRow title={tr('chat.context.name')} detail={contextPending && !context ? '…' : used} detailTone={tone} onPress={() => { close(); onContext!() }} />
                : null}
            </ListSection>
          )
        : null}
      <ListSection title={tr('settings.projects.model')} footer={catalog.failed ? tr('m.composer.modelsFailed') : tr('chat.run.nextMessage')}>
        {!current ? <ListRow title={modelName(catalog.label, tr)} subtitle={tr('m.composer.currentModel')} accessory="check" /> : null}
        {visible ? catalog.models.map(row) : null}
      </ListSection>
      {onAsk
        ? (
            <ListSection footer={tr('chat.run.askHint')}>
              <ListRow title={tr('chat.run.ask')} onPress={() => { close(); onAsk() }} />
            </ListSection>
          )
        : null}
    </Sheet>
  )
}

/** What the agent may do without asking. */
export function ModeSheet({ visible, onClose, value, onChange }: { visible: boolean; onClose: () => void; value: PermissionMode; onChange?: (mode: PermissionMode) => void }) {
  const t = useTheme()
  const tr = useT()
  return (
    <Sheet visible={visible} onClose={onClose} title={tr('chat.run.permissions')}>
      <ListSection footer={tr('chat.run.nextMessage')}>
        {(Object.keys(PERMISSION_MODES) as PermissionMode[]).map((id) => {
          const m = PERMISSION_MODES[id]
          const Icon = m.icon
          return (
            <ListRow
              key={id}
              title={m.label}
              subtitle={m.hint}
              subtitleLines={2}
              leading={<Icon size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
              accessory={id === value ? 'check' : 'none'}
              onPress={() => { haptic('select'); onChange?.(id); onClose() }}
            />
          )
        })}
      </ListSection>
    </Sheet>
  )
}

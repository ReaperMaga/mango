import type { MenuItem } from '~/types/ui'
import { t } from '../i18n/index.ts'
import { EFFORT_LABELS } from '../types/chat.ts'

/**
 * The effort levels of a model as every place that offers them shows them: the words of the button and the rows of its
 * menu. `composables/effortLevels.ts` finds out which levels there are.
 *
 * Plain TypeScript (tests run in Node).
 */

/** A level in words. One Mango has none for goes by what its CLI calls it, with a capital letter. */
export const effortName = (level: string): string =>
  EFFORT_LABELS[level] ? t(`chat.effort.levels.${level}`) : level.charAt(0).toUpperCase() + level.slice(1)

export interface EffortChoice {
  agentName: string
  /** The levels the model accepts, lowest first. */
  levels: string[]
  /** The level it runs at when none is chosen; null: the CLI does not say. */
  preset: string | null
  /** The chosen level; null: none. */
  effort: string | null
  /** Choosing none is a choice too, as in settings. */
  ownDefault?: boolean
}

/** The level it runs at now, chosen or not, by its name alone. */
export function effortWord({ preset, effort }: EffortChoice): string {
  const level = effort ?? preset
  return level ? effortName(level) : t('chat.effort.default')
}

/** What a button says that stands by itself: "Medium effort". With `short`, beside something that says what it is or in little room: "Medium". */
export function effortText(choice: EffortChoice, short = false): string {
  const { effort, preset, ownDefault } = choice
  const byDefault = ownDefault && !effort && preset
  if ((effort ?? preset) === 'none') {
    const none = t('chat.effort.buttonNone')
    return byDefault ? t('settings.projects.defaultIs', { value: none }) : none
  }
  const level = effortWord(choice)
  return short ? level : t(byDefault ? 'chat.effort.buttonDefault' : 'chat.effort.button', { level })
}

/**
 * The rows. The level the CLI uses by itself says so. "Default" is a row of its own only where that level is unknown, or
 * where leaving it to the CLI is a choice (`ownDefault`).
 */
export function effortRows({ agentName, levels, preset, effort, ownDefault }: EffortChoice, set: (effort: string | null) => void): MenuItem[] {
  if (!levels.length) return []
  const own = ownDefault || !preset
  const rows = levels.map((level): MenuItem => ({
    label: effortName(level),
    hint: EFFORT_LABELS[level] ? t(`chat.effort.hints.${level}`) : undefined,
    aside: !own && level === preset ? t('chat.effort.default') : undefined,
    check: 'radio',
    checked: level === (own ? effort : effort ?? preset),
    onSelect: () => set(level),
  }))
  if (!own) return rows
  const hint = preset ? t('chat.picker.now', { value: effortName(preset) }) : t('chat.effort.configured', { agent: agentName })
  return [{ label: t('chat.effort.default'), hint, check: 'radio', checked: !effort, onSelect: () => set(null) }, ...rows]
}

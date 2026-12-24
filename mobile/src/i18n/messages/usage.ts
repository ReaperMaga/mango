import type { Area } from './area'

/** A chat's sheets for its context, plan limits and background tasks. Most of their words are the desktop's (`chat.context`, `chat.tasks`, `shell.usage`). */
export const usage = {
  percent: ['{n}%', '{n} %', '{n} %'],
  /** Read out for a bar: how much of a limit is used. */
  used: ['Used', 'Verbraucht', 'Использовано'],
  limitsFailed: ['Could not read the plan limits', 'Tariflimits konnten nicht gelesen werden', 'Не удалось прочитать лимиты плана'],

  /** A background task's state. How it ended is the desktop's word, lower case too. */
  running: ['running', 'läuft', 'выполняется'],
  stopTask: ['Stop {title}', '{title} stoppen', 'Остановить: {title}'],
} satisfies Area

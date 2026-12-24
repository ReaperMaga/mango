import type { Area } from './area'

/** A chat: its messages, tools, approvals and questions. */
export const chat = {
  allowedByRule: ['Allowed by rule', 'Durch Regel erlaubt', 'Разрешено правилом'],
  deniedByRule: ['Denied by rule', 'Durch Regel abgelehnt', 'Запрещено правилом'],
  providerElsewhere: ['Open this provider chat on your computer to continue.', 'Öffne diesen Chat auf deinem Computer, um ihn fortzusetzen: Er läuft über einen Anbieter.', 'Этот чат работает через провайдера. Продолжите его на компьютере.'],
  teamReadOnly: ['This team chat is read-only.', 'Dieser Teamchat ist schreibgeschützt.', 'Чат команды доступен только для чтения.'],
  prompts: ['Your prompts', 'Deine Prompts', 'Ваши промпты'],
} satisfies Area

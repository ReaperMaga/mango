import type { Area } from './area'

/** Settings. The names of its groups and most rows are the desktop's (`settings`, `general`, `rules`, `agents`). */
export const settings = {
  about: ['About', 'Über Mango', 'О Mango'],
  technical: ['Technical', 'Technik', 'Технические'],
  /** The language: whichever one the phone uses. */
  system: ['System', 'System', 'Системный'],
  manageAgents: ['Manage agents', 'Agenten verwalten', 'Управление агентами'],
  checkingAgents: ['Checking the agents', 'Agenten werden geprüft', 'Проверка агентов'],
  agentsUnchecked: ['Could not check the agents', 'Die Agenten konnten nicht geprüft werden', 'Не удалось проверить агентов'],
  runInstaller: ['Run vendor installer', 'Installer des Anbieters starten', 'Запустить установщик поставщика'],
  startSignIn: ['Start CLI sign-in', 'CLI-Anmeldung starten', 'Войти через CLI'],
  commandRules: ['Command rules', 'Befehlsregeln', 'Правила команд'],
  rulesEverywhere: ['All projects on this phone. A prefix matches additional arguments. Deny takes precedence.', 'Gilt für alle Projekte auf diesem Gerät, auch mit weiteren Argumenten. Ablehnen hat immer Vorrang.', 'Для всех проектов на этом телефоне. Начало команды допускает и другие аргументы. Запрет всегда важнее.'],
  rulesHere: ['Only this project. A prefix matches additional arguments. Deny takes precedence.', 'Gilt nur für dieses Projekt, auch mit weiteren Argumenten. Ablehnen hat immer Vorrang.', 'Только для этого проекта. Начало команды допускает и другие аргументы. Запрет всегда важнее.'],
  confirmEverywhere: ['Confirm for all projects', 'Für alle Projekte bestätigen', 'Подтвердить для всех проектов'],
  confirmHere: ['Confirm for this project', 'Für dieses Projekt bestätigen', 'Подтвердить для этого проекта'],
} satisfies Area

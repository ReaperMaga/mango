import type { Area } from './area'

/** An Orchestrator run's setup and team. Most words are the desktop's `setupUI`. */
export const setup = {
  openExisting: ['Open the existing run to continue.', 'Öffne den bestehenden Lauf, um fortzufahren.', 'Откройте существующий запуск, чтобы продолжить.'],
  before: ['Before it can start', 'Vor dem Start', 'Перед запуском'],
  shareModel: ['This worker shares its settings with the others of its group: a change applies to all {n}.', 'Dieser Mitarbeiter teilt seine Einstellungen mit den anderen seiner Gruppe: Eine Änderung gilt für alle {n}.', 'У этого исполнителя общие настройки со всей группой: изменение применится ко всем ({n}).'],
  memberGone: ['This member is no longer in the team.', 'Dieses Mitglied ist nicht mehr im Team.', 'Этого участника больше нет в команде.'],
} satisfies Area

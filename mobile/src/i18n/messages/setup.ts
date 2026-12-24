import type { Area } from './area'

/** Setting up an Orchestrator run: the goal, the team, what happens on GitHub. Most words are the desktop's `setupUI`. */
export const setup = {
  goal: ['New team goal', 'Ziel des neuen Teams', 'Цель новой команды'],
  planFirst: ['Plan first', 'Zuerst planen', 'Сначала план'],
  planFirstHint: ['Review the plan before the team edits files.', 'Prüfe den Plan, bevor das Team Dateien ändert.', 'Проверьте план до того, как команда начнёт менять файлы.'],
  lead: ['Lead', 'Leitung', 'Руководитель'],
  builder: ['Builder', 'Worker', 'Исполнитель'],
  workers: ['Workers', 'Worker', 'Исполнители'],
  fewer: ['Fewer', 'Weniger', 'Меньше'],
  more: ['More', 'Mehr', 'Больше'],
  twoWorkers: ['Enable two workers', 'Zwei Worker hinzufügen', 'Добавить двух исполнителей'],
  codeReview: ['Code review', 'Code-Review', 'Ревью кода'],

  commits: ['Automatic commits', 'Automatische Commits', 'Автоматические коммиты'],
  pulls: ['Pull request per phase', 'Pull Request pro Phase', 'Pull request на каждый этап'],
  pullsHint: ['Create a GitHub issue and a dedicated branch before work starts.', 'Legt vor Beginn ein GitHub-Issue und einen eigenen Branch an.', 'До начала работы создаёт issue на GitHub и отдельную ветку.'],
  merge: ['Automatic merge', 'Automatisch mergen', 'Автоматическое слияние'],
  willIssue: ['Mango will create GitHub issues.', 'Mango erstellt GitHub-Issues.', 'Mango создаст issue на GitHub.'],
  willPush: ['Mango will push each phase branch.', 'Mango pusht den Branch jeder Phase.', 'Mango отправит ветку каждого этапа.'],
  willMerge: ['Mango will merge verified pull requests automatically.', 'Mango mergt geprüfte Pull Requests automatisch.', 'Mango автоматически сольёт проверенные pull request.'],
  commitYourself: ['Commit the changes yourself before publication.', 'Committe die Änderungen vor der Veröffentlichung selbst.', 'Перед публикацией создайте коммиты сами.'],
  pushYourself: ['Push each branch yourself before Mango opens the PR.', 'Pushe jeden Branch selbst, bevor Mango den PR öffnet.', 'Отправьте каждую ветку сами, прежде чем Mango откроет PR.'],
  connectGithub: ['Connect this project to GitHub first.', 'Verbinde dieses Projekt zuerst mit GitHub.', 'Сначала подключите этот проект к GitHub.'],
  otherRepository: ['The project does not match the requested repository.', 'Das Projekt gehört nicht zum angegebenen Repository.', 'Проект не соответствует указанному репозиторию.'],

  fullAuto: ['Full auto uses agent quota and can edit files and run commands while Mango is closed.', 'Vollautomatisch verbraucht Kontingent. Das Team kann Dateien ändern und Befehle ausführen, auch wenn Mango geschlossen ist.', '«Полный автомат» расходует квоту. Команда может менять файлы и выполнять команды, даже когда Mango закрыт.'],
  confirmFullAuto: ['Confirm full auto', 'Vollautomatisch bestätigen', 'Подтвердить «Полный автомат»'],
  start: ['Start team', 'Team starten', 'Запустить команду'],
  openExisting: ['Open the existing run to continue.', 'Öffne den bestehenden Lauf, um fortzufahren.', 'Откройте существующий запуск, чтобы продолжить.'],
} satisfies Area

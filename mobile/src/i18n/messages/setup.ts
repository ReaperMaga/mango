import type { Area } from './area'

/** Setting up an Orchestrator run: the goal, the team, what happens on GitHub. Most words are the desktop's `setupUI`. */
export const setup = {

  pulls: ['Pull request per phase', 'Pull Request pro Phase', 'Pull request на каждый этап'],
  pullsHint: ['Create a GitHub issue and a dedicated branch before work starts.', 'Legt vor Beginn ein GitHub-Issue und einen eigenen Branch an.', 'До начала работы создаёт issue на GitHub и отдельную ветку.'],
  willIssue: ['Mango will create GitHub issues.', 'Mango erstellt GitHub-Issues.', 'Mango создаст issue на GitHub.'],
  willPush: ['Mango will push each phase branch.', 'Mango pusht den Branch jeder Phase.', 'Mango отправит ветку каждого этапа.'],
  willMerge: ['Mango will merge verified pull requests automatically.', 'Mango mergt geprüfte Pull Requests automatisch.', 'Mango автоматически сольёт проверенные pull request.'],
  commitYourself: ['Commit the changes yourself before publication.', 'Committe die Änderungen vor der Veröffentlichung selbst.', 'Перед публикацией создайте коммиты сами.'],
  pushYourself: ['Push each branch yourself before Mango opens the PR.', 'Pushe jeden Branch selbst, bevor Mango den PR öffnet.', 'Отправьте каждую ветку сами, прежде чем Mango откроет PR.'],
  connectGithub: ['Connect this project to GitHub first.', 'Verbinde dieses Projekt zuerst mit GitHub.', 'Сначала подключите этот проект к GitHub.'],
  otherRepository: ['The project does not match the requested repository.', 'Das Projekt gehört nicht zum angegebenen Repository.', 'Проект не соответствует указанному репозиторию.'],

  fullAuto: ['Full auto uses agent quota and can edit files and run commands while Mango is closed.', 'Vollautomatisch verbraucht Kontingent. Das Team kann Dateien ändern und Befehle ausführen, auch wenn Mango geschlossen ist.', '«Полный автомат» расходует квоту. Команда может менять файлы и выполнять команды, даже когда Mango закрыт.'],
  openExisting: ['Open the existing run to continue.', 'Öffne den bestehenden Lauf, um fortzufahren.', 'Откройте существующий запуск, чтобы продолжить.'],

  /** The setup's page (`src/runSetup`). */
  before: ['Before it can start', 'Vor dem Start', 'Перед запуском'],
  fixedByGoal: ['Your goal decides this.', 'Das legt dein Ziel fest.', 'Это задано в вашей цели.'],
  notOnGithub: ['This project is not on GitHub.', 'Dieses Projekt ist nicht auf GitHub.', 'Этого проекта нет на GitHub.'],
  shareModel: ['This worker shares its settings with the others of its group: a change applies to all {n}.', 'Dieser Mitarbeiter teilt seine Einstellungen mit den anderen seiner Gruppe: Eine Änderung gilt für alle {n}.', 'У этого исполнителя общие настройки со всей группой: изменение применится ко всем ({n}).'],
  memberGone: ['This member is no longer in the team.', 'Dieses Mitglied ist nicht mehr im Team.', 'Этого участника больше нет в команде.'],
  startAsk: ['Start the team?', 'Team starten?', 'Запустить команду?'],
  atWork: ['The team keeps working in the environment while this phone is away.', 'Das Team arbeitet in der Umgebung weiter, auch wenn dieses Gerät nicht verbunden ist.', 'Команда продолжит работать в окружении, даже когда телефон не подключён.'],
  willShowPlan: ['You approve the plan before anything is changed.', 'Du gibst den Plan frei, bevor etwas geändert wird.', 'Вы утвердите план до любых изменений.'],
  reviewerJoins: ['Your goal requires a review, so a code quality reviewer joins the team.', 'Dein Ziel verlangt eine Prüfung. Deshalb kommt ein Prüfer für Codequalität dazu.', 'Ваша цель требует проверки, поэтому в команду войдёт рецензент по качеству кода.'],
  willCommit: ['The lead commits after each phase.', 'Die Leitung committet nach jeder Phase.', 'Руководитель делает коммит после каждого этапа.'],
  willPushCurrent: ['Mango will push the current branch after each phase.', 'Mango pusht nach jeder Phase den aktuellen Branch.', 'Mango отправит текущую ветку после каждого этапа.'],
  willPull: ['Mango will open a pull request for each phase.', 'Mango öffnet für jede Phase einen Pull Request.', 'Mango откроет pull request для каждого этапа.'],
  nothingLeaves: ['Nothing is pushed or merged.', 'Nichts wird gepusht oder gemergt.', 'Ничего не отправляется и не сливается.'],
} satisfies Area

/**
 * What changed in the phone app, for Settings > About and the card Home shows once after an update.
 * Written by hand, one entry per `expo.version` in `app.json` (the desktop's `docs/changelog.md` is
 * made from its commits and leaves the phone's out). Only the latest release is shown: the phone is
 * not a place to browse history, GitHub's releases are. Plain data and functions, so it runs in Node.
 */

import type { Locale } from '~/i18n/locales'
import type { Row } from '@/i18n/messages/area'
import { COLUMN } from '@/i18n/translate'

export interface WhatsNewItem {
  /** `new`: something you can do now. `fix`: something that did not work and does. */
  kind: 'new' | 'fix'
  /** One sentence, as the person would say it: no commit words, ends with a full stop. English, German, Russian; releases before 0.7 have English only. */
  text: Row | string
}

/** An item's sentence in the language shown. */
export const noteText = ({ text }: WhatsNewItem, locale: Locale): string => (typeof text === 'string' ? text : text[COLUMN[locale]])

export interface PhoneRelease {
  /** `expo.version` it shipped as: `major.minor.patch`. */
  version: string
  items: readonly WhatsNewItem[]
}

// 0.7.1 fixes Android packaging only. Both builds have the same changes on the phone.
const changes070: readonly WhatsNewItem[] = [
  { kind: 'new', text: [
    'Start and steer CLI teams in the Orchestrator and follow their progress in Mission Control.',
    'Starte und lenke CLI-Teams im Orchestrator und verfolge ihren Fortschritt in Mission Control.',
    'Запускайте команды агентов CLI в Orchestrator, направляйте их и следите за ходом работы в Mission Control.',
  ] },
  { kind: 'new', text: [
    'Open a project to browse files, branches, worktrees, history, workflow runs, a terminal and a development server preview.',
    'Öffne ein Projekt mit Dateien, Branches, Worktrees, Verlauf, Workflow-Läufen, Terminal und einer Vorschau des Entwicklungsservers.',
    'Откройте проект: файлы, ветки, worktree, история, запуски workflow, терминал и предпросмотр сервера разработки.',
  ] },
  { kind: 'new', text: [
    'Quote a message, jump to an earlier prompt, ask another agent with /ask and save command rules.',
    'Zitiere eine Nachricht, springe zu einer früheren Eingabe, frag mit /ask einen anderen Agenten und speichere Befehlsregeln.',
    'Цитируйте сообщения, возвращайтесь к прежним запросам, спрашивайте другого агента через /ask и сохраняйте правила команд.',
  ] },
  { kind: 'fix', text: [
    'Chats from other providers keep their model and team chats remain read-only during review.',
    'Chats mit anderen Anbietern behalten ihr Modell, und Team-Chats bleiben während der Prüfung schreibgeschützt.',
    'Чаты других провайдеров сохраняют свою модель, а чаты команды во время проверки остаются только для чтения.',
  ] },
  { kind: 'new', text: [
    'Choose models and effort levels from Claude Code, Codex or OpenCode in each environment and see the Opus version Claude Code reports.',
    'Wähle in jeder Umgebung Modell und Aufwand von Claude Code, Codex oder OpenCode und sieh, welche Opus-Version Claude Code meldet.',
    'Выбирайте в каждом окружении модель и усилие Claude Code, Codex или OpenCode и смотрите, какую версию Opus сообщает Claude Code.',
  ] },
  { kind: 'new', text: [
    'Choose from nine desktop gradients in Settings > Appearance > Color scheme, in light or dark mode.',
    'Wähle in den Einstellungen unter Darstellung > Farbschema aus neun Verläufen des Desktops, hell oder dunkel.',
    'Выбирайте один из девяти градиентов с компьютера в «Настройки > Внешний вид > Цветовая схема», в светлой или тёмной теме.',
  ] },
  { kind: 'new', text: [
    'Turn on Mission Control in Settings > Plugins to follow agents across projects, review results and reply from Home.',
    'Schalte Mission Control in Einstellungen > Plugins ein, um Agenten in allen Projekten zu verfolgen, Ergebnisse zu prüfen und zu antworten.',
    'Включите Mission Control в «Настройки > Плагины», чтобы следить за агентами во всех проектах, проверять результаты и отвечать.',
  ] },
]

/** Newest first. Add the entry when `expo.version` goes up: a test fails until the current version has one. */
export const RELEASES: readonly PhoneRelease[] = [
  {
    version: '0.12.0',
    items: [
      { kind: 'new', text: [
        'Mission Control groups chats and runs by project.',
        'Mission Control gruppiert Chats und Läufe nach Projekt.',
        'В Mission Control чаты и запуски сгруппированы по проектам.',
      ] },
      { kind: 'fix', text: [
        'Returning to Mango keeps working connections open.',
        'Wenn du zu Mango zurückkehrst, bleiben funktionierende Verbindungen offen.',
        'При возвращении в Mango активные соединения сохраняются.',
      ] },
      { kind: 'new', text: [
        'Mango asks the computer to stay awake while any chat is working.',
        'Solange ein Chat arbeitet, bittet Mango den Rechner, wach zu bleiben.',
        'Пока хотя бы один чат работает, Mango просит компьютер не переходить в спящий режим.',
      ] },
      { kind: 'fix', text: [
        'Codex pictures saved in your environment now appear in chat.',
        'Bilder, die Codex in deiner Umgebung speichert, erscheinen jetzt im Chat.',
        'Изображения, которые Codex сохраняет в окружении, теперь видны в чате.',
      ] },
      { kind: 'fix', text: [
        'Tap a tool preview to open the original picture or animated GIF when available.',
        'Tippe auf die Vorschau eines Werkzeugs, um das Originalbild oder animierte GIF zu öffnen, sofern verfügbar.',
        'Нажмите на миниатюру в результате инструмента, чтобы открыть исходное изображение или анимированный GIF, если файл доступен.',
      ] },
    ],
  },
  {
    version: '0.11.0',
    items: [
      { kind: 'new', text: [
        'Give the Orchestrator a goal: it plans small slices, builds and tests them side by side, and a second model reviews each one.',
        'Gib dem Orchestrator ein Ziel: Er plant kleine Teile, baut und prüft sie nebeneinander, und ein zweites Modell liest jeden gegen.',
        'Дайте Оркестратору цель: он разобьёт её на небольшие части, соберёт и проверит их параллельно, а вторая модель просмотрит каждую.',
      ] },
      { kind: 'new', text: [
        'See what must be true at the end, how each point is proven, and what a run needs from you.',
        'Sieh, was am Ende stimmen muss, womit jeder Punkt bewiesen ist und was ein Lauf von dir braucht.',
        'Смотрите, что должно выполняться в конце, чем доказан каждый пункт и что запуску нужно от вас.',
      ] },
      { kind: 'new', text: [
        'Write to a whole run or to one slice, and the planner or its builder takes it in.',
        'Schreib dem ganzen Lauf oder einem einzelnen Teil: Der Planer oder wer daran baut richtet sich danach.',
        'Пишите всему запуску или одной части: планировщик или её исполнитель учтёт ваши слова.',
      ] },
      { kind: 'new', text: [
        'Chats keep running when you lock the phone or close Mango, and catch up when you come back.',
        'Chats laufen weiter, wenn du das Telefon sperrst oder Mango schließt, und sind auf dem neuesten Stand, wenn du zurückkommst.',
        'Чаты продолжают работать, когда вы блокируете телефон или закрываете Mango, и догоняют всё, когда вы возвращаетесь.',
      ] },
      { kind: 'new', text: [
        'Tap the checkmark beside a finished Orchestrator run on Home to put it away.',
        'Tippe auf der Startseite auf das Häkchen neben einem fertigen Orchestrator-Lauf, um ihn wegzuräumen.',
        'Нажмите галочку рядом с завершённым запуском Оркестратора на главном экране, чтобы убрать его.',
      ] },
      { kind: 'fix', text: [
        'Signing in to Claude Code or Codex goes on when you come back from the browser.',
        'Die Anmeldung bei Claude Code oder Codex geht weiter, wenn du aus dem Browser zurückkommst.',
        'Вход в Claude Code или Codex продолжается, когда вы возвращаетесь из браузера.',
      ] },
      { kind: 'fix', text: [
        'Each project shows its own default model and effort, and the newest models come first.',
        'Jedes Projekt zeigt sein eigenes Standardmodell und seinen eigenen Aufwand, und die neuesten Modelle stehen oben.',
        'Каждый проект показывает свои модель и усилие по умолчанию, а новейшие модели стоят первыми.',
      ] },
    ],
  },
  {
    version: '0.10.0',
    items: [
      { kind: 'new', text: [
        'Connect the phone to your Mango Cloud in Settings and add its environments without copying a key.',
        'Verbinde das Telefon in den Einstellungen mit deiner Mango Cloud und füge seine Umgebungen hinzu, ohne einen Schlüssel zu kopieren.',
        'Подключите телефон к своему Mango Cloud в настройках и добавляйте его окружения, не копируя ключ.',
      ] },
      { kind: 'new', text: [
        'Sign in to Lore inside an environment from its page.',
        'Melde dich auf der Seite einer Umgebung darin bei Lore an.',
        'Входите в Lore внутри окружения прямо с его страницы.',
      ] },
      { kind: 'new', text: [
        'Agents can take screenshots in environments with a desktop.',
        'Agenten können in Umgebungen mit Desktop Screenshots machen.',
        'Агенты могут делать снимки экрана в окружениях с рабочим столом.',
      ] },
      { kind: 'fix', text: [
        'Mango tells you when a run fails because the environment ran out of storage.',
        'Mango zeigt dir an, wenn ein Lauf wegen fehlenden Speicherplatzes in der Umgebung scheitert.',
        'Mango сообщит, если запуск завершится с ошибкой из-за нехватки места в окружении.',
      ] },
    ],
  },
  {
    version: '0.9.0',
    items: [
      { kind: 'new', text: [
        'Close a project on Home from its menu. It comes back when you start a chat in it or something there needs you.',
        'Schließe ein Projekt auf der Startseite über sein Menü. Es kommt zurück, wenn du darin einen Chat startest oder dort etwas dich braucht.',
        'Закрывайте проекты на главном экране через их меню. Проект вернётся, когда вы начнёте в нём чат или что-то в нём будет ждать вас.',
      ] },
    ],
  },
  {
    version: '0.8.0',
    items: [
      { kind: 'new', text: [
        'Mango on your phone looks like the desktop: projects as folders on Home, and one message box that says what the agent is doing.',
        'Mango auf dem Telefon sieht aus wie am Desktop: Projekte als Ordner und ein Eingabefeld, das zeigt, was der Agent gerade tut.',
        'Mango на телефоне выглядит как на компьютере: проекты в виде папок и одно поле ввода, где видно, чем занят агент.',
      ] },
      { kind: 'new', text: [
        'The whole app is in English, German and Russian, with its error messages and what iOS asks when Mango needs a permission.',
        'Die ganze App gibt es auf Deutsch, Englisch und Russisch, samt Fehlermeldungen und den Fragen von iOS nach Berechtigungen.',
        'Всё приложение доступно на русском, английском и немецком, включая сообщения об ошибках и запросы разрешений в iOS.',
      ] },
      { kind: 'new', text: [
        'An Orchestrator run reads as on the desktop, with a timeline, search, and one box for questions, messages and Pause.',
        'Ein Orchestrator-Lauf liest sich wie am Desktop, mit Zeitachse, Suche und einem Feld für Fragen, Nachrichten und Pause.',
        'Запуск Оркестратора читается как на компьютере: со шкалой времени, поиском и одним полем для вопросов, сообщений и паузы.',
      ] },
      { kind: 'new', text: [
        'Set up a team with up to eight workers and 11 reviewers, each with its own model, and let it keep going without you.',
        'Stelle ein Team mit bis zu acht Mitarbeitern und 11 Prüfern zusammen, jeder mit eigenem Modell, und lass es ohne dich weiterarbeiten.',
        'Соберите команду: до восьми исполнителей и 11 проверяющих, каждый со своей моделью, и пусть она работает без вас.',
      ] },
      { kind: 'new', text: [
        'Stage single files in Changes, amend the last commit, and resolve or abort a merge or rebase that stopped on conflicts.',
        'Stage einzelne Dateien in den Änderungen, ergänze den letzten Commit und löse oder beende einen Merge oder Rebase, der an Konflikten hängt.',
        'Добавляйте в индекс отдельные файлы, дополняйте последний коммит, решайте конфликты слияния и rebase или прерывайте их.',
      ] },
      { kind: 'new', text: [
        'Merge, rebase, rename and delete branches, and read the Git log as a graph with branches and tags.',
        'Merge, rebase, benenne und lösche Branches, und lies das Git-Log als Graph mit Branches und Tags.',
        'Сливайте, перебазируйте, переименовывайте и удаляйте ветки, а Git-лог смотрите как граф с ветками и тегами.',
      ] },
      { kind: 'new', text: [
        'Continue a long chat in a new one with /handoff, and open the chat of an agent you asked with /ask from its row.',
        'Setze einen langen Chat mit /handoff in einem neuen fort, und öffne den Chat eines mit /ask gefragten Agenten über seine Zeile.',
        'Продолжайте длинный чат в новом через /handoff и открывайте чат агента, спрошенного через /ask, касанием его строки.',
      ] },
      { kind: 'new', text: [
        'Answer a yes/no question with one tap, and pick the pull request or issue to link to a chat from a list.',
        'Beantworte Ja/Nein-Fragen mit einem Tippen, und wähle den Pull Request oder das Issue für einen Chat aus einer Liste.',
        'Отвечайте на вопросы «да или нет» одним касанием и выбирайте pull request или issue для чата из списка.',
      ] },
      { kind: 'new', text: [
        'Choose the model and effort new chats start with, for each agent, in Settings > Chats.',
        'Lege in Einstellungen > Chats für jeden Agenten fest, mit welchem Modell und Aufwand neue Chats starten.',
        'Выберите в «Настройки > Чаты», с какой моделью и каким усилием начинаются новые чаты каждого агента.',
      ] },
      { kind: 'new', text: [
        'An environment opens with the one thing to do next, such as starting it or signing in to an agent.',
        'Eine Umgebung zeigt zuerst, was als Nächstes zu tun ist, etwa sie zu starten oder einen Agenten anzumelden.',
        'Окружение сразу показывает, что сделать дальше: запустить его или войти в агента.',
      ] },
      { kind: 'new', text: [
        'Files opens every folder on its own screen and asks before unsaved edits are lost.',
        'Dateien öffnet jeden Ordner auf einem eigenen Bildschirm und fragt, bevor ungespeicherte Änderungen verloren gehen.',
        '«Файлы» открывают каждую папку на своём экране и спрашивают, прежде чем потерять несохранённые правки.',
      ] },
      { kind: 'fix', text: [
        'Mission Control includes team decisions in Needs you and finds runs by branch or issue number.',
        'Mission Control zeigt Entscheidungen des Teams unter „Braucht dich“ und findet Läufe nach Branch oder Issue-Nummer.',
        'Mission Control показывает решения команды в разделе «Нужны вы» и находит запуски по ветке или номеру issue.',
      ] },
    ],
  },
  { version: '0.7.1', items: changes070 },
  { version: '0.7.0', items: changes070 },
  {
    version: '0.6.1',
    items: [
      { kind: 'fix', text: 'A large chat with many sub-agents stays in step with your computer instead of stopping partway through syncing.' },
      { kind: 'fix', text: 'Sheets with a text field, such as Another folder, rise above the keyboard so you can see what you type.' },
      { kind: 'fix', text: 'A chat deleted on the phone is deleted in its environment too, even right after it arrived, so it doesn’t come back.' },
    ],
  },
  {
    version: '0.6.0',
    items: [
      { kind: 'new', text: 'Continue chats that run OpenCode in an environment, and see in Settings > Agents what it is connected to.' },
      { kind: 'new', text: 'Pick an OpenCode model’s effort, and see the OpenCode Go allowance and Console budgets in Usage once an OpenCode account is connected.' },
    ],
  },
  {
    version: '0.5.0',
    items: [
      { kind: 'new', text: 'Pictures a tool makes, such as a screenshot of a remote desktop, show on the tool’s row in the chat.' },
      { kind: 'new', text: 'Join a single machine someone shared with you, with the same link or QR code as an environment.' },
    ],
  },
  {
    version: '0.4.0',
    items: [
      { kind: 'new', text: 'Home sorts your chats by what is going on: Needs you, Working, Unsettled and Settled, and each group folds.' },
      { kind: 'new', text: 'Every chat row shows the last thing said, what a running chat is doing, and the lines its last reply changed.' },
      { kind: 'new', text: 'The context ring in a chat opens Usage: the context window and your agent’s plan limits.' },
      { kind: 'new', text: 'Home offers a new chat in your recent projects with one tap, and shows whether each environment is connected.' },
      { kind: 'new', text: 'What’s new: this list, in Settings > About and once after an update.' },
      { kind: 'new', text: 'Slide a chat’s row to settle or archive it, with Undo for a few seconds. A screen reader has the same actions on the row.' },
      { kind: 'new', text: 'Search your chats from Home, by title, project or what was said in them.' },
      { kind: 'new', text: 'A chat that moves to another group slides in there, so you can see where it went.' },
      { kind: 'fix', text: 'The button that jumps to the newest message shows up as soon as you scroll up, and no longer hides behind the message box.' },
    ],
  },
  {
    version: '0.3.0',
    items: [
      { kind: 'new', text: 'The phone app is on Android: download the APK from the mobile release on GitHub.' },
      { kind: 'new', text: 'GitLab merge requests, issues, pipelines and releases show up beside GitHub’s.' },
      { kind: 'new', text: 'Send PDFs and other files to an agent working in a remote project.' },
      { kind: 'new', text: 'A large Claude Code chat offers to compact itself after a long break.' },
      { kind: 'new', text: 'Open a project’s GitHub repository or GitLab project from its screen.' },
    ],
  },
]

/**
 * Written ahead of the next release: when `expo.version` goes up, move these into `RELEASES` under
 * the new version (and empty this). Never shown to anyone from here.
 */
export const UNRELEASED: readonly WhatsNewItem[] = [
  { kind: 'new', text: [
    'An Orchestrator run is one short list now, with a box that asks you one question at a time.',
    'Ein Lauf im Orchestrator ist jetzt eine kurze Liste mit einem Feld, das dir immer nur eine Frage stellt.',
    'Запуск Оркестратора теперь — короткий список и поле, которое задаёт вам по одному вопросу.',
  ] },
  { kind: 'new', text: [
    'Write review rules for a project, one per line, and every review in the Orchestrator follows them.',
    'Leg für ein Projekt Regeln für die Prüfung fest, eine pro Zeile, und jede Prüfung im Orchestrator hält sich daran.',
    'Задайте для проекта правила проверки, по одному в строке, и каждая проверка Оркестратора будет их соблюдать.',
  ] },
  { kind: 'new', text: [
    'At its end a run can suggest a rule for later reviews, and you say yes or no with one tap.',
    'Am Ende kann ein Lauf eine Regel für spätere Prüfungen vorschlagen, und du sagst mit einem Tippen Ja oder Nein.',
    'В конце запуск может предложить правило для следующих проверок, а вы отвечаете одним касанием.',
  ] },
]

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/

/** `a` before `b` is negative; null for a version that is not `major.minor.patch`. */
export function compareVersions(a: string, b: string): number | null {
  const x = SEMVER.exec(a)
  const y = SEMVER.exec(b)
  if (!x || !y) return null
  for (let i = 1; i <= 3; i++) {
    const d = Number(x[i]) - Number(y[i])
    if (d) return d
  }
  return 0
}

/**
 * The notes for the app at `version`: its own entry, else the newest one before it (a build with
 * no entry of its own still says what the last release brought). Null for an unknown version or
 * when every entry is newer.
 */
export function notesFor(version: string, releases: readonly PhoneRelease[] = RELEASES): PhoneRelease | null {
  let best: PhoneRelease | null = null
  for (const r of releases) {
    const c = compareVersions(r.version, version)
    if (c === null || c > 0) continue
    if (!best || (compareVersions(r.version, best.version) ?? 0) > 0) best = r
  }
  return best
}

/** The items by kind, in the order written: what is new, then what is fixed. */
export function groupItems(items: readonly WhatsNewItem[]): { new: WhatsNewItem[]; fix: WhatsNewItem[] } {
  return { new: items.filter(i => i.kind === 'new'), fix: items.filter(i => i.kind === 'fix') }
}

/**
 * Whether Home shows the card: the app is a version the person has not seen notes for, there are
 * notes, and they have set the app up (a first run has nothing to compare with, and is busy joining).
 */
export function shouldAnnounce(seen: string | null, version: string, hasNotes: boolean, setUp: boolean): boolean {
  return hasNotes && setUp && seen !== version
}

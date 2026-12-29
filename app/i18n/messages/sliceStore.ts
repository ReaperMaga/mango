/** What the store of the runs of slices tells the person (`stores/slices.ts`): each entry is English, German, Russian. */
type Row = readonly [en: string, de: string, ru: string]
const words = {
  notSaved: ['Mango cannot save this run right now: {detail} It keeps trying.', 'Mango kann diesen Lauf gerade nicht speichern: {detail} Es versucht es weiter.', 'Mango сейчас не может сохранить этот запуск: {detail} Попытки продолжаются.'],
  noGoal: ['Write down a goal first.', 'Schreib zuerst ein Ziel auf.', 'Сначала опишите цель.'],
  elsewhere: ['This project is open in another window. Go on there.', 'Dieses Projekt ist in einem anderen Fenster offen. Mach dort weiter.', 'Этот проект открыт в другом окне. Продолжайте там.'],
  another: ['Another run is at work in this project, or waits for you. Finish or stop it first.', 'In diesem Projekt arbeitet schon ein Lauf, oder er wartet auf dich. Beende oder stoppe ihn zuerst.', 'В этом проекте уже идёт другой запуск, или он ждёт вас. Сначала завершите или остановите его.'],
  archived: ['This run is put away. Bring it back first.', 'Dieser Lauf ist weggelegt. Hol ihn zuerst zurück.', 'Этот запуск убран. Сначала верните его.'],
  working: ['This run is still at work or waits for you. Stop it first.', 'Dieser Lauf arbeitet noch oder wartet auf dich. Stoppe ihn zuerst.', 'Этот запуск ещё работает или ждёт вас. Сначала остановите его.'],
  noNode: ['Node.js 20 or newer is missing in this environment. Install it on the environment’s page.', 'In dieser Umgebung fehlt Node.js 20 oder neuer. Installiere es auf der Seite der Umgebung.', 'В этом окружении нет Node.js 20 или новее. Установите его на странице окружения.'],
  noAgent: ['{agent} is not installed here. Install it, or choose another agent.', '{agent} ist hier nicht installiert. Installiere es oder wähle einen anderen Agenten.', '{agent} здесь не установлен. Установите его или выберите другого агента.'],
  noProvider: ['{agent} may not be used in environments. Allow it in Settings > Agents, or choose another agent.', '{agent} darf in Umgebungen nicht verwendet werden. Erlaube es unter Einstellungen > Agenten oder wähle einen anderen Agenten.', '{agent} нельзя использовать в окружениях. Разрешите это в «Настройки > Агенты» или выберите другого агента.'],
  notChecked: ['Mango could not look at the environment: {detail}', 'Mango konnte die Umgebung nicht ansehen: {detail}', 'Mango не удалось проверить окружение: {detail}'],
  stillThere: ['This run is still at work in the environment. Mango read it again.', 'Dieser Lauf arbeitet in der Umgebung noch. Mango hat ihn neu gelesen.', 'Этот запуск ещё работает в окружении. Mango прочитал его заново.'],
  notStarted: ['The run could not start in the environment: {detail}', 'Der Lauf konnte in der Umgebung nicht starten: {detail}', 'Не удалось начать запуск в окружении: {detail}'],
  notSent: ['This did not reach the environment: {detail}', 'Das kam in der Umgebung nicht an: {detail}', 'Это не дошло до окружения: {detail}'],
  folder: {
    noGit: ['This folder is not a Git repository yet.', 'Dieser Ordner ist noch kein Git-Repository.', 'Эта папка ещё не репозиторий Git.'],
    empty: ['This repository has no commit yet.', 'Dieses Repository hat noch keinen Commit.', 'В этом репозитории ещё нет коммитов.'],
    busy: ['A merge or rebase is going on in this project. Finish it first.', 'In diesem Projekt läuft gerade ein Merge oder Rebase. Schließe ihn zuerst ab.', 'В проекте идёт слияние или перебазирование. Сначала завершите его.'],
    git: ['Git is missing or too old here.', 'Git fehlt hier oder ist zu alt.', 'Git здесь отсутствует или устарел.'],
  },
  pull: {
    none: ['This run has no branch yet.', 'Dieser Lauf hat noch keinen Branch.', 'У этого запуска ещё нет ветки.'],
    other: ['Switch to the branch {branch} first. It holds what this run built.', 'Wechsle zuerst auf den Branch {branch}. Dort liegt, was dieser Lauf gebaut hat.', 'Сначала перейдите на ветку {branch}: там результат этого запуска.'],
    base: ['Mango found no main branch to open the pull request into.', 'Mango hat keinen Hauptbranch gefunden, in den der Pull Request gehen kann.', 'Mango не нашёл основную ветку для pull request.'],
    same: ['This run landed on {branch} itself, so there is nothing to open a pull request from.', 'Dieser Lauf ist direkt auf {branch} gelandet. Es gibt also nichts für einen Pull Request.', 'Этот запуск принят прямо в {branch}, поэтому открывать pull request не из чего.'],
  },
  chat: {
    readOnly: ['This chat belongs to a run and is only to read.', 'Dieser Chat gehört zu einem Lauf und ist nur zum Lesen.', 'Этот чат относится к запуску, его можно только читать.'],
    command: ['Commands do not work in the chats of a run. Write what you want in your own words.', 'Befehle gehen in den Chats eines Laufs nicht. Schreib einfach, was du möchtest.', 'Команды не работают в чатах запуска. Напишите своими словами, что вам нужно.'],
    notSent: ['Not sent', 'Nicht gesendet', 'Не отправлено'],
    refused: ['Your words could not be handed over: {detail}', 'Deine Worte konnten nicht übergeben werden: {detail}', 'Не удалось передать ваши слова: {detail}'],
    past: ['This has moved on in the meantime. Write to the run on its page.', 'Hier hat sich inzwischen etwas geändert. Schreib dem Lauf auf seiner Seite.', 'Здесь уже всё изменилось. Напишите на странице запуска.'],
  },
} satisfies Record<string, Row | Record<string, Row>>

type Tree = { [key: string]: Row | Tree }
type Words<T> = { [K in keyof T]: T[K] extends Row ? string : Words<T[K]> }
const isRow = (v: Row | Tree): v is Row => Array.isArray(v)
const pick = <T extends Tree>(tree: T, at: 0 | 1 | 2): Words<T> =>
  Object.fromEntries(Object.entries(tree).map(([key, v]) => [key, isRow(v) ? v[at] : pick(v, at)])) as Words<T>
export const sliceStore = { en: pick(words, 0), de: pick(words, 1), ru: pick(words, 2) }

import { en, strings as dialogs } from '@asset-browser/dialogs/strings'
import { dialogs as de } from '@asset-browser/i18n/de'
import { reword } from '@asset-browser/i18n/language'
import { dialogs as ru } from '@asset-browser/i18n/ru'
import { strings } from '@asset-browser/strings'

/** Where a page in a browser says something else than Mango on a computer. */
export function useOwnWords() {
  // A phone has nothing to drop.
  const finger = matchMedia('(pointer: coarse)').matches
  reword(strings, {
    en: {
      save: 'Download',
      saveAll: 'Download all',
      saving: what => `Downloading ${what}`,
      saveFailed: 'Could not download it',
      gone: 'You can’t open this collection',
      goneBody: 'It was deleted, or nobody has added you to it. Ask whoever sent you the link, or an admin of this Mango Cloud.',
      ...(finger ? { empty: 'No files yet.', emptyFolder: 'This folder is empty.' } : {}),
    },
    de: {
      save: 'Herunterladen',
      saveAll: 'Alles herunterladen',
      saving: what => `${what} wird heruntergeladen`,
      saveFailed: 'Herunterladen fehlgeschlagen',
      gone: 'Du kannst diese Sammlung nicht öffnen',
      goneBody: 'Sie wurde gelöscht, oder niemand hat dich hinzugefügt. Frag die Person, die dir den Link geschickt hat, oder einen Admin dieser Mango Cloud.',
      ...(finger ? { empty: 'Noch keine Dateien.', emptyFolder: 'Dieser Ordner ist leer.' } : {}),
    },
    ru: {
      save: 'Скачать',
      saveAll: 'Скачать всё',
      saving: what => `Скачивается: ${what}`,
      saveFailed: 'Не удалось скачать',
      gone: 'Вы не можете открыть эту коллекцию',
      goneBody: 'Её удалили, или вас в неё не добавили. Спросите того, кто прислал ссылку, или администратора этого Mango Cloud.',
      ...(finger ? { empty: 'Файлов пока нет.', emptyFolder: 'Эта папка пуста.' } : {}),
    },
  })
  reword(dialogs, {
    en: {
      startCloud: 'New collection',
      startCloudHint: () => 'Shared with the people you add',
      nobodyElse: 'Nobody else has an account here yet. An admin can invite people under People.',
      accessHint: { ...en.accessHint, view: 'Look, preview and download files' },
      saveVersion: when => `Download the version of ${when}`,
      saveFailed: 'Could not download it',
    },
    de: {
      startCloud: 'Neue Sammlung',
      startCloudHint: () => 'Geteilt mit Personen, die du hinzufügst',
      nobodyElse: 'Außer dir hat hier noch niemand ein Konto. Admins können unter „Personen“ einladen.',
      accessHint: { ...de.accessHint, view: 'Dateien ansehen, Vorschau zeigen und herunterladen' },
      saveVersion: when => `Version herunterladen: ${when}`,
      saveFailed: 'Herunterladen fehlgeschlagen',
    },
    ru: {
      startCloud: 'Новая коллекция',
      startCloudHint: () => 'Доступна тем, кого вы добавите',
      nobodyElse: 'Кроме вас, ни у кого здесь ещё нет учётной записи. Администратор может пригласить людей в разделе «Люди».',
      accessHint: { ...ru.accessHint, view: 'Смотреть и скачивать файлы' },
      saveVersion: when => `Скачать версию: ${when}`,
      saveFailed: 'Не удалось скачать',
    },
  })
}

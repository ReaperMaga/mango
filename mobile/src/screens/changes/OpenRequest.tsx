import { useState } from 'react'
import { Linking } from 'react-native'
import { useRouter } from 'expo-router'
import { GitPullRequestArrow } from 'lucide-react-native'
import type { LinkedItem } from '~/types/chat'
import { itemNumber, siteName } from '~/utils/forge'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { webUrl } from '@/remote/forge'
import { useForgeProvider } from '@/screens/useForge'
import { useLinks } from '@/state/links'
import { useThreads } from '@/state/threads'
import { useTheme } from '@/theme'
import { Banner, Button, ButtonRow, haptic, icon, ListRow, ListSection, Spinner } from '@/ui'
import { changes } from '.'
import { reasonOf } from './folder'

/** What was opened: where it is linked (null: no chat). */
interface Opened { link: LinkedItem; chat: string | null; text: string }

/**
 * Push the branch and open its pull request (a merge request on GitLab), or find the one already open, and link it to
 * the chat the screen came from, or to those working in this worktree.
 */
export function useOpenRequest(path: string, chatId: string) {
  const router = useRouter()
  const tr = useT()
  const t = useTheme()
  const provider = useForgeProvider(path)
  const gitlab = provider === 'gitlab'
  const [opening, setOpening] = useState(false)
  const [opened, setOpened] = useState<Opened | null>(null)

  const open = async () => {
    setOpening(true)
    setOpened(null)
    changes.say(path, null)
    try {
      await backend.gitPush(path)
      const item = await backend.ghPrCreate(path, null)
      const threads = useThreads.getState()
      const root = chatId ? threads.rootOf(chatId) : null
      const users = root ? [root] : Object.values(threads.threads).filter(c => !c.parentId && c.worktree === path)
      const link = useLinks.getState().adopt(users[0]?.id ?? null, item)
      for (const c of users.slice(1)) threads.link(c.id, link)
      haptic('success')
      const noun = tr(item.provider === 'gitlab' ? 'git.panel.mergeRequest' : 'git.panel.pullRequest')
      const said = tr('m.gitChanges.requestOpen', { noun, number: itemNumber(item), title: item.title })
      const linked = users.length ? tr(root ? 'm.gitChanges.linkedChat' : 'm.gitChanges.linkedChats') : ''
      setOpened({ link, chat: users[0]?.id ?? null, text: linked ? `${said}\n${linked}` : said })
    } catch (e) {
      haptic('warning')
      changes.say(path, { tone: 'error', text: reasonOf(e) })
    } finally {
      setOpening(false)
      void changes.refresh(path)
    }
  }

  const web = opened ? webUrl(opened.link) : null
  const banner = opened
    ? (
        <Banner
          message={opened.text}
          onDismiss={() => setOpened(null)}
          action={(
            <ButtonRow>
              {opened.chat ? <Button label={tr('m.gitChanges.showIt')} size="sm" onPress={() => router.push({ pathname: '/pull', params: { chat: opened.chat!, key: opened.link.key } })} /> : null}
              {web ? <Button label={tr('links.openOn', { site: siteName(opened.link.provider ?? 'github', opened.link.host) })} size="sm" variant={opened.chat ? 'ghost' : 'secondary'} onPress={() => { Linking.openURL(web).catch(() => {}) }} /> : null}
            </ButtonRow>
          )}
        />
      )
    : null

  const row = (branch: string, disabled: boolean) => (
    <ListSection line footer={tr(gitlab ? 'm.gitChanges.openMergeHint' : 'm.gitChanges.openPullHint', { branch })}>
      <ListRow
        title={tr(gitlab ? 'm.gitChanges.openMerge' : 'm.gitChanges.openPull')}
        leading={opening
          ? <Spinner size={icon.small} label={tr(gitlab ? 'm.gitChanges.openMerge' : 'm.gitChanges.openPull')} />
          : <GitPullRequestArrow size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
        accessory="none"
        disabled={disabled || opening}
        onPress={() => void open()}
      />
    </ListSection>
  )
  return { opening, banner, row }
}

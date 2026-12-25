import { useEffect, useRef, useState } from 'react'
import { Linking } from 'react-native'
import { useRouter } from 'expo-router'
import { GitPullRequestArrow } from 'lucide-react-native'
import type { LinkedItem } from '~/types/chat'
import { itemNumber, siteName } from '~/utils/forge'
import { useT, type Translate } from '@/i18n'
import { backend } from '@/remote'
import { webUrl } from '@/remote/forge'
import { requestBlock, type RequestBlock } from '@/remote/gitBatch'
import { useForgeProvider } from '@/screens/useForge'
import { useLinks } from '@/state/links'
import { useThreads } from '@/state/threads'
import { useTheme } from '@/theme'
import { Banner, Button, ButtonRow, haptic, icon, ListRow, ListSection, Spinner } from '@/ui'
import { changes } from '.'
import { reasonOf } from './folder'

/** What was opened: where it is linked (null: no chat). */
interface Opened { link: LinkedItem; chat: string | null; text: string }

/** Why it can't be opened from here: the desktop's `prBlocked`, for the phone's base, the default branch. */
function reason(block: RequestBlock, gitlab: boolean, tr: Translate): string {
  switch (block.why) {
    case 'noRemote': return tr(gitlab ? 'git.panel.mrNeedRemote' : 'git.panel.prNeedRemote')
    case 'detached': return tr('git.panel.detachedPr')
    case 'onBase': return tr('m.gitChanges.onBase', { base: block.base })
    case 'nothingNew': return tr('git.panel.noProposal', { base: block.base })
  }
}

/**
 * Push the branch and open its pull request (a merge request on GitLab), or find the one already open, and link it to
 * the chat the screen came from, or to those working in this worktree. `at` changes whenever the branch or its commits
 * may have: then it is asked again whether there is anything to open one for. Null: not known yet.
 */
export function useOpenRequest(path: string, chatId: string, at: string | null) {
  const router = useRouter()
  const tr = useT()
  const t = useTheme()
  const provider = useForgeProvider(path)
  const gitlab = provider === 'gitlab'
  const [opening, setOpening] = useState(false)
  const [opened, setOpened] = useState<Opened | null>(null)

  /** Undefined until it was read; null when nothing speaks against it. */
  const [block, setBlock] = useState<RequestBlock | null>()
  const asked = useRef(0)
  useEffect(() => {
    if (at === null) return
    const mine = ++asked.current
    // What can't be read stands in nobody's way: opening it says what is wrong.
    void requestBlock(backend, path).catch(() => null).then((b) => { if (asked.current === mine) setBlock(b) })
  }, [path, at])

  const open = async () => {
    setOpening(true)
    setOpened(null)
    changes.say(path, null)
    try {
      // Once more, before anything is pushed: the folder may have moved since.
      const now = await requestBlock(backend, path)
      setBlock(now)
      if (now) throw new Error(reason(now, gitlab, tr))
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
      changes.say(path, { tone: 'error', text: () => reasonOf(e) })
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

  const row = (branch: string | null, disabled: boolean) => (
    <ListSection line footer={branch && !block ? tr(gitlab ? 'm.gitChanges.openMergeHint' : 'm.gitChanges.openPullHint', { branch }) : undefined}>
      <ListRow
        title={tr(gitlab ? 'm.gitChanges.openMerge' : 'm.gitChanges.openPull')}
        leading={opening
          ? <Spinner size={icon.small} label={tr(gitlab ? 'm.gitChanges.openMerge' : 'm.gitChanges.openPull')} />
          : <GitPullRequestArrow size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
        subtitle={block ? reason(block, gitlab, tr) : undefined}
        subtitleLines={3}
        accessory="none"
        disabled={disabled || opening || block !== null}
        onPress={() => void open()}
      />
    </ListSection>
  )
  return { opening, banner, row }
}

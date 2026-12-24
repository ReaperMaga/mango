import type { ReactNode } from 'react'
import { View } from 'react-native'
import { Stack, useLocalSearchParams } from 'expo-router'
import { useT } from '@/i18n'
import { backend } from '@/remote'
import { projectName } from '@/screens/names'
import { ScreenScroll } from '@/screens/Screen'
import { Terminal } from '@/screens/Terminal'
import { ActionsTool } from '@/screens/tools/ActionsTool'
import { BrowserTool } from '@/screens/tools/BrowserTool'
import { FileEditor } from '@/screens/tools/FileEditor'
import { lastPart, pathOf } from '@/screens/tools/files'
import { FilesTool } from '@/screens/tools/FilesTool'
import { GitTool } from '@/screens/tools/GitTool'
import { useForgeProvider } from '@/screens/useForge'
import { makeStyles } from '@/theme'
import { EmptyState, Text } from '@/ui'

type Params = { path?: string; tool?: string; base?: string; folder?: string; file?: string; port?: string; ports?: string }

/**
 * One of a project's tools, named in the header over its project. In Files every folder and every file is a screen of
 * its own (`folder`, `file`: paths inside the project, written by `toParam`), so the back swipe goes up a level.
 */
export default function Workspace() {
  const { path = '', tool = '', base = '', folder, file, port, ports } = useLocalSearchParams<Params>()
  const tr = useT()
  const s = useStyles()
  // Actions is Pipelines on GitLab, which is known only once the project's remotes were read.
  const provider = useForgeProvider(['git', 'terminal', 'browser', 'files'].includes(tool) ? null : path)

  const tools: Record<string, () => [title: string, body: ReactNode]> = {
    git: () => [tr('m.git.title'), <ScreenScroll><GitTool path={path} base={base} /></ScreenScroll>],
    terminal: () => [tr('shell.tools.terminal'), <Terminal key={path} path={path} />],
    browser: () => [tr('terminal.browser.label'), <BrowserTool key={path} path={path} port={port} ports={ports} />],
    actions: () => [
      tr(provider === 'gitlab' ? 'shell.tools.pipelines' : 'shell.tools.actions'),
      <ScreenScroll><ActionsTool path={path} /></ScreenScroll>,
    ],
    files: () => {
      const at = pathOf(file ?? folder)
      if (at === null) return [tr('shell.tools.files'), <ScreenScroll><EmptyState title={tr('files.tree.unreadable')} body={tr('m.tools.outside')} /></ScreenScroll>]
      return [
        at ? lastPart(at) : tr('shell.tools.files'),
        file && at ? <FileEditor key={`${path}\n${at}`} path={path} file={at} /> : <FilesTool key={`${path}\n${at}`} path={path} folder={at} />,
      ]
    },
  }
  const [title, body] = (Object.hasOwn(tools, tool) ? tools[tool]! : tools.actions!)()
  const project = [projectName(path), backend.real ? '' : tr('shell.usage.simulated')].filter(Boolean).join(' · ')

  return (
    <>
      <Stack.Screen
        options={{
          title,
          headerTitle: () => (
            <View style={s.title} accessible accessibilityRole="header" accessibilityLabel={`${title}, ${project}`}>
              <Text variant="label" numberOfLines={1} ellipsizeMode="middle" maxFontSizeMultiplier={1.2}>{title}</Text>
              <Text variant="caption" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.2}>{project}</Text>
            </View>
          ),
        }}
      />
      {body}
    </>
  )
}

const useStyles = makeStyles(() => ({
  title: { alignItems: 'center', maxWidth: 220 },
}))

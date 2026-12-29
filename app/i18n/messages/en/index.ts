import { runUI } from '../runUI.ts'
import { graphUI } from '../graphUI.ts'
import { slices } from '../slices.ts'
import { sliceStore } from '../sliceStore.ts'
import { teamUI } from '../teamUI.ts'
import { setupUI } from '../setupUI.ts'
import { actions } from './actions.ts'
import { agents } from './agents.ts'
import { appearance } from './appearance.ts'
import { behavior } from './behavior.ts'
import { chat } from './chat.ts'
import { common } from './common.ts'
import { dashboard } from './dashboard.ts'
import { envs } from './envs.ts'
import { files } from './files.ts'
import { general } from './general.ts'
import { git } from './git.ts'
import { links } from './links.ts'
import { lore } from './lore.ts'
import { notifications } from './notifications.ts'
import { orchestrator } from './orchestrator.ts'
import { plugins } from './plugins.ts'
import { project } from './project.ts'
import { releases } from './releases.ts'
import { rules } from './rules.ts'
import { run } from './run.ts'
import { settings } from './settings.ts'
import { shell } from './shell.ts'
import { start } from './start.ts'
import { terminal } from './terminal.ts'
import { worktrees } from './worktrees.ts'

/** English: the source, and the shape every other language has to fill. */
export const en = {
  actions,
  agents,
  appearance,
  behavior,
  chat,
  common,
  dashboard,
  envs,
  files,
  general,
  git,
  links,
  lore,
  notifications,
  orchestrator,
  setupUI: setupUI.en,
  runUI: runUI.en,
  graphUI: graphUI.en,
  slices: slices.en,
  sliceStore: sliceStore.en,
  teamUI: teamUI.en,
  plugins,
  project,
  releases,
  rules,
  run,
  settings,
  shell,
  start,
  terminal,
  worktrees,
}

export type Messages = typeof en

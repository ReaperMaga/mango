import { actions as enActions } from '~/i18n/messages/en/actions'
import { agents as enAgents } from '~/i18n/messages/en/agents'
import { appearance as enAppearance } from '~/i18n/messages/en/appearance'
import { behavior as enBehavior } from '~/i18n/messages/en/behavior'
import { chat as enChat } from '~/i18n/messages/en/chat'
import { common as enCommon } from '~/i18n/messages/en/common'
import { envs as enEnvs } from '~/i18n/messages/en/envs'
import { files as enFiles } from '~/i18n/messages/en/files'
import { general as enGeneral } from '~/i18n/messages/en/general'
import { git as enGit } from '~/i18n/messages/en/git'
import { links as enLinks } from '~/i18n/messages/en/links'
import { notifications as enNotifications } from '~/i18n/messages/en/notifications'
import { orchestrator as enOrchestrator } from '~/i18n/messages/en/orchestrator'
import { project as enProject } from '~/i18n/messages/en/project'
import { releases as enReleases } from '~/i18n/messages/en/releases'
import { rules as enRules } from '~/i18n/messages/en/rules'
import { run as enRun } from '~/i18n/messages/en/run'
import { settings as enSettings } from '~/i18n/messages/en/settings'
import { shell as enShell } from '~/i18n/messages/en/shell'
import { terminal as enTerminal } from '~/i18n/messages/en/terminal'
import { worktrees as enWorktrees } from '~/i18n/messages/en/worktrees'
import { actions as deActions } from '~/i18n/messages/de/actions'
import { agents as deAgents } from '~/i18n/messages/de/agents'
import { appearance as deAppearance } from '~/i18n/messages/de/appearance'
import { behavior as deBehavior } from '~/i18n/messages/de/behavior'
import { chat as deChat } from '~/i18n/messages/de/chat'
import { common as deCommon } from '~/i18n/messages/de/common'
import { envs as deEnvs } from '~/i18n/messages/de/envs'
import { files as deFiles } from '~/i18n/messages/de/files'
import { general as deGeneral } from '~/i18n/messages/de/general'
import { git as deGit } from '~/i18n/messages/de/git'
import { links as deLinks } from '~/i18n/messages/de/links'
import { notifications as deNotifications } from '~/i18n/messages/de/notifications'
import { orchestrator as deOrchestrator } from '~/i18n/messages/de/orchestrator'
import { project as deProject } from '~/i18n/messages/de/project'
import { releases as deReleases } from '~/i18n/messages/de/releases'
import { rules as deRules } from '~/i18n/messages/de/rules'
import { run as deRun } from '~/i18n/messages/de/run'
import { settings as deSettings } from '~/i18n/messages/de/settings'
import { shell as deShell } from '~/i18n/messages/de/shell'
import { terminal as deTerminal } from '~/i18n/messages/de/terminal'
import { worktrees as deWorktrees } from '~/i18n/messages/de/worktrees'
import { actions as ruActions } from '~/i18n/messages/ru/actions'
import { agents as ruAgents } from '~/i18n/messages/ru/agents'
import { appearance as ruAppearance } from '~/i18n/messages/ru/appearance'
import { behavior as ruBehavior } from '~/i18n/messages/ru/behavior'
import { chat as ruChat } from '~/i18n/messages/ru/chat'
import { common as ruCommon } from '~/i18n/messages/ru/common'
import { envs as ruEnvs } from '~/i18n/messages/ru/envs'
import { files as ruFiles } from '~/i18n/messages/ru/files'
import { general as ruGeneral } from '~/i18n/messages/ru/general'
import { git as ruGit } from '~/i18n/messages/ru/git'
import { links as ruLinks } from '~/i18n/messages/ru/links'
import { notifications as ruNotifications } from '~/i18n/messages/ru/notifications'
import { orchestrator as ruOrchestrator } from '~/i18n/messages/ru/orchestrator'
import { project as ruProject } from '~/i18n/messages/ru/project'
import { releases as ruReleases } from '~/i18n/messages/ru/releases'
import { rules as ruRules } from '~/i18n/messages/ru/rules'
import { run as ruRun } from '~/i18n/messages/ru/run'
import { settings as ruSettings } from '~/i18n/messages/ru/settings'
import { shell as ruShell } from '~/i18n/messages/ru/shell'
import { terminal as ruTerminal } from '~/i18n/messages/ru/terminal'
import { worktrees as ruWorktrees } from '~/i18n/messages/ru/worktrees'
import { graphUI } from '~/i18n/messages/graphUI'
import { runUI } from '~/i18n/messages/runUI'
import { setupUI } from '~/i18n/messages/setupUI'
import { slices } from '~/i18n/messages/slices'
import { teamUI } from '~/i18n/messages/teamUI'

/** The desktop's messages the phone shows too, by the desktop's own keys (`shell.status.error`). Its index also holds what the phone has no use for. */
const en = {
  actions: enActions,
  agents: enAgents,
  appearance: enAppearance,
  behavior: enBehavior,
  chat: enChat,
  common: enCommon,
  envs: enEnvs,
  files: enFiles,
  general: enGeneral,
  git: enGit,
  links: enLinks,
  notifications: enNotifications,
  orchestrator: enOrchestrator,
  project: enProject,
  releases: enReleases,
  rules: enRules,
  run: enRun,
  settings: enSettings,
  shell: enShell,
  terminal: enTerminal,
  worktrees: enWorktrees,
  graphUI: graphUI.en,
  runUI: runUI.en,
  setupUI: setupUI.en,
  slices: slices.en,
  teamUI: teamUI.en,
}

export type Desktop = typeof en

/** The same messages in another language: every key, any text. */
type Translated<T> = { readonly [K in keyof T]: T[K] extends string ? string : Translated<T[K]> }

const de: Translated<Desktop> = {
  actions: deActions,
  agents: deAgents,
  appearance: deAppearance,
  behavior: deBehavior,
  chat: deChat,
  common: deCommon,
  envs: deEnvs,
  files: deFiles,
  general: deGeneral,
  git: deGit,
  links: deLinks,
  notifications: deNotifications,
  orchestrator: deOrchestrator,
  project: deProject,
  releases: deReleases,
  rules: deRules,
  run: deRun,
  settings: deSettings,
  shell: deShell,
  terminal: deTerminal,
  worktrees: deWorktrees,
  graphUI: graphUI.de,
  runUI: runUI.de,
  setupUI: setupUI.de,
  slices: slices.de,
  teamUI: teamUI.de,
}

const ru: Translated<Desktop> = {
  actions: ruActions,
  agents: ruAgents,
  appearance: ruAppearance,
  behavior: ruBehavior,
  chat: ruChat,
  common: ruCommon,
  envs: ruEnvs,
  files: ruFiles,
  general: ruGeneral,
  git: ruGit,
  links: ruLinks,
  notifications: ruNotifications,
  orchestrator: ruOrchestrator,
  project: ruProject,
  releases: ruReleases,
  rules: ruRules,
  run: ruRun,
  settings: ruSettings,
  shell: ruShell,
  terminal: ruTerminal,
  worktrees: ruWorktrees,
  graphUI: graphUI.ru,
  runUI: runUI.ru,
  setupUI: setupUI.ru,
  slices: slices.ru,
  teamUI: teamUI.ru,
}

export const desktop = { en, de, ru }

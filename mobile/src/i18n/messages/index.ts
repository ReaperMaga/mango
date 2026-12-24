import { builds } from './builds'
import { chat } from './chat'
import { composer } from './composer'
import { device } from './device'
import { envs } from './envs'
import { errors } from './errors'
import { git } from './git'
import { github } from './github'
import { home } from './home'
import { kit } from './kit'
import { mission } from './mission'
import { run } from './run'
import { settings } from './settings'
import { setup } from './setup'
import { tools } from './tools'
import { usage } from './usage'

/** The phone's own messages, one file per area. Their keys are `m.<area>.<name>`. */
export const phone = { kit, home, chat, composer, settings, envs, mission, tools, github, git, run, setup, errors, usage, builds, device }

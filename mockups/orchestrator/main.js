import { createApp } from 'vue'
import '@fontsource-variable/geist'
import '@fontsource-variable/geist-mono'
import '~/assets/css/tokens.css'
import '~/assets/css/base.css'
import '~/assets/css/parts.css'
import UiButton from '~/components/ui/UiButton.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import UiSearch from '~/components/ui/UiSearch.vue'
import UiSegmented from '~/components/ui/UiSegmented.vue'
import UiRadio from '~/components/ui/UiRadio.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import IconButton from '~/components/ui/IconButton.vue'
import RipenessDot from '~/components/ui/RipenessDot.vue'
import AgentIcon from '~/components/ui/AgentIcon.vue'
import MangoMark from '~/components/ui/MangoMark.vue'
import App from './App.vue'
import './base.css'

const app = createApp(App)
const controls = { UiButton, UiInput, UiTextarea, UiSearch, UiSegmented, UiRadio,
  UiDialog, IconButton, UiIconButton: IconButton, RipenessDot, AgentIcon, MangoMark }
for (const [name, component] of Object.entries(controls)) app.component(name, component)
app.mount('#prototype')

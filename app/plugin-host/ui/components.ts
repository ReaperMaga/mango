import { computed, defineComponent, h, markRaw, ref, type Component, type PropType } from 'vue'
import ChatMarkdown from '~/components/chat/ChatMarkdown.vue'
import IconButton from '~/components/ui/IconButton.vue'
import ProjectBadge from '~/components/ui/ProjectBadge.vue'
import RipenessDot from '~/components/ui/RipenessDot.vue'
import UiButton from '~/components/ui/UiButton.vue'
import UiCheckbox from '~/components/ui/UiCheckbox.vue'
import UiDialog from '~/components/ui/UiDialog.vue'
import UiField from '~/components/ui/UiField.vue'
import UiInput from '~/components/ui/UiInput.vue'
import UiMenu from '~/components/ui/UiMenu.vue'
import UiSearch from '~/components/ui/UiSearch.vue'
import UiSegmented from '~/components/ui/UiSegmented.vue'
import UiSelect from '~/components/ui/UiSelect.vue'
import UiSwitch from '~/components/ui/UiSwitch.vue'
import UiTextarea from '~/components/ui/UiTextarea.vue'
import { useThreads } from '~/stores/threads'
import { useWorkspace } from '~/stores/workspace'
import { hasUnreadResult } from '~/types/chat'
import { baseName } from '~/utils/paths'
import { pluginRowItems } from '../menus'
import type { PluginIcon as IconSource, PluginMenuRow, PluginUiComponents } from '../types'
import { iconComponent } from '../icons'
import PluginIcon from './PluginIcon.vue'

/**
 * Mango's own controls for plugins (`ui.components`), whose modules cannot import them. Most are the
 * components themselves; the wrappers here take what a plugin has (a chat's id, a project's path, its own
 * kinds of icon). Their props are part of the plugin API: docs/plugins.md lists them.
 */

type Placement = 'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'

/** UiMenu with a plugin's rows. Each plugin has its own, so a row that fails lands in its log. */
const menuOf = (pluginId: string): Component => defineComponent({
  name: 'PluginMenu',
  props: {
    items: { type: Array as PropType<PluginMenuRow[]>, required: true },
    placement: String as PropType<Placement>,
    width: Number,
    label: String,
    maxHeight: Number,
    maxWidth: Number,
  },
  setup(props, { slots, expose }) {
    const menu = ref<InstanceType<typeof UiMenu> | null>(null)
    const items = computed(() => pluginRowItems(pluginId, props.items))
    expose({
      show: () => menu.value?.show(),
      showAt: (x: number, y: number) => menu.value?.showAt(x, y),
      close: () => menu.value?.close(),
      toggle: () => menu.value?.toggle(),
    })
    return () => h(UiMenu, { ...props, items: items.value, ref: menu }, slots)
  },
})

/** A chat's status dot, as its sidebar row draws it. */
const ThreadDot = defineComponent({
  name: 'PluginThreadDot',
  props: { threadId: String as PropType<string | null>, size: Number },
  setup(props) {
    const threads = useThreads()
    return () => {
      const t = threads.byId(props.threadId)
      if (!t) return null
      return h(RipenessDot, {
        status: t.archived ? 'archived' : t.status,
        size: props.size,
        unseen: hasUnreadResult(t) || (!t.archived && !t.seen && t.status === 'waiting'),
      })
    }
  },
})

/** A project's badge, in the colour the user gave it. */
const PluginProjectBadge = defineComponent({
  name: 'PluginProjectBadge',
  props: { path: { type: String, required: true }, name: String, size: String as PropType<'sm' | 'md'> },
  setup(props) {
    const ws = useWorkspace()
    return () => h(ProjectBadge, {
      path: props.path,
      name: props.name || ws.openProjects.find(p => p.path === props.path)?.name || baseName(props.path),
      hue: ws.projectPrefs[props.path]?.color,
      size: props.size,
    })
  },
})

/** Markdown as a chat reply shows it, outside a chat: raw HTML escaped, pictures only from files, links as they open anywhere. */
const Markdown = defineComponent({
  name: 'PluginMarkdown',
  props: { text: String, base: String as PropType<string | null> },
  setup: props => () => h(ChatMarkdown, { text: String(props.text ?? ''), base: props.base ?? null, threadId: null }),
})

/** A field of Mango's that takes a plugin's own kinds of icon; everything else (attributes, listeners, slots, `focus()`) is the field's. */
const iconField = (name: string, field: Component): Component => defineComponent({
  name,
  inheritAttrs: false,
  setup(_, { attrs, slots, expose }) {
    const el = ref<{ focus?: (o?: FocusOptions) => void; blur?: () => void; select?: () => void; el?: HTMLElement | null } | null>(null)
    expose({ focus: (o?: FocusOptions) => el.value?.focus?.(o), blur: () => el.value?.blur?.(), select: () => el.value?.select?.(), el: computed(() => el.value?.el ?? null) })
    const drawn = (o: { icon?: IconSource }) => (o && typeof o === 'object' && o.icon ? { ...o, icon: iconComponent(o.icon) } : o)
    return () => h(field, {
      ...attrs,
      ...(attrs.icon ? { icon: iconComponent(attrs.icon as IconSource) } : {}),
      ...(Array.isArray(attrs.options) ? { options: attrs.options.map(drawn) } : {}),
      ref: el,
    }, slots)
  },
})

const shared = {
  Button: UiButton,
  IconButton,
  Field: UiField,
  Input: iconField('PluginInput', UiInput),
  Search: UiSearch,
  Textarea: UiTextarea,
  Select: iconField('PluginSelect', UiSelect as Component),
  Segmented: iconField('PluginSegmented', UiSegmented as Component),
  Switch: UiSwitch,
  Checkbox: UiCheckbox as Component,
  Dialog: UiDialog,
  Icon: PluginIcon,
  ThreadDot,
  ProjectBadge: PluginProjectBadge,
  Markdown,
}
for (const c of Object.values(shared)) markRaw(c as object)

export const pluginComponents = (pluginId: string): PluginUiComponents => markRaw({ ...shared, Menu: markRaw(menuOf(pluginId)) })

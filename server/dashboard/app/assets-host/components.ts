import { computed, defineComponent, h, markRaw, ref, type Component, type PropType } from 'vue'
import IconButton from '~/components/ui/IconButton.vue'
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
import { iconComponent } from '~/plugin-host/icons'
import { pluginRowItems } from '~/plugin-host/menus'
import type { PluginMenuRow, PluginUiComponents } from '~/plugin-host/types'
import PluginIcon from '~/plugin-host/ui/PluginIcon.vue'

/** Whose the toasts, menus and dialogs are in `~/plugin-host/uiState`. */
export const ASSETS_ID = 'asset-browser'

/** UiMenu with the rows a plugin has. */
const Menu = defineComponent({
  name: 'AssetsMenu',
  props: {
    items: { type: Array as PropType<PluginMenuRow[]>, required: true },
    placement: String as PropType<'bottom-start' | 'bottom-end' | 'top-start' | 'top-end'>,
    width: Number,
    label: String,
  },
  setup(props, { slots }) {
    const items = computed(() => pluginRowItems(ASSETS_ID, props.items))
    return () => h(UiMenu, { ...props, items: items.value }, slots)
  },
})

/** UiInput with its icon by name. */
const Input = defineComponent({
  name: 'AssetsInput',
  inheritAttrs: false,
  setup(_, { attrs, slots, expose }) {
    const field = ref<InstanceType<typeof UiInput> | null>(null)
    expose({ focus: (o?: FocusOptions) => field.value?.focus(o), select: () => field.value?.select() })
    return () => h(UiInput, { ...attrs, ...(typeof attrs.icon === 'string' ? { icon: iconComponent(attrs.icon) } : {}), ref: field }, slots)
  },
})

/** What only a chat has: nothing here asks for it. */
const Nothing = defineComponent({ name: 'AssetsNothing', setup: () => () => null })

/**
 * The shared controls, as the desktop gives them to its plugins (`~/plugin-host/ui/components.ts`, which also brings all that
 * shows a chat).
 */
export const components: PluginUiComponents = markRaw(Object.fromEntries(Object.entries({
  Button: UiButton,
  IconButton,
  Menu,
  Field: UiField,
  Input,
  Search: UiSearch,
  Textarea: UiTextarea,
  Select: UiSelect as Component,
  Segmented: UiSegmented as Component,
  Switch: UiSwitch,
  Checkbox: UiCheckbox as Component,
  Dialog: UiDialog,
  Icon: PluginIcon,
  ThreadDot: Nothing,
  ProjectBadge: Nothing,
  Markdown: Nothing,
} satisfies Record<keyof PluginUiComponents, Component>).map(([name, c]) => [name, markRaw(c)])) as unknown as PluginUiComponents)

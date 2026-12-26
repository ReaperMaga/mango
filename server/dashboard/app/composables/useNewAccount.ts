import { handleFrom, validHandle, validName, validPassword } from '@/utils/account'

/** The fields of a new account, for the first owner, an invite and someone an organisation let in. */
export function useNewAccount(withPassword = true) {
  const { t } = useI18n()
  const name = ref('')
  const handle = ref('')
  const password = ref('')
  const touched = ref(false)
  /** The handle follows the name until it is typed in. */
  const own = ref(false)
  watch(name, (v) => { if (!own.value) handle.value = handleFrom(v) })

  const nameError = computed(() => (touched.value && !validName(name.value) ? t('dashboard.fields.nameEmpty') : null))
  const handleError = computed(() => (touched.value && !validHandle(handle.value) ? t('dashboard.fields.handleBad') : null))
  const asked = ref(withPassword)
  const passwordError = computed(() => (touched.value && asked.value && !validPassword(password.value) ? t('dashboard.fields.passwordShort') : null))
  /** Whether it can be sent; from now on each field says what is wrong with it. */
  function check(needsPassword = withPassword) {
    asked.value = needsPassword
    touched.value = true
    return !nameError.value && !handleError.value && !passwordError.value
  }
  return reactive({ name, handle, password, own, nameError, handleError, passwordError, check })
}
export type NewAccount = ReturnType<typeof useNewAccount>

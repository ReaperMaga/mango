import { t } from '../i18n/index.ts'
import { chatTextRules } from './chatTextRules.ts'

/** The texts Mango keeps in a chat, shown in the interface language (`chatTextRules.ts`). */
export const { chatTitle, toolLabel, toolSummary, askTitle, approvalReason, noticeText, contextPart } =
  chatTextRules((key, values) => (typeof values === 'number' ? t(key, values) : t(key, values ?? {})))

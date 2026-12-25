import { View } from 'react-native'
import { ANSWERS, type YesNoQuestion } from '~/utils/yesNo'
import { useT } from '@/i18n'
import { makeStyles, space } from '@/theme'
import { Button, Text } from '@/ui'
import { ComposerRow } from './ComposerRow'

/**
 * The agent's last reply ended in a yes/no question: it stands in the composer's box with No and Yes, each sending that
 * word as your message (the desktop's `ChatAnswer.vue`). The words are the reply's own language, so the buttons show
 * exactly what goes out.
 */
export function ChatAnswer({ question, onAnswer }: { question: YesNoQuestion; onAnswer: (word: string) => void }) {
  const tr = useT()
  const s = useStyles()
  const words = ANSWERS[question.language]
  const button = (word: string, primary = false) => (
    <Button label={word} variant={primary ? 'primary' : 'secondary'} size="sm" haptic="light" accessibilityHint={tr('chat.answer.send', { answer: word })} onPress={() => onAnswer(word)} />
  )
  return (
    <View role="group" aria-label={tr('chat.answer.label')}>
      <ComposerRow end={<>{button(words.no)}{button(words.yes, true)}</>}>
        <Text variant="bodySm" selectable numberOfLines={4} style={s.question}>{question.question}</Text>
      </ComposerRow>
    </View>
  )
}

const useStyles = makeStyles(() => ({ question: { paddingVertical: space[1] } }))

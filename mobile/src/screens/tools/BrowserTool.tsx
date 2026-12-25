import { useState } from 'react'
import { Globe } from 'lucide-react-native'
import { useT } from '@/i18n'
import { validPort } from '@/remote/sessions'
import { Preview } from '@/screens/Preview'
import { ScreenScroll } from '@/screens/Screen'
import { useTheme } from '@/theme'
import { Button, icon, ListRow, ListSection, Sheet, Text, TextField } from '@/ui'

/** A port typed or named by a route, or null when it is none that may be opened. */
const portOf = (value: string) => { try { return validPort(value) } catch { return null } }

/**
 * A development server in the environment, over a tunnel that stays open only while its sheet does. `port` fills in the
 * field; `ports` are those the project's terminal printed, comma-separated.
 */
export function BrowserTool({ path, port = '', ports = '' }: { path: string; port?: string; ports?: string }) {
  const tr = useT()
  const t = useTheme()
  const [value, setValue] = useState(() => (portOf(port) ? port : ''))
  const [active, setActive] = useState<number | null>(null)
  const [wrong, setWrong] = useState(false)
  const found = [...new Set(ports.split(',').map(portOf))].filter(n => n !== null)

  const open = () => {
    const n = portOf(value)
    setWrong(!n)
    setActive(n)
  }
  return (
    <ScreenScroll>
      <TextField
        label={tr('m.tools.port')}
        value={value}
        mono
        keyboardType="number-pad"
        placeholder="3000"
        maxLength={5}
        error={wrong ? tr('m.tools.portRange') : null}
        returnKeyType="go"
        onChangeText={(v) => { setValue(v); setWrong(false) }}
        onSubmitEditing={open}
      />
      <Text variant="caption" tone="subtle">{tr('m.tools.portHint')}</Text>
      <Button label={tr('m.tools.openPreview')} variant="primary" block disabled={!value} onPress={open} />
      {found.length
        ? (
            <ListSection title={tr('m.tools.portsFound')}>
              {found.map(n => (
                <ListRow
                  key={n}
                  title={`localhost:${n}`}
                  mono
                  leading={<Globe size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
                  accessibilityHint={tr('m.tools.openPreview')}
                  onPress={() => { setValue(String(n)); setWrong(false); setActive(n) }}
                />
              ))}
            </ListSection>
          )
        : null}
      {active
        ? <Sheet visible size="large" scroll={false} title={`localhost:${active}`} onClose={() => setActive(null)}><Preview path={path} port={active} /></Sheet>
        : null}
    </ScreenScroll>
  )
}

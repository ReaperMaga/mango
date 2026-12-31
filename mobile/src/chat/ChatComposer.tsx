import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Animated, Image, Linking, Platform, Pressable, ScrollView, TextInput, View, type TextInputInstance } from 'react-native'
import { useRouter } from 'expo-router'
import { ArrowUp, ChevronDown, FileText, Mic, Paperclip, Square, X } from 'lucide-react-native'
import { AGENTS, EFFORT_LABELS, type AgentId, type ContextUsage, type PermissionMode } from '~/types/chat'
import { isCommand } from '~/utils/replies'
import { contextLevel } from '~/agents/context'
import { useAgentCommands } from '@/agents/commands'
import { useAgentModels } from '@/agents/models'
import { useT, type Key } from '@/i18n'
import { settingsHref } from '@/screens/settings/sections'
import { easeInOut, makeStyles, space, useReducedMotion, useTheme } from '@/theme'
import { Badge, Button, haptic, height, icon, IconButton, line, SHEET_GONE, Spinner, Text } from '@/ui'
import { clock, useDictation } from '@/voice'
import { AskPicker } from './AskPicker'
import { ChatCommandMenu } from './ChatCommandMenu'
import { ContextButton } from './ChatContext'
import { commandsFor, matchCommands, pickedText, slashQuery, type CommandMatch } from './commands'
import { COMPOSER_PAD, ComposerBox, ComposerNotice } from './ComposerRow'
import { ModeSheet, modelName, PERMISSION_MODES, RunSheet } from './RunSheet'

export { PERMISSION_MODES }

export interface ChatComposerProps {
  /** Orchestrator fields have their own explicit action below the composer. */
  draftOnly?: boolean
  /** What stands in the bar instead of the model and the permissions (who reads it, and when). Commands are the chat's: `/` lists none here, and a message needs words. */
  controls?: ReactNode
  /**
   * The box of a run of slices: one row while nothing is written, without a bar of controls. `answers`: what can be pressed
   * instead of writing; they stand under the field, in the place of send. `mute`: only they are there, and no field. `meant`
   * lets a press on the field's buttons through, which come to stand where an answer was. Commands are as with `controls`;
   * files may go without words.
   */
  compact?: { answers?: ReactNode; mute?: boolean; meant: (press: () => void) => () => void }
  /** The field took the keyboard, or gave it back. */
  onFocused?: (on: boolean) => void
  /** Nothing can be sent now, but one can go on writing. */
  blocked?: boolean
  /** Counted up to put the caret in the field. */
  focus?: number
  onRecording?: (busy: boolean) => void
  /** The draft. The composer never clears it itself: the parent does after `onSend`. */
  value: string
  onChangeText: (text: string) => void
  onSend: (text: string) => void
  /** What the chat waits for, a `ComposerRow` each, in the box above the text. */
  status?: ReactNode
  /** Stop the run, where no row in `status` offers it. Shown while `running`. */
  onStop?: () => void
  /** The agent is at work: a message goes into the queue, or into the turn when `steers`. */
  running?: boolean
  steers?: boolean
  /** The chat has messages already: the next one is a reply. */
  started?: boolean
  agent: AgentId
  model: string
  mode: PermissionMode
  /** The chosen reasoning effort; null leaves it to the CLI. */
  effort?: string | null
  onModelChange?: (model: string, efforts: string[]) => void
  onModeChange?: (mode: PermissionMode) => void
  onEffortChange?: (effort: string | null) => void
  placeholder?: string
  /** Nothing can be sent (an Orchestrator field while its action runs). */
  disabled?: boolean
  autoFocus?: boolean
  /** Files going with the next message, shown over the input. */
  attachments?: readonly ComposerAttachment[]
  /** Offer to attach files (the paperclip). */
  onAttach?: () => void
  onRemoveAttachment?: (key: string) => void
  /**
   * The folder the agent runs in (the chat's worktree or project). With it, typing `/` asks the
   * agent's CLI there for its commands; without, the list is Mango's and the built-in stand-ins.
   */
  workdir?: string | null
  /** The chat's context window at its last reading (null: none yet). Left out: not offered. */
  context?: ContextUsage | null
  /** The context window is being read from the CLI. */
  contextPending?: boolean
  /** Open the context window's details (from the model's sheet, and from the bar once the window runs short). */
  onContext?: () => void
}

/** An attachment as the composer shows it: still uploading, ready, or failed (with why). */
export interface ComposerAttachment {
  key: string
  name: string
  thumb?: string
  state: 'uploading' | 'ready' | 'error'
  error?: string
}

/**
 * The one box at the bottom of a chat (the desktop's `ChatComposer.vue`): what the chat waits for, the files, the text,
 * and a row of controls. The model and the permissions are words that open sheets; send is the only filled button. While
 * the agent works a message is queued or steers, and stopping is the working row's.
 *
 * The microphone dictates into the draft (`@/voice`): the words appear as they are heard, at the
 * caret or after the text. While it listens the model and permissions give way to the recording state (a pulsing
 * dot, the clock, a level meter) and a discard button, as on the desktop.
 */
export function ChatComposer(props: ChatComposerProps) {
  const { value, onChangeText, onSend, onStop, running = false, steers = false, agent, model, mode, effort = null, onModelChange, onModeChange, onEffortChange, disabled = false, autoFocus } = props
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const [focused, setFocused] = useState(false)
  const [sheet, setSheet] = useState<'model' | 'mode' | 'ask' | null>(null)
  const router = useRouter()
  const selection = useRef<{ start: number; end: number } | null>(null)
  const dictation = useDictation({ value, onChangeText, onSend: props.draftOnly ? () => {} : onSend, selection: () => selection.current })
  useEffect(() => { props.onRecording?.(dictation.busy) }, [dictation.busy, props.onRecording])
  const { compact } = props
  const own = props.controls !== undefined || !!compact
  /** Everything on the field's own line: once there are words, they have its whole width. */
  const inline = !!compact && !dictation.busy && !value
  const listening = dictation.phase === 'listening' || dictation.phase === 'starting'
  const input = useRef<TextInputInstance>(null)
  const focusAt = useRef(props.focus)
  useEffect(() => {
    if (props.focus === focusAt.current) return
    focusAt.current = props.focus
    input.current?.focus()
  }, [props.focus])

  // Slash commands: `/` at the start of the draft lists the agent's commands until a space ends the name.
  const query = props.draftOnly || own || disabled || dictation.busy ? null : slashQuery(value)
  const live = useAgentCommands(agent, props.workdir, query !== null)
  const matches = useMemo(() => (query === null ? [] : matchCommands(commandsFor(agent, live), query)), [agent, live, query, tr])
  const pickCommand = (m: CommandMatch) => {
    haptic('select')
    if (m.command.name === 'ask' && props.workdir) { setSheet('ask'); return }
    onChangeText(pickedText(m.command))
    input.current?.focus()
  }
  /** `/ask codex ` goes in front of what is written; a command half typed makes way for it. */
  const ask = (lead: string) => {
    onChangeText(lead + (slashQuery(value) === null ? value.replace(/^\/ask\s+\S*\s*/i, '') : ''))
    setSheet(null)
    input.current?.focus()
  }

  const name = AGENTS[agent].name
  const catalog = useAgentModels(agent, props.workdir, model, sheet === 'model')
  const shownModel = modelName(catalog.label, tr)
  const files = props.attachments ?? []
  const uploading = files.some(f => f.state === 'uploading')
  const canSend = !disabled && !props.blocked && !uploading && (!!value.trim() || (!own || !!compact) && files.some(f => f.state === 'ready'))
  // A command always waits for the turn to end and runs on its own.
  const steer = running && steers && !isCommand(value)
  const placeholder = dictation.busy
    ? tr('m.composer.listening')
    : props.placeholder ?? (running
      ? tr(steer ? 'chat.composer.steerPlaceholder' : 'chat.composer.queuePlaceholder')
      : props.started ? tr('chat.composer.replyPlaceholder') : tr('chat.composer.placeholder', { agent: name }))
  const effortText = effort ? (effort in EFFORT_LABELS ? tr(`chat.effort.levels.${effort}` as Key) : effort) : null
  /** The context window, once it runs short: only then does it take room in the bar. */
  const short = props.context && props.onContext && contextLevel(props.context) !== 'ok' ? props.context : null
  const sendInk = canSend ? t.colors.accentFg : t.colors.fgSubtle

  const send = () => {
    if (!canSend) return
    // Sending mid-dictation sends what is in the draft now and ends the dictation.
    dictation.settle()
    haptic('light')
    onSend(value)
  }

  const micLabel = tr(dictation.phase === 'stopping' ? 'm.composer.finishing' : listening ? 'm.composer.stopDictation' : 'chat.composer.dictate')
  const notice = dictation.notice
  const openFix = () => {
    dictation.clearNotice()
    if (notice?.settings === 'system') void Linking.openSettings().catch(() => {})
    else router.push(settingsHref('voice'))
  }

  const meant = compact?.meant ?? ((press: () => void) => press)
  const attach = !dictation.busy && props.onAttach
    ? <IconButton icon={Paperclip} label={tr('m.composer.attachFiles')} disabled={disabled} onPress={meant(props.onAttach)} />
    : null
  const mic = disabled
    ? null
    : dictation.phase === 'stopping'
      ? <View style={s.target}><Spinner label={micLabel} /></View>
      : (
          <IconButton
            icon={listening ? Square : Mic}
            label={micLabel}
            active={listening}
            edge={props.draftOnly ? 'end' : undefined}
            disabled={dictation.phase === 'starting'}
            onPress={meant(dictation.toggle)}
          />
        )
  const sender = props.draftOnly
    ? null
    : (
        <Pressable
          onPress={meant(send)}
          disabled={!canSend}
          accessibilityRole="button"
          accessibilityLabel={tr(steer ? 'chat.queue.steer' : running ? 'chat.composer.queue' : 'chat.composer.send')}
          accessibilityState={{ disabled: !canSend }}
          style={s.target}
        >
          {({ pressed }) => (
            <View style={[s.send, canSend && s.sendOn, canSend && pressed && s.sendPressed]}>
              <ArrowUp size={icon.size} strokeWidth={icon.stroke} color={sendInk} />
            </View>
          )}
        </Pressable>
      )

  return (
    <>
      {query !== null ? <ChatCommandMenu matches={matches} query={query} agentName={name} onPick={pickCommand} /> : null}
      <ComposerBox focused={focused} style={compact && s.shrink}>
        {props.status}
        {notice
          ? (
              <ComposerNotice
                text={notice.text}
                error={notice.tone === 'error'}
                onDismiss={dictation.clearNotice}
                action={notice.settings
                  ? <Button label={tr(notice.settings === 'system' ? 'm.composer.openSettings' : 'm.composer.voiceSettings')} size="sm" onPress={openFix} />
                  : undefined}
              />
            )
          : null}
        {files.length
          ? (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={s.trayBox} contentContainerStyle={s.tray} keyboardShouldPersistTaps="handled">
                {files.map(f => <FileChip key={f.key} file={f} onRemove={props.onRemoveAttachment} />)}
              </ScrollView>
            )
          : null}
        {compact?.mute ? null : (
          <View style={inline && s.inline}>
            <TextInput
              ref={input}
              value={value}
              onChangeText={onChangeText}
              placeholder={placeholder}
              placeholderTextColor={t.colors.fgSubtle}
              selectionColor={t.colors.accent}
              cursorColor={t.colors.accent}
              keyboardAppearance={t.dark ? 'dark' : 'light'}
              multiline
              editable={!disabled && !dictation.busy}
              autoFocus={autoFocus}
              maxFontSizeMultiplier={1.4}
              accessibilityLabel={placeholder}
              onFocus={() => { setFocused(true); props.onFocused?.(true) }}
              onBlur={() => { setFocused(false); props.onFocused?.(false) }}
              onSelectionChange={(e) => { selection.current = e.nativeEvent.selection }}
              style={[s.input, compact && s.oneLine, inline && s.grow, Platform.OS === 'web' && s.web]}
            />
            {inline ? <View style={s.tools}>{attach}{mic}{compact.answers ? null : sender}</View> : null}
          </View>
        )}
        {inline
          ? compact.answers ? <View style={[s.answers, compact.mute && s.alone]}>{compact.answers}</View> : null
          : (
              <View style={s.bar}>
                {dictation.busy
                  ? (
                      <>
                        <IconButton icon={X} edge="start" label={tr('chat.composer.discard')} onPress={dictation.discard} />
                        <Recording phase={dictation.phase} seconds={dictation.seconds} level={dictation.levels ? dictation.level : null} simulated={dictation.kind === 'simulated'} />
                      </>
                    )
                  : props.draftOnly || compact
                    ? null
                    : own
                      ? <View style={s.words}>{props.controls}</View>
                    : (
                        <View style={s.words}>
                          <TextButton
                            label={shownModel}
                            a11y={`${name}: ${shownModel}${effortText ? `, ${tr('chat.effort.is', { level: effortText })}` : ''}`}
                            onPress={() => setSheet('model')}
                            disabled={!onModelChange && !onEffortChange}
                          />
                          <TextButton
                            label={PERMISSION_MODES[mode].label}
                            a11y={tr('chat.composer.permissions', { mode: PERMISSION_MODES[mode].label })}
                            onPress={() => setSheet('mode')}
                            disabled={!onModeChange}
                          />
                        </View>
                      )}
                <View style={s.tools}>
                  {short && !dictation.busy ? <ContextButton usage={short} agentName={name} onPress={props.onContext!} /> : null}
                  {attach}
                  {mic}
                  {running && onStop ? <Button label={tr('chat.stop')} size="sm" haptic="medium" onPress={onStop} /> : null}
                  {sender}
                </View>
              </View>
            )}
      </ComposerBox>

      {props.draftOnly || own
        ? null
        : (
            <>
              <RunSheet
                visible={sheet === 'model'}
                onClose={() => setSheet(null)}
                agent={agent}
                model={model}
                effort={effort}
                catalog={catalog}
                onModel={onModelChange}
                onEffort={onEffortChange}
                context={props.context}
                contextPending={props.contextPending}
                onContext={props.onContext && (() => { setTimeout(props.onContext!, SHEET_GONE) })}
                onAsk={props.workdir ? () => { setTimeout(() => setSheet('ask'), SHEET_GONE) } : undefined}
              />
              <ModeSheet visible={sheet === 'mode'} onClose={() => setSheet(null)} value={mode} onChange={onModeChange} />
              {sheet === 'ask' && props.workdir ? <AskPicker path={props.workdir} close={() => setSheet(null)} choose={ask} /> : null}
            </>
          )}
    </>
  )
}

/** One attached file over the input: its preview (or a file icon), its name, what went wrong, and a cross. */
function FileChip({ file, onRemove }: { file: ComposerAttachment; onRemove?: (key: string) => void }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const failed = file.state === 'error'
  const why = file.error ?? tr('m.composer.notAttached')
  const said = failed ? `${file.name}, ${why}` : file.state === 'uploading' ? tr('chat.composer.attachingName', { name: file.name }) : file.name
  return (
    <View style={s.file}>
      <View style={s.fileWhat} accessible accessibilityLabel={said}>
        <View style={s.fileThumb}>
          {file.state === 'uploading'
            ? <Spinner size={14} />
            : file.thumb
              ? <Image source={{ uri: file.thumb }} style={s.fileImage} />
              : <FileText size={icon.size} strokeWidth={icon.stroke} color={t.colors.fgSubtle} />}
        </View>
        <View style={s.fileText}>
          <Text variant="caption" numberOfLines={1} maxFontSizeMultiplier={1.3}>{file.name}</Text>
          {failed ? <Text variant="caption" tone="error" numberOfLines={1} maxFontSizeMultiplier={1.3}>{why}</Text> : null}
        </View>
      </View>
      {onRemove ? <IconButton icon={X} size="sm" label={tr('chat.composer.remove', { name: file.name })} onPress={() => onRemove(file.key)} /> : null}
    </View>
  )
}

/** Five bars, each lit once the level passes its step (the desktop's meter). */
const STEPS = [0.08, 0.2, 0.35, 0.55, 0.75]
const DOT = 8

/**
 * The recording state in the bar, where the model was: a red dot pulsing slowly (still under Reduce Motion), the clock,
 * and the input level; "Finishing" while the last words come in.
 */
function Recording({ phase, seconds, level, simulated }: { phase: string; seconds: number; level: number | null; simulated: boolean }) {
  const t = useTheme()
  const tr = useT()
  const s = useStyles()
  const reduced = useReducedMotion()
  const pulse = useRef(new Animated.Value(1)).current
  useEffect(() => {
    if (reduced) return
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(pulse, { toValue: 0.35, duration: 700, easing: easeInOut, useNativeDriver: true }),
      Animated.timing(pulse, { toValue: 1, duration: 700, easing: easeInOut, useNativeDriver: true }),
    ]))
    loop.start()
    return () => loop.stop()
  }, [reduced, pulse])

  if (phase === 'stopping') {
    return (
      <View style={s.rec} accessibilityLiveRegion="polite">
        <Text variant="bodySm" tone="subtle" numberOfLines={1} maxFontSizeMultiplier={1.3}>{tr('m.composer.finishing')}</Text>
      </View>
    )
  }
  return (
    <View style={s.rec} accessible accessibilityLabel={`${tr('chat.composer.recording')}, ${clock(seconds)}`}>
      <Animated.View style={[s.recDot, { opacity: pulse }]} />
      <Text variant="bodySm" tone="muted" tabular maxFontSizeMultiplier={1.3}>{clock(seconds)}</Text>
      {level !== null
        ? (
            <View style={s.meter}>
              {STEPS.map((step, i) => (
                <View key={step} style={[s.level, { height: 4 + i * 2, backgroundColor: level > step ? t.colors.fgMuted : t.colors.lineStrong }]} />
              ))}
            </View>
          )
        : null}
      {simulated ? <Badge label={tr('shell.usage.simulated')} style={s.shrink} /> : null}
    </View>
  )
}

/** The model or the permissions: a word that opens its sheet, always whole. */
export function TextButton({ label, a11y, onPress, disabled }: { label: string; a11y: string; onPress: () => void; disabled?: boolean }) {
  const t = useTheme()
  const s = useStyles()
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={{ top: SLOP, bottom: SLOP }}
      accessibilityRole="button"
      accessibilityLabel={a11y}
      accessibilityState={{ disabled: !!disabled }}
      style={({ pressed }) => [s.word, pressed && s.wordPressed]}
    >
      <Text variant="bodySm" tone="muted" numberOfLines={2} maxFontSizeMultiplier={1.3} style={s.shrink}>{label}</Text>
      {disabled ? null : <View style={s.chevron}><ChevronDown size={icon.small} strokeWidth={icon.stroke} color={t.colors.fgSubtle} /></View>}
    </Pressable>
  )
}

/** Around a word, so its pressed fill has room; the word itself keeps the edge. */
const WORD_PAD = space[1]
/** Above and below a word: its target is 44pt high. */
const SLOP = (height.row - height.small) / 2

const useStyles = makeStyles(t => ({
  input: {
    minHeight: 2 * t.type.chat.lineHeight + space[3],
    maxHeight: 6 * t.type.chat.lineHeight + space[3],
    paddingHorizontal: COMPOSER_PAD,
    paddingTop: space[2],
    paddingBottom: space[1],
    ...t.type.chat,
    color: t.colors.fg,
    textAlignVertical: 'top',
  },
  oneLine: { minHeight: height.row, paddingTop: (height.row - t.type.chat.lineHeight) / 2, paddingBottom: (height.row - t.type.chat.lineHeight) / 2 },
  grow: { flex: 1, minWidth: 0 },
  inline: { flexDirection: 'row', alignItems: 'flex-start', paddingRight: COMPOSER_PAD },
  answers: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space[2], paddingHorizontal: COMPOSER_PAD, paddingBottom: COMPOSER_PAD },
  alone: { paddingTop: COMPOSER_PAD },
  /** The browser's own focus outline: the box's line already shows focus. There the field has to be told to grow with its text. */
  web: { outlineStyle: 'solid', outlineWidth: 0, ...({ fieldSizing: 'content' } as object) },
  // The words lead and stay whole. Where they and the buttons do not fit on one line, the buttons go under them.
  bar: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', minHeight: height.row, paddingHorizontal: COMPOSER_PAD },
  words: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space[2], rowGap: SLOP * 2, paddingVertical: SLOP, maxWidth: '100%', marginHorizontal: -WORD_PAD },
  tools: { flexDirection: 'row', alignItems: 'center', marginLeft: 'auto' },
  shrink: { flexShrink: 1 },
  chevron: { flexShrink: 0 },
  word: {
    flexShrink: 1,
    minWidth: height.row,
    minHeight: height.small,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    paddingHorizontal: WORD_PAD,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  wordPressed: { backgroundColor: t.colors.bgHover },
  target: { width: height.row, height: height.row, alignItems: 'center', justifyContent: 'center', marginRight: -(height.row - height.small) / 2 },
  send: {
    width: height.small,
    height: height.small,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
    backgroundColor: t.colors.bgActive,
  },
  sendOn: { backgroundColor: t.colors.accent, backgroundImage: t.paint.accent },
  sendPressed: { backgroundColor: t.colors.accentStrong, backgroundImage: t.paint.accentHover },
  rec: { flexDirection: 'row', alignItems: 'center', gap: space[2], flexShrink: 1, minWidth: 0 },
  recDot: { width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: t.colors.ripeError },
  meter: { flexDirection: 'row', alignItems: 'center', gap: 2, height: 12 },
  level: { width: 2, borderRadius: 1 },
  trayBox: { flexGrow: 0 },
  tray: { gap: space[2], paddingTop: COMPOSER_PAD, paddingHorizontal: COMPOSER_PAD },
  file: {
    flexDirection: 'row',
    alignItems: 'center',
    maxWidth: 240,
    minHeight: height.row,
    paddingLeft: space[1],
    paddingRight: space[1],
    backgroundColor: t.colors.bgRaised,
    borderWidth: line.box,
    borderColor: t.colors.line,
    borderRadius: t.radius.sm,
    borderCurve: 'continuous',
  },
  fileWhat: { flexShrink: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: space[2] },
  fileThumb: { width: 34, height: 34, alignItems: 'center', justifyContent: 'center', overflow: 'hidden', borderRadius: t.radius.xs },
  fileImage: { width: 34, height: 34 },
  fileText: { flexShrink: 1, minWidth: 0 },
}))

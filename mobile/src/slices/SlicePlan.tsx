import { View } from 'react-native'
import type { Slice } from '~/types/slices'
import { checkTrouble, isReworking, projectTroubles } from '~/slices/view'
import { Button, edge, ListRow, ListSection, Text } from '@/ui'
import { space } from '@/theme'
import { Folded, Inset } from './parts'
import { setSlicePage } from './page'
import type { SliceView } from './useSliceView'

/**
 * The plan before anything is built: what it assumes, what must be true and what proves it, and the slices that get there.
 * On the phone it is changed in words; a line can be taken out from its sheet. What is new since the person last had it
 * changed is marked.
 */
export function SlicePlan({ v }: { v: SliceView }) {
  const { run, words, page } = v
  const { t, trouble } = words
  const plan = run.plan!
  /** The planner is at it again, or this is an earlier run: it is read, not changed. */
  const old = !!run.archived || isReworking(run)
  const troubles = projectTroubles(run)
  const isNew = (what: 'checks' | 'slices', id: string) => (plan.changed?.[what].includes(id) ? t('slices.isNew') : undefined)
  /** Nothing that must be true needs it, and no other slice waits for it. */
  const idle = (s: Slice) => !s.checks.length && !run.slices.some(x => x.after.includes(s.id))
  const titles = (ids: readonly string[]) => ids.flatMap(id => run.slices.find(s => s.id === id)?.title ?? []).join(', ')
  const pick = (id: string, answer: string) => { if (!old) setSlicePage(run.id, { picked: { ...page.picked, [id]: answer } }) }
  return (
    <View style={{ gap: space[4], opacity: old && !run.archived ? 0.6 : 1 }}>
      {plan.said ? <Folded path={v.path} text={plan.said} /> : null}

      {plan.questions.length
        ? (
            <ListSection title={t('slices.assumed')}>
              {plan.questions.map((q, i) => (
                <View key={q.id} style={i ? { paddingTop: space[4] } : undefined} accessibilityRole="radiogroup" accessibilityLabel={q.text}>
                  <Inset><Text variant="label">{q.text}</Text></Inset>
                  {[...new Set([q.assumed, ...q.options])].map((o) => {
                    const on = o === (page.picked[q.id] ?? q.answer ?? q.assumed)
                    return <ListRow key={o} title={o} titleLines={0} titleTone={on ? 'fg' : 'muted'} role="radio" checked={on} disabled={old} accessory={on ? 'check' : 'none'} onPress={() => pick(q.id, o)} />
                  })}
                </View>
              ))}
            </ListSection>
          )
        : null}

      <ListSection title={t('slices.mustBeTrue')}>
        {run.checks.map((c) => {
          const trying = checkTrouble(c)
          const wrong = c.state === 'left-out' ? t('slices.edit.noSlice') : trying && trouble(trying)
          return (
            <View key={c.id}>
              <ListRow
                title={c.text}
                titleLines={0}
                titleMark={isNew('checks', c.id)}
                subtitle={c.command ?? t('slices.proof.look')}
                subtitleMono={!!c.command}
                accessory="none"
                accessibilityHint={t('m.slices.opens')}
                onPress={() => v.setSheet({ kind: 'line', of: 'check', id: c.id })}
              />
              {wrong ? <Inset><Text variant="caption" tone="waiting">{wrong}</Text></Inset> : null}
            </View>
          )
        })}
      </ListSection>

      {run.project.length
        ? (
            <ListSection title={t('slices.everySlice')}>
              <Inset>
                {run.project.map(p => <Text key={p.command} variant="code" tone="muted" selectable>{p.command}</Text>)}
                {troubles.map(x => <Text key={x.command} variant="caption" tone="waiting"><Text variant="mono" tone="waiting">{x.command}</Text>{`: ${trouble(x.trouble)}`}</Text>)}
              </Inset>
            </ListSection>
          )
        : null}

      <ListSection title={t('slices.slices')}>
        {run.slices.map(s => (
          <ListRow
            key={s.id}
            title={s.title}
            titleLines={0}
            titleMark={isNew('slices', s.id)}
            subtitle={[titles(s.after) && t('slices.doing.after', { titles: titles(s.after) }), idle(s) && t('slices.edit.noCheck')].filter(Boolean).join('\n') || undefined}
            subtitleLines={4}
            accessory="none"
            accessibilityHint={t('m.slices.opens')}
            onPress={() => v.setSheet({ kind: 'line', of: 'slice', id: s.id })}
          />
        ))}
      </ListSection>

      {plan.settled?.length
        ? (
            <ListSection title={t('slices.decided')}>
              {plan.settled.map(q => <ListRow key={q.text} title={q.text} titleLines={0} subtitle={q.answer} subtitleLines={0} />)}
            </ListSection>
          )
        : null}
    </View>
  )
}

/** What a line of the plan says in full, and taking it out, which is asked first. */
export function PlanLine({ v, of, id }: { v: SliceView; of: 'check' | 'slice'; id: string }) {
  const { run } = v
  const { t } = v.words
  const check = of === 'check' ? run.checks.find(c => c.id === id) : undefined
  const slice = of === 'slice' ? run.slices.find(s => s.id === id) : undefined
  const makes = slice ? run.checks.filter(c => slice.checks.includes(c.id)) : []
  if (!check && !slice) return <Text variant="bodySm" tone="muted">{t('m.slices.unknownPart')}</Text>
  return (
    <View style={{ gap: space[3], paddingBottom: space[2] }}>
      {check ? <Text variant="label" selectable>{check.text}</Text> : null}
      {check?.command ? <Text variant="code" tone="muted" selectable>{check.command}</Text> : null}
      {check && !check.command ? <Text variant="bodySm" tone="muted">{t('slices.proof.look')}</Text> : null}
      {slice ? <Folded path={v.path} text={slice.brief} markdown /> : null}
      {makes.length
        ? (
            <View style={{ gap: space[1] }}>
              <Text variant="captionStrong" tone="muted">{t('slices.edit.makes')}</Text>
              {makes.map(c => <Text key={c.id} variant="bodySm">{c.text}</Text>)}
            </View>
          )
        : null}
      {run.archived || isReworking(run) || run.plan?.approvedAt !== undefined
        ? null
        : (
            <Button
              variant="danger"
              label={t('slices.edit.remove')}
              accessibilityHint={t('m.slices.leaveOutHint')}
              disabled={v.sending}
              onPress={() => v.setSheet({ kind: 'remove', of, id, text: (check?.text ?? slice?.title)! })}
              style={{ alignSelf: 'flex-end', marginRight: edge.start - space[4] }}
            />
          )}
    </View>
  )
}

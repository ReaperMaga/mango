import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { View, type LayoutChangeEvent, type ScrollViewInstance, type ViewInstance } from 'react-native'
import type { RunSteps } from '~/utils/runSteps'
import { phaseOpen } from '~/utils/runNotes'
import { useReducedMotion } from '@/theme'
import { setRunView, useRunView } from '../view'

/** An opened phase has its rows laid out by then. */
const LAID_OUT = 120

/**
 * Brings the step asked for (`revealStep`) into view, its phase opened for it, and marks it. Rows are measured when one is
 * asked for, since phases above it fold and unfold.
 */
export function useReveal(run: string, steps: RunSteps, planning: boolean) {
  const { reveal: { id: wanted, n }, folds } = useRunView(run)
  const reduced = useReducedMotion()
  const [marked, setMarked] = useState('')
  const scroller = useRef<ScrollViewInstance>(null)
  const list = useRef<ViewInstance>(null)
  const top = useRef(0)
  const tall = useRef(0)
  const rows = useRef(new Map<string, ViewInstance>())
  const spot = useCallback((id: string, row: ReactNode) => (
    <View key={id} ref={(view) => { if (view) rows.current.set(id, view); else rows.current.delete(id) }}>{row}</View>
  ), [])

  useEffect(() => {
    if (!wanted) return
    const phase = steps.phases.find(p => p.layers.some(l => l.some(s => s.id === wanted)))
    if (phase && !phaseOpen(phase, folds, planning)) setRunView(run, { folds: { ...folds, [phase.id]: true } })
    setMarked(wanted)
    const timer = setTimeout(() => {
      if (list.current) {
        rows.current.get(wanted)?.measureLayout(list.current, (_, y) => {
          scroller.current?.scrollTo({ y: Math.max(0, top.current + y - tall.current / 3), animated: !reduced })
        })
      }
      setRunView(run, { reveal: { id: '', n } })
    }, LAID_OUT)
    return () => clearTimeout(timer)
  }, [wanted, n]) // eslint-disable-line react-hooks/exhaustive-deps

  return {
    marked, spot, scroller, list,
    onBodyLayout: (e: LayoutChangeEvent) => { tall.current = e.nativeEvent.layout.height },
    onListLayout: (e: LayoutChangeEvent) => { top.current = e.nativeEvent.layout.y },
  }
}

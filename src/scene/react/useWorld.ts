import { useEffect, useMemo, useRef, useState } from 'react'
import type { LocalTime } from '../../domain/types'
import { makeWorldBuilder } from '../../world/world'
import type { WorldInput, WorldState } from '../../world/types'
import { scrubNeighbours, WorldPrefetch } from './worldPrefetch'

/** The scrub's bounds and the clock's minute, for the positions expected next (`scrubNeighbours`). */
export interface ScrubSpan { now: LocalTime; first: LocalTime; last: LocalTime }

/**
 * The world state for the canvas scene (docs/design/CANVAS-SCENE-PLAN.md §1e), built once per change of its inputs and
 * shared by the sky and the land. Each part is kept while its own inputs stay the same object (`makeWorldBuilder`).
 * Null when the input is (the flag is off, or the forecast is not there yet): nothing is built.
 *
 * While time is moved, the worlds of the next scrub positions are built while the page is idle (`WorldPrefetch`), and the
 * scene runs their clouds there too (`prefetch.warm`, set by `SceneCanvas`): a frame that lands on one takes it whole.
 */
export function useWorld(input: WorldInput | null, span: ScrubSpan): { world: WorldState | null; prefetch: WorldPrefetch } {
  const [prefetch] = useState(() => new WorldPrefetch(makeWorldBuilder()))
  // The first world is built in a task of its own (the prefetch keeps it), and drawn in the next: with its model in one
  // task they held the page for over a second on a slow phone (CPU ×4).
  const [begun, setBegun] = useState(false)
  useEffect(() => {
    if (begun || !input) return
    const timer = setTimeout(() => { prefetch.world(input); setBegun(true) })
    return () => clearTimeout(timer)
  }, [prefetch, input, begun])
  const world = useMemo(() => (input && begun ? prefetch.world(input) : null), [prefetch, input, begun])
  // The position shown and the one before it (a step is between two different positions).
  const shown = useRef<{ at: LocalTime | null; from: LocalTime | null }>({ at: null, from: null })
  const { now, first, last } = span
  useEffect(() => {
    if (!input) return
    if (input.selected !== shown.current.at) shown.current = { at: input.selected, from: shown.current.at }
    const times = scrubNeighbours(shown.current.from, input.selected, now, first, last)
    // As the scrub will ask for them: a new position is a new life-clock anchor (`useLifeClock`), at 0 minutes.
    prefetch.predict(times.map((selected) => ({ ...input, selected, lifeOffsetMinutes: 0 })))
  }, [prefetch, input, now, first, last])
  useEffect(() => () => prefetch.dispose(), [prefetch])
  return { world, prefetch }
}

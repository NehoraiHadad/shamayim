import { useEffect, useRef, useState } from 'react'

/** Data that arrives this close together is drawn once (ms), but the first of it waits no longer than `LONGEST_MS`. */
const QUIET_MS = 250
const LONGEST_MS = 1000

/**
 * `value`, taken at once whenever `moment` changes (the place, the hour shown, the clock), and otherwise once no newer one
 * has come for a moment: a place's data arrives in pieces, and a world and its model were built anew for each.
 */
export function useSettled<T>(value: T, moment: string | null): T {
  const [held, setHeld] = useState({ value, moment })
  const since = useRef<number | null>(null)
  useEffect(() => {
    if (held.value === value && held.moment === moment) { since.current = null; return }
    const now = performance.now()
    since.current ??= now
    const wait = held.moment === moment ? Math.max(0, Math.min(QUIET_MS, since.current + LONGEST_MS - now)) : 0
    const timer = setTimeout(() => setHeld({ value, moment }), wait)
    return () => clearTimeout(timer)
  }, [held, value, moment])
  return held.moment === moment ? held.value : value
}

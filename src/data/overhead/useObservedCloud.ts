import { useEffect, useState } from 'react'
import { arrivalWeight } from '../../domain/forecastRefresh'
import { nowIn } from '../../domain/now'
import type { CloudObservation } from '../../domain/observedCloud'
import type { MaskReading } from './cloudMask'
import { fetchMask } from './fetchMask'
import { candidateSlots } from './maskSlots'
import { observeCloud, type ReadSlot } from './observeCloud'
import { fetchSkyNow, readingsOf, skyMapOf } from './skyNow'

interface Site { lat: number; lon: number; timezone: string }

/** Polls are cheap: a request goes out only when a newer slot may be out. */
const POLL_MS = 5 * 60_000
/** Readings kept for the slots still to come: the longest look back. */
const KEPT_MS = 6 * 3_600_000

/**
 * What Meteosat's cloud mask saw around the place in the newest published slot, with the single clouds in it. Checked every
 * 5 minutes and whenever the app comes back to the screen, but a request goes out only for a slot not held yet.
 *
 * With a Worker, one request to `/v1/sky-now` brings the 160 km map of the newest slot and the two before it; the
 * observation (the middle 30 km cover, the slots before, the single clouds) is read from it, and the map rides along
 * (`CloudObservation.map`). Without a Worker, or when it fails, the app reads the masks itself as before: three small
 * images at first (the newest and the two before it; a request more when the newest is not out yet), one more while the
 * sun is low and there are clouds in it, then one every 15 min. A new image is picked up within ~5 min of being published
 * (~15 min late). Null while unknown or when the service fails; the model then stands alone.
 */
export function useObservedCloud(site: Site, receiptTime: () => number): CloudObservation | null {
  const { lat, lon, timezone } = site
  const key = `${lat},${lon}`
  // Keyed by place, so switching places never shows the last place's sky.
  const [seen, setSeen] = useState<{ key: string; slot: number; obs: CloudObservation } | null>(null)
  useEffect(() => {
    const canvas = typeof OffscreenCanvas !== 'undefined' && typeof createImageBitmap !== 'undefined'
    const ctrl = new AbortController()
    let held = -Infinity
    let busy = false
    const readings = new Map<number, MaskReading>()
    const direct: ReadSlot = async (slot) => {
      const known = readings.get(slot)
      if (known) return known
      if (!canvas) return null
      const got = await fetchMask(lat, lon, slot, ctrl.signal).catch(() => null)
      if (got) readings.set(slot, got)
      return got
    }
    const run = async () => {
      if (busy || document.hidden) return
      const slots = candidateSlots(Date.now()).filter((s) => s > held)
      if (!slots.length) return
      busy = true
      try {
        const answer = await fetchSkyNow(lat, lon, ctrl.signal)
        if (ctrl.signal.aborted) return
        const map = answer && skyMapOf(answer, lat, lon)
        let observed: Awaited<ReturnType<typeof observeCloud>>
        if (answer && map && map.slot > held) {
          for (const [time, reading] of readingsOf(answer)) readings.set(time, reading)
          // The answer's slots, and a mask the app reads itself only for a low sun's older anchor.
          observed = await observeCloud(direct, [map.slot], lat, lon)
          if (observed) observed = { ...observed, seen: { ...observed.seen, map } }
        } else if (answer && map) {
          return
        } else {
          if (!canvas) return
          observed = await observeCloud(direct, slots, lat, lon)
        }
        if (!observed || ctrl.signal.aborted) return
        const { slot, seen: got } = observed
        held = slot
        for (const known of readings.keys()) if (known < slot - KEPT_MS) readings.delete(known)
        const receivedAt = receiptTime()
        setSeen((last) => {
          const outgoing = last?.key === key ? last.obs : undefined
          const previous = outgoing?.receivedAt !== undefined && arrivalWeight(outgoing.receivedAt, receivedAt) === 1
            ? { ...outgoing, previous: undefined } : outgoing
          return { key, slot, obs: { ...got, at: nowIn(timezone, new Date(slot)), receivedAt, previous } }
        })
      } finally { busy = false }
    }
    void run()
    const id = setInterval(run, POLL_MS)
    const onVisible = () => { if (!document.hidden) void run() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', onVisible)
    return () => {
      ctrl.abort()
      clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('online', onVisible)
    }
  }, [key, lat, lon, timezone, receiptTime])
  return seen?.key === key ? seen.obs : null
}

import { describe, expect, it } from 'vitest'
import { zoneOffsets } from '../time'
import type { DayPoint, HourPoint } from '../types'
import { applyLive, liveDecay } from './live'

const hour = (time: string, temperature: number) => ({ time, temperature }) as HourPoint
const day = (date: string, tempMax: number, tempMin: number) => ({ date, tempMax, tempMin }) as DayPoint
// 05:10 UTC = 07:10 Israel winter time.
const observedAt = Date.UTC(2026, 10, 23, 5, 10)

describe('live correction', () => {
  it('fades from the measured slope to nothing after 18 hours', () => {
    expect(liveDecay(0)).toBeCloseTo(0.87)
    expect(liveDecay(1)).toBeCloseTo(0.782)
    expect(liveDecay(18)).toBe(0)
    expect(liveDecay(40)).toBe(0)
    expect(liveDecay(-3)).toBe(0)
  })

  it('removes the anomaly from the coming hours, less as they get further', () => {
    const hours = [hour('2026-11-23T00:00', 10), hour('2026-11-23T08:00', 16), hour('2026-11-23T12:00', 20), hour('2026-11-24T12:00', 20)]
    const out = applyLive(hours, [], { anomaly: 1, observedAt }, 7200)
    expect(out.hours[0].temperature).toBe(10) // long before the reading
    expect(out.hours[1].temperature).toBeCloseTo(15.2, 1)
    expect(out.hours[2].temperature).toBeGreaterThan(19.3)
    expect(out.hours[3].temperature).toBe(20) // a day later: nothing left
    expect(hours[1].temperature).toBe(16) // input unchanged
  })

  it('moves today\'s high with the hourly high (audit bug 2: "now" 33 under "עד 30°")', () => {
    // Summer, read at 13:00 IDT; the stations say the models run 4 °C cold.
    const hours = Array.from({ length: 24 }, (_, h) =>
      hour(`2026-07-15T${String(h).padStart(2, '0')}:00`, 18 + 12 * Math.max(0, Math.sin(((h - 5) / 18) * Math.PI))))
    const days = [day('2026-07-15', 30, 18), day('2026-07-16', 30, 18)]
    const out = applyLive(hours, days, { anomaly: -4, observedAt: Date.UTC(2026, 6, 15, 10, 0) }, 10800)
    const maxHour = Math.max(...out.hours.map((h) => h.temperature))
    expect(maxHour).toBeGreaterThan(33)
    expect(out.days[0].tempMax).toBeCloseTo(30 + maxHour - 30, 1)
    expect(out.days[0].tempMin).toBe(18) // the morning low is long past the reading: untouched
    expect(out.days[1]).toBe(days[1])
  })

  it('places each hour at its own offset across the autumn change', () => {
    // Read Saturday 24 Oct 2026 at 12:00 IDT (09:00Z); 25 Oct 05:00 is IST (03:00Z, 18 h later: nothing left).
    const live = { anomaly: 2, observedAt: Date.UTC(2026, 9, 24, 9, 0) }
    const hours = [hour('2026-10-25T05:00', 10)]
    const fixed = applyLive(hours, [], live, 10800).hours[0].temperature
    const own = applyLive(hours, [], live, zoneOffsets('Asia/Jerusalem', 10800)).hours[0].temperature
    expect(fixed).toBeLessThan(10) // one offset: 17 h after, a share left
    expect(own).toBe(10)
  })

  it('changes nothing without an anomaly', () => {
    const hours = [hour('2026-11-23T08:00', 16)]
    const days = [day('2026-11-23', 20, 10)]
    expect(applyLive(hours, days, null, 7200)).toEqual({ hours, days })
  })
})

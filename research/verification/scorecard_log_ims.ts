// Used by scorecard_log.py: the app's numbers with the IMS blend (src/domain/correction/imsBlend.ts) as shipped.
// Run from the repository root: npx tsx research/verification/scorecard_log_ims.ts groups.json
// Group: one issue at one logged point: { now, off, elevation, points: ImsPoint[], hours: [row, time, t, rh, ws, gust][] }.
// Out: [row, temperature, humidity, wind, gust][] for every hour, blended or not.
import { readFileSync } from 'node:fs'
import { applyImsBlend, type ImsPoint } from '../../src/domain/correction/imsBlend'
import type { HourPoint } from '../../src/domain/types'

interface Group { now: string; off: number; elevation: number | null; points: ImsPoint[]; hours: [number, string, number | null, number | null, number | null, number | null][] }

const groups: Group[] = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const out: (number | null)[][] = []
for (const g of groups) {
  const hours: HourPoint[] = g.hours.map(([, time, t, rh, ws, gust]) => ({
    time, temperature: t ?? NaN, humidity: rh, windSpeed: ws ?? NaN, windGusts: gust ?? NaN, precipProb: null, precipitation: 0,
    weatherCode: 0, cloudCover: 0, snowDepth: 0,
  }))
  const { hours: blended } = applyImsBlend(hours, [], g.points, { now: g.now, utcOffsetSeconds: g.off, elevation: g.elevation })
  blended.forEach((h, i) => {
    const num = (v: number | null) => (v === null || !Number.isFinite(v) ? null : v)
    out.push([g.hours[i][0], num(h.temperature), num(h.humidity), num(h.windSpeed), num(h.windGusts)])
  })
}
console.log(JSON.stringify(out))

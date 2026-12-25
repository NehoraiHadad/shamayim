// Used by scorecard_log.py: what the app shows for each logged hour, computed by the app's own code (mapHours' steps).
// Run from the repository root: npx tsx research/verification/scorecard_log_app.ts rows.json
// Row: local civil time and issue time ("YYYY-MM-DDTHH:MM"), the UTC offset, the day offset (0 = today) and each
// variable's [icon, ecmwf] pair (null where a model has none), and whether the station is in a mountain town. Out: [temperature, humidity, wind, gust, chance, raw chance, rain].
import { readFileSync } from 'node:fs'
import { blendNumber, iconWeight } from '../../src/domain/blend'
import { hourlyRainChance } from '../../src/domain/correction/rain'
import { regionTemperatureAdd, type RegionContext } from '../../src/domain/correction/region'
import { hourlyTemperatureAdd, temperatureIconWeight } from '../../src/domain/correction/temperature'
import { correctGust, correctHumidity, humidityIconWeight } from '../../src/domain/correction/windHumidity'

type Pair = [number | null, number | null]
interface Row { time: string; now: string; off: number; day: number; t: Pair; rh: Pair; ws: Pair; gust: Pair; pop: Pair; rain: Pair; mountainTown: boolean }

const MOUNTAIN_TOWN: RegionContext = { region: 'Mountains (Jerusalem, Samaria, Galilee)', elevation: 700, rural: false }
const pair = ([icon, ecmwf]: Pair) => ({ icon, ecmwf })
const rows: Row[] = JSON.parse(readFileSync(process.argv[2], 'utf8'))
console.log(JSON.stringify(rows.map((r) => {
  const w = iconWeight(r.day)
  const t = blendNumber(pair(r.t), temperatureIconWeight(r.day))
  const rh = blendNumber(pair(r.rh), humidityIconWeight(r.day))
  const ws = blendNumber(pair(r.ws), w)
  const gust = blendNumber(pair(r.gust), w)
  const pop = blendNumber(pair(r.pop), w)
  return [
    t === null ? null : t + hourlyTemperatureAdd(r.time, r.now, r.off)
      + regionTemperatureAdd(r.time, r.off, r.mountainTown ? MOUNTAIN_TOWN : null),
    rh === null ? null : correctHumidity(rh, r.time, r.now, r.off),
    ws,
    gust === null ? null : correctGust(gust, ws ?? 0, r.time, r.now, r.off),
    pop === null ? null : hourlyRainChance(pop, r.time),
    pop,
    blendNumber(pair(r.rain), w),
  ]
})))

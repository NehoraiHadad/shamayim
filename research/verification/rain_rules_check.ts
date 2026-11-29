// Used by `rain_rules_score.py --check`: the app's own code on the rows it is given, so the Python replay of the rain
// rules can be compared with what the app computes. Run from the repository root:
//   npx tsx research/verification/rain_rules_check.ts rows.json
// Row: each model's [icon, ecmwf] code, chance (%), cover (%) and rate (mm/h), the blended rate and the deck (%).
// Out per row: [code before, code after, drawn rate, drawn rate through the hour's weather effects]. "Before" is the
// code before the rules (no code support), which blendWeatherCode gives when that input is left out. The drawn rate is
// the app's now (rainRate on the code after, with the deck), and the same through `weatherEffects`, the path an hour
// of the scene takes (atmo/weatherAt.ts); the replay checks both whether it draws and at what rate.
import { readFileSync } from 'node:fs'
import { weatherEffects } from '../../src/atmo/weatherEffects'
import { blendWeatherCode, iconWeight } from '../../src/domain/blend'
import { rainRate } from '../../src/world/airParts'

type Pair = [number | null, number | null]
interface Row { code: Pair; pop: Pair; cover: Pair; rate: Pair; precipitation: number; thick: number | null }

const pair = ([icon, ecmwf]: Pair) => ({ icon, ecmwf })
const rows: Row[] = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const base = { snowfall: 0, temperature: 15 }
console.log(JSON.stringify(rows.map((r) => {
  const w = iconWeight(0)
  const before = blendWeatherCode(pair(r.code), pair(r.pop), w) ?? 0
  const after = blendWeatherCode(pair(r.code), pair(r.pop), w, { cover: pair(r.cover), rate: pair(r.rate) }) ?? 0
  const hour = { ...base, weatherCode: after, precipitation: r.precipitation, thickCloud: r.thick }
  return [before, after, rainRate(hour), weatherEffects({ ...hour, humidity: 70 }, null).rainMmH]
})))

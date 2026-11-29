// Writes one forecast-log entry the way the Worker does (worker/src/forecastLog.ts), into a local file instead of
// Workers KV: for testing scorecard_log.py, or for keeping a log from a machine when the Worker's is out of reach.
// Run from the repository root: npx tsx research/verification/forecast_log_local.ts [out dir]
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { writeForecastLog } from '../../worker/src/forecastLog'

const dir = process.argv[2] ?? 'research/verification/data/forecast_log'
mkdirSync(dir, { recursive: true })
const kv = {
  async put(key: string, value: ArrayBuffer) {
    writeFileSync(join(dir, `${key.replace(':', '_')}.json.gz`), Buffer.from(value))
  },
  async get() { return null },
}
const key = await writeForecastLog({ kv: kv as never, fetch, now: () => Date.now() })
console.log(key)

import { describe, expect, it } from 'vitest'
import config from '../wrangler.toml?raw'
import { COMETS_HOUR_UTC, COMETS_PATH, isCometRun } from '../src/comets'
import { FORECAST_LOG_CRON } from '../src/forecastLog'
import { ROUTES } from '../src/routes'
import { TOTALS_PATH, VOTE_PATH } from '../src/styleVote'

/** The value of `key = …` in wrangler.toml (one line), as written. */
const valueOf = (key: string) => config.match(new RegExp(`^${key} = (.+)$`, 'm'))?.[1]

describe('wrangler.toml', () => {
  it('runs the Worker first only on /v1/*, and every path the Worker serves is under it', () => {
    expect(valueOf('run_worker_first')).toBe('["/v1/*"]')
    for (const path of [...Object.keys(ROUTES), '/v1/live', '/v1/ims', COMETS_PATH, VOTE_PATH, TOTALS_PATH]) {
      expect(path.startsWith('/v1/')).toBe(true)
    }
  })

  it('keeps the custom domains top-level, above the first table (TOML would file them under it)', () => {
    const routes = config.search(/^routes = /m)
    expect(routes).toBeGreaterThan(0)
    expect(routes).toBeLessThan(config.search(/^\[/m))
    expect(valueOf('routes')).toContain('"shamayim-api.nehoraihadad.com"')
  })

  it('serves the Vite build as a single-page app', () => {
    expect(valueOf('directory')).toBe('"../dist"')
    expect(valueOf('not_found_handling')).toBe('"single-page-application"')
  })

  it('keeps to two cron triggers, the second being the forecast log', () => {
    expect(valueOf('crons')).toBe(`["25 * * * *", "${FORECAST_LOG_CRON}"]`)
  })
})

describe('the daily comet refresh', () => {
  it('rides on the one 6-hourly run of the day at its UTC hour', () => {
    const day = Date.UTC(2026, 10, 29)
    const runs = [0, 6, 12, 18].map((h) => day + h * 3_600_000 + 40 * 60_000)
    expect(runs.filter(isCometRun)).toEqual([day + COMETS_HOUR_UTC * 3_600_000 + 40 * 60_000])
  })
})

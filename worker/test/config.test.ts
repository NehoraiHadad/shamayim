import { describe, expect, it } from 'vitest'
import config from '../wrangler.toml?raw'
import { COMETS_HOUR_UTC, COMETS_PATH, isCometRun } from '../src/comets'
import { FEEDBACK_PATH } from '../src/feedback'
import { FORECAST_LOG_CRON } from '../src/forecastLog'
import { ROUTES } from '../src/routes'
import { SKY_AHEAD_PATH } from '../src/skyAhead'
import { TOTALS_PATH, VOTE_PATH } from '../src/styleVote'

/** The value of `key = …` in wrangler.toml (one line), as written. */
const valueOf = (key: string) => config.match(new RegExp(`^${key} = (.+)$`, 'm'))?.[1]

describe('wrangler.toml', () => {
  it('runs the Worker first only on /v1/*, and every path the Worker serves is under it', () => {
    expect(valueOf('run_worker_first')).toBe('["/v1/*"]')
    for (const path of [...Object.keys(ROUTES), '/v1/live', '/v1/ims', SKY_AHEAD_PATH, COMETS_PATH, VOTE_PATH, TOTALS_PATH, FEEDBACK_PATH]) {
      expect(path.startsWith('/v1/')).toBe(true)
    }
  })

  it('keeps the custom domains of the app and the API top-level, above the first table (TOML would file them under it)', () => {
    const routes = config.search(/^routes = /m)
    expect(routes).toBeGreaterThan(0)
    expect(routes).toBeLessThan(config.search(/^\[/m))
    const block = config.slice(routes, config.indexOf('\n]', routes))
    for (const host of ['shamayim.nehoraihadad.com', 'sky.nehoraihadad.com', 'shamayim-api.nehoraihadad.com']) {
      expect(block).toContain(`{ pattern = "${host}", custom_domain = true }`)
    }
  })

  it('never sets FORCE_FALLBACK (local development only, worker/.dev.vars)', () => {
    expect(config).not.toMatch(/^\s*FORCE_FALLBACK\s*=/m)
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

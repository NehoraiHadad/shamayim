import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHADMOT_MEHOLA } from '../../config/place'
import { shownConfidence } from '../../domain/confidence'
import metno from '../../test/fixtures/forecast-metno-shape-shadmot-mehola-2026-11-29.json'
import normal from '../../test/fixtures/forecast-shadmot-mehola-2026-11-29.json'
import { mapFallback } from './mapFallback'
import { mapForecast } from './mapForecast'
import { openMeteoIcon } from './provider'

/**
 * The Worker's backup answer (docs/plans/forecast-fallback.md): Open-Meteo's shape with only the `_ecmwf_ifs025` columns,
 * no `minutely_15`, top-level `source`/`sourceIms`. The fixture is the 29 Nov recorded answer cut to that shape, and
 * without visibility, winds aloft, CAPE and the freezing level (MET Norway has none of them outside the Nordics).
 */
type Body = Record<string, unknown> & { hourly: Record<string, unknown>; daily: Record<string, unknown>; current: Record<string, unknown> }

/** The answer when no IMS city is near: no rain chance and no gusts anywhere. */
function withoutIms(): Body {
  const body = structuredClone(metno) as unknown as Body
  delete body.sourceIms
  for (const block of [body.hourly, body.daily]) {
    for (const key of Object.keys(block)) if (/^(precipitation_probability|wind_gusts)/.test(key)) delete block[key]
  }
  delete body.current.wind_gusts_10m
  return body
}

function stubFetch(body: unknown) {
  vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/forecast?')
    ? new Response(JSON.stringify(body), { headers: { 'X-Source': 'met-norway', 'X-Cache': 'FALLBACK' } })
    : new Response('{}', { status: 503 })))
}

afterEach(() => vi.unstubAllGlobals())

describe('mapFallback', () => {
  it('is null for an ordinary Open-Meteo answer and for anything unrecognised', () => {
    expect(mapFallback(normal)).toBeNull()
    expect(mapFallback({ ...normal, source: 'somewhere' })).toBeNull()
    expect(mapFallback(null)).toBeNull()
    expect(mapFallback([])).toBeNull()
  })

  it('reads the IMS city that gave the rain chance and gusts', () => {
    expect(mapFallback(metno)).toEqual({ kind: 'met-norway', ims: { name: 'בית שאן', km: 17.2 } })
  })

  it('drops a malformed IMS city and marks a missing rain chance and gusts as unknown', () => {
    expect(mapFallback({ ...metno, sourceIms: { name: 3, km: 'far' } })).toEqual({ kind: 'met-norway' })
    expect(mapFallback(withoutIms())).toEqual({ kind: 'met-norway', noRainChance: true, noGusts: true })
  })
})

describe('the backup answer through mapForecast', () => {
  it('maps without a data error: hours, days, sunrise and sunset from ECMWF alone', () => {
    const f = mapForecast(metno)
    expect(f.hours.length).toBeGreaterThan(100)
    expect(f.days.length).toBe(normal.daily.time.length)
    expect(f.days.every((d) => /T\d{2}:\d{2}$/.test(d.sunrise) && d.sunset > d.sunrise)).toBe(true)
    expect(f.nowcast).toBeNull()
    // One model: its own values, no blend.
    const i = metno.hourly.time.indexOf('2026-11-30T12:00')
    expect(f.hours.find((h) => h.time === '2026-11-30T12:00')?.precipProb).toBe(metno.hourly.precipitation_probability_ecmwf_ifs025[i])
    // Nothing to disagree with: the spread is zero, so the days cannot honestly say "stable".
    expect(f.days.every((d) => d.spread.tempMax === 0)).toBe(true)
    expect(f.days.map((d) => shownConfidence(d, ['ecmwf_ifs025'])).filter(Boolean).every((c) => c === 'low')).toBe(true)
  })

  it('keeps an unknown rain chance unknown (null, not 0) and the current gust at the mean wind', () => {
    const f = mapForecast(withoutIms())
    expect(f.hours.every((h) => h.precipProb === null && h.rainChance === null)).toBe(true)
    expect(f.days.every((d) => d.precipProbMax === null)).toBe(true)
    expect(f.current.windGusts).toBe(f.current.windSpeed)
  })
})

describe('openMeteoIcon provider with the backup answer', () => {
  it('names the source, the single model and the fallback', async () => {
    stubFetch(metno)
    const f = await openMeteoIcon.getForecast(SHADMOT_MEHOLA)
    expect(f.source).toBe('MET Norway · ECMWF')
    expect(f.models).toEqual(['ecmwf_ifs025'])
    expect(f.fallback).toEqual({ kind: 'met-norway', ims: { name: 'בית שאן', km: 17.2 } })
  })

  it('leaves an ordinary answer unchanged', async () => {
    stubFetch(normal)
    const f = await openMeteoIcon.getForecast(SHADMOT_MEHOLA)
    expect(f.source).toBe('Open-Meteo · DWD ICON + ECMWF')
    expect(f.models).toEqual(['icon_seamless', 'ecmwf_ifs025'])
    expect(f.fallback).toBeUndefined()
  })
})

describe('fallback rain chance', () => {
  it('shows the IMS chance as given, while a normal answer is calibrated', async () => {
    const { mapForecast } = await import('./mapForecast')
    const { readFileSync } = await import('node:fs')
    const body = JSON.parse(readFileSync(new URL('../../test/fixtures/forecast-fallback-shadmot-mehola.json', import.meta.url), 'utf8'))
    const raw = mapForecast(body, { calibrateRain: false }).hours.find((h) => (h.precipProb ?? 0) >= 80)!
    expect(raw.rainChance).toBe(Math.round(raw.precipProb!))
    const calibrated = mapForecast(body).hours.find((h) => h.time === raw.time)!
    expect(calibrated.rainChance).not.toBe(raw.rainChance)
  })
})

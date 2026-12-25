import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHADMOT_MEHOLA } from '../../config/place'
import live from '../../test/fixtures/forecast-multi-2026-11-17.json'
import { openMeteoIcon } from './provider'

function stubFetch(headers: Record<string, string>) {
  const fetchMock = vi.fn(async (url: string) => url.includes('air-quality')
    ? new Response('{}', { status: 503 })
    : new Response(JSON.stringify(live), { headers }))
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
})

describe('openMeteoIcon provider', () => {
  it('takes fetchedAt from the Worker so a cached copy is not shown as just updated', async () => {
    const fetchedAt = Date.now() - 14 * 60_000
    stubFetch({ 'X-Fetched-At': String(fetchedAt) })
    const forecast = await openMeteoIcon.getForecast(SHADMOT_MEHOLA)
    expect(forecast.fetchedAt).toBe(fetchedAt)
  })

  it('uses the time of arrival when talking to Open-Meteo directly', async () => {
    stubFetch({})
    const before = Date.now()
    const forecast = await openMeteoIcon.getForecast(SHADMOT_MEHOLA)
    expect(forecast.fetchedAt).toBeGreaterThanOrEqual(before)
    expect(forecast.fetchedAt).toBeLessThanOrEqual(Date.now())
  })

  it('uses the calibrated cloud blend at the requested Israeli location', async () => {
    stubFetch({})
    const [local, abroad] = await Promise.all([
      openMeteoIcon.getForecast(SHADMOT_MEHOLA),
      openMeteoIcon.getForecast({ ...SHADMOT_MEHOLA, id: 'paris', lat: 48.86, lon: 2.35, timezone: 'Europe/Paris' }),
    ])
    const time = '2026-11-17T16:00'
    const i = live.hourly.time.indexOf(time)
    const icon = live.hourly.cloud_cover_icon_seamless[i]
    const ecmwf = live.hourly.cloud_cover_ecmwf_ifs025[i]
    expect(local.hours.find((h) => h.time === time)?.cloudCover).toBeCloseTo(0.4 * icon + 0.6 * ecmwf)
    expect(abroad.hours.find((h) => h.time === time)?.cloudCover).toBeCloseTo(0.6 * icon + 0.4 * ecmwf)
    expect(abroad.current.cloudCover).toBe(live.current.cloud_cover)
  })

  it('sends both requests to the Worker when VITE_WEATHER_API_BASE is set', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', 'https://w.test')
    const fetchMock = stubFetch({})
    await openMeteoIcon.getForecast(SHADMOT_MEHOLA)
    const urls = fetchMock.mock.calls.map(([url]) => String(url))
    expect(urls.some((u) => u.startsWith('https://w.test/v1/forecast?'))).toBe(true)
    expect(urls.some((u) => u.startsWith('https://w.test/v1/air-quality?'))).toBe(true)
    expect(urls.some((u) => u.startsWith('https://w.test/v1/normals?'))).toBe(true)
  })

  it('reports a refusal from the same-origin Worker as an HTTP error', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', '/')
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"error":true,"reason":"busy"}', { status: 429 })))
    await expect(openMeteoIcon.getForecast(SHADMOT_MEHOLA)).rejects.toThrow(/^HTTP 429 for .+: busy$/)
  })

  it('starts forecast, air, normals, the live anomaly and the IMS forecasts in parallel and retains forecast on their failure', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', 'https://w.test')
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    const calls: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      calls.push(url)
      await gate
      return url.includes('/forecast?') ? new Response(JSON.stringify(live)) : new Response('{}', { status: 503 })
    }))
    const pending = openMeteoIcon.getForecast(SHADMOT_MEHOLA)
    expect(calls).toHaveLength(5)
    expect(calls.some((u) => u.startsWith('https://w.test/v1/live?'))).toBe(true)
    expect(calls.some((u) => u.startsWith('https://w.test/v1/ims?'))).toBe(true)
    release()
    const f = await pending
    expect(f.normals).toBeNull()
    expect(f.nowcast).toBeNull()
    expect(f.days.length).toBeGreaterThan(0)
    expect(f.imsBlend).toBeUndefined()
  })

  it('attaches normals for forecast dates only', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', 'https://w.test')
    const table = { tempMax: Array(366).fill(22), tempMaxSd: Array(366).fill(2), tempMin: Array(366).fill(12),
      gustMax: Array(366).fill(40), gustMaxSd: Array(366).fill(8) }
    vi.stubGlobal('fetch', vi.fn(async (url: string) => new Response(JSON.stringify(
      url.includes('/normals?') ? table : url.includes('/forecast?') ? live : {},
    ), { status: url.includes('/air-quality?') ? 503 : 200 })))
    const f = await openMeteoIcon.getForecast(SHADMOT_MEHOLA)
    expect(Object.keys(f.normals!)).toEqual(f.days.map((d) => d.date))
    expect(f.normals![f.days[1].date].tempMax).toBe(22)
  })

  it('asks for a GPS place at its 0.01° point with its height, shows its own height, and asks as before if refused', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', 'https://w.test')
    const gps = { ...SHADMOT_MEHOLA, id: 'gps:32.35,35.53', lat: 32.3461234, lon: 35.5329876, elevation: -173.6 }
    const asked: string[] = []
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      asked.push(url)
      if (!url.includes('/v1/forecast?')) return new Response('{}', { status: 503 })
      // An older Worker mid-deploy: `elevation` is not on its list.
      if (url.includes('elevation=')) return new Response('{"error":true,"reason":"Parameter not allowed: elevation"}', { status: 400 })
      return new Response(JSON.stringify(live))
    }))
    const forecast = await openMeteoIcon.getForecast(gps)
    const forecasts = asked.filter((u) => u.includes('/v1/forecast?')).map((u) => new URL(u).searchParams)
    expect(forecasts[0].get('latitude')).toBe('32.35')
    expect(forecasts[0].get('elevation')).toBe('-170')
    expect(forecasts.at(-1)!.get('latitude')).toBe('32.3461234')
    expect(forecasts.at(-1)!.has('elevation')).toBe(false)
    expect(forecast.elevation).toBe(-173.6)
  })

  it('shows the low the station at the place measured, on the day row and the footer\'s credit, and only for that place', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', 'https://w.test')
    const today = live.current.time.slice(0, 10)
    const low = { date: today, temperature: 11.2, until: Date.parse(`${live.current.time}:00+02:00`), height: -190, town: false, station: 1, km: 0.4 }
    const answer = async (over: object) => {
      vi.stubGlobal('fetch', vi.fn(async (url: string) => url.includes('/v1/forecast?') ? new Response(JSON.stringify(live))
        : url.includes('/v1/live?') ? new Response(JSON.stringify({ anomaly: null, observedAt: null, low: { ...low, ...over } }))
          : new Response('{}', { status: 503 })))
      const f = await openMeteoIcon.getForecast(SHADMOT_MEHOLA)
      return { min: f.days.find((d) => d.date === today)!.tempMin, credited: f.imsLive }
    }
    const without = await answer({ height: 200 })
    expect(without.credited).toBeUndefined()
    expect(without.min).not.toBe(11.2)
    expect(await answer({})).toEqual({ min: 11.2, credited: true })
    expect(await answer({ town: true })).toEqual(without)
    expect(await answer({ date: '2026-11-01' })).toEqual(without)
    expect(await answer({ temperature: 'cold' })).toEqual(without)
  })
})

import { afterEach, describe, expect, it, vi } from 'vitest'
import { SHADMOT_MEHOLA } from '../config/place'

const NOW = Date.parse('2026-11-29T08:00Z')

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.resetModules()
})

describe('reading the IMS forecasts from the Worker', () => {
  it('keeps well-formed points, nearest first, and drops impossible values', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', 'https://weather.test/')
    const body = { at: NOW - 3600_000, points: [
      { source: 'city', km: 8, height: 100, steps: [[NOW, 18, 50, 12]] },
      { source: 'inca', km: 2, height: null, steps: [[NOW + 3600_000, 99, 140, 7], [NOW, 17, 55, 6]] },
      { source: 'radar', km: 1, steps: [[NOW, 1, 1, 1]] },
    ] }
    const fetch = vi.fn(async () => Response.json(body))
    vi.stubGlobal('fetch', fetch)
    const { fetchIms } = await import('./imsForecast')
    const points = await fetchIms(SHADMOT_MEHOLA, undefined, NOW)
    expect(String((fetch.mock.calls[0] as unknown[])[0])).toMatch(/^https:\/\/weather\.test\/v1\/ims\?latitude=/)
    expect(points?.map((p) => p.source)).toEqual(['inca', 'city'])
    expect(points?.[0].steps).toEqual([[NOW, 17, 55, 6], [NOW + 3600_000, null, null, 7]])
  })

  it('answers null without a Worker, from an old copy, or on failure', async () => {
    vi.stubEnv('VITE_WEATHER_API_BASE', '')
    const fetch = vi.fn()
    vi.stubGlobal('fetch', fetch)
    let { fetchIms } = await import('./imsForecast')
    expect(await fetchIms(SHADMOT_MEHOLA, undefined, NOW)).toBeNull()
    expect(fetch).not.toHaveBeenCalled()
    vi.resetModules()
    vi.stubEnv('VITE_WEATHER_API_BASE', 'https://weather.test')
    ;({ fetchIms } = await import('./imsForecast'))
    fetch.mockResolvedValueOnce(Response.json({ at: NOW - 13 * 3600_000, points: [{ source: 'city', km: 1, height: 0, steps: [[NOW, 1, 1, 1]] }] }))
    expect(await fetchIms(SHADMOT_MEHOLA, undefined, NOW)).toBeNull()
    fetch.mockRejectedValueOnce(new Error('offline'))
    expect(await fetchIms(SHADMOT_MEHOLA, undefined, NOW)).toBeNull()
    fetch.mockResolvedValueOnce(Response.json({ at: NOW, points: [] }))
    expect(await fetchIms(SHADMOT_MEHOLA, undefined, NOW)).toBeNull()
  })
})

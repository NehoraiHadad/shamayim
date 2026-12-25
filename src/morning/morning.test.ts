import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SHADMOT_MEHOLA } from '../config/place'
import { makeForecast, TODAY } from '../test/makeForecast'
import { isPushEndpoint, parseMorning } from './contract'
import { readPrefs, writePrefs } from './prefs'
import { currentPrefs, supportOf, turnOff, turnOn } from './subscription'
import { morningNote, NO_FORECAST } from './summary'

const at = `${TODAY}T07:00`

describe('morningNote', () => {
  const f = makeForecast([{ max: 19, min: 12 }, { max: 23, min: 13 }, { max: 24, min: 14 }])
  it('is the app’s own sentences and what to wear, under the place and the day’s range', () => {
    const note = morningNote(SHADMOT_MEHOLA, f, at, f.fetchedAt)
    expect(note.title).toBe(`${SHADMOT_MEHOLA.nameHe}: \u206613°\u2069 עד \u206623°\u2069`)
    const [weather, wear] = note.body.split('\n')
    expect(weather).toContain('נעים')
    expect(wear.length).toBeGreaterThan(5)
  })
  it('names rain first', () => {
    const wet = makeForecast([{ max: 18, min: 10 }, { max: 17, min: 10, hour: (h) => (h >= 12 && h < 18 ? { precipProb: 70, precipitation: 1.5, weatherCode: 61 } : {}) }, { max: 18, min: 10 }])
    expect(morningNote(SHADMOT_MEHOLA, wet, at, wet.fetchedAt).body).toMatch(/^[^.]*גשם/)
  })
  it('never words an old forecast, or one without today', () => {
    expect(morningNote(SHADMOT_MEHOLA, f, at, f.fetchedAt + 19 * 3600_000)).toBe(NO_FORECAST)
    expect(morningNote(SHADMOT_MEHOLA, f, '2031-01-01T07:00', f.fetchedAt)).toBe(NO_FORECAST)
  })
})

describe('contract', () => {
  it('knows the browsers’ push services and nothing else', () => {
    for (const ok of ['https://fcm.googleapis.com/fcm/send/a:b', 'https://web.push.apple.com/QA', 'https://updates.push.services.mozilla.com/wpush/v2/x',
      'https://wns2-par02p.notify.windows.com/w/?token=x']) expect(isPushEndpoint(ok), ok).toBe(true)
    for (const bad of ['https://push.apple.com.evil.test/', 'https://notfcm.googleapis.com/', 'http://web.push.apple.com/', 'x', null]) expect(isPushEndpoint(bad)).toBe(false)
  })
  it('takes null as a stop', () => {
    expect(parseMorning({ endpoint: 'https://web.push.apple.com/a', at: null, zone: 'UTC' })?.at).toBeNull()
    expect(parseMorning({ endpoint: 'https://web.push.apple.com/a', zone: 'UTC' })).toBeNull()
  })
})

describe('supportOf', () => {
  const nav = (userAgent: string, maxTouchPoints = 0) => ({ navigator: { userAgent, maxTouchPoints, serviceWorker: {} } })
  it('sends an iPhone or iPad to the home screen first, and tells other browsers plainly', () => {
    expect(supportOf({ ...nav('iPhone'), PushManager: {}, Notification: {} })).toBe('yes')
    expect(supportOf(nav('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0)'))).toBe('install')
    expect(supportOf(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5))).toBe('install')
    expect(supportOf(nav('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'))).toBe('no')
  })
})

describe('signing up', () => {
  const sample = { title: 'א', body: 'ב' }
  let subscription: { endpoint: string; unsubscribe: () => Promise<boolean> } | null
  let permission: string
  let status: number
  const show = vi.fn(async () => {})
  const sent = () => vi.mocked(fetch).mock.calls.filter(([, init]) => init?.method === 'POST').map(([, init]) => JSON.parse(init!.body as string))

  beforeEach(() => {
    vi.stubEnv('VITE_WEATHER_API_BASE', '/')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    subscription = null
    permission = 'granted'
    status = 204
    show.mockClear()
    const kept = new Map<string, string>()
    vi.stubGlobal('caches', {
      open: async () => ({ match: async (k: string) => (kept.has(k) ? new Response(kept.get(k)) : undefined), put: async (k: string, r: Response) => { kept.set(k, await r.text()) } }),
      delete: async () => { kept.clear(); return true },
    })
    vi.stubGlobal('Notification', { get permission() { return permission }, requestPermission: async () => permission })
    const registration = { active: {}, showNotification: show, pushManager: { getSubscription: async () => subscription, subscribe: async () => (subscription = {
      endpoint: 'https://web.push.apple.com/a', unsubscribe: async () => { subscription = null; return true } }) } }
    vi.stubGlobal('navigator', { serviceWorker: { getRegistration: async () => registration, ready: Promise.resolve(registration) } })
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init?: RequestInit) => (init?.method === 'POST' ? new Response(null, { status }) : Response.json({ key: 'BA' }))))
  })
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks() })

  it('keeps the place on the device, sends only address, hour and zone, and shows a sample', async () => {
    expect(await turnOn(SHADMOT_MEHOLA, '06:30', sample)).toBe('on')
    expect(await currentPrefs()).toEqual({ place: SHADMOT_MEHOLA, at: '06:30' })
    expect(Object.keys(sent()[0]).sort()).toEqual(['at', 'endpoint', 'zone'])
    expect(show).toHaveBeenCalledWith('א', expect.objectContaining({ body: 'ב', dir: 'rtl' }))
  })
  it('leaves nothing behind when the Worker refuses', async () => {
    status = 503
    expect(await turnOn(SHADMOT_MEHOLA, '07:00', sample)).toBe('failed')
    expect(subscription).toBeNull()
    expect(await readPrefs()).toBeNull()
    expect(show).not.toHaveBeenCalled()
  })
  it('a change that fails keeps what was there', async () => {
    await turnOn(SHADMOT_MEHOLA, '07:00', null)
    status = 503
    expect(await turnOn(SHADMOT_MEHOLA, '08:00', null)).toBe('failed')
    expect(await currentPrefs()).toEqual({ place: SHADMOT_MEHOLA, at: '07:00' })
  })
  it('asks for nothing more when notifications are refused', async () => {
    permission = 'denied'
    expect(await turnOn(SHADMOT_MEHOLA, '07:00', sample)).toBe('denied')
    expect(fetch).not.toHaveBeenCalled()
  })
  it('stops on the device even when the Worker cannot be told', async () => {
    await turnOn(SHADMOT_MEHOLA, '07:00', null)
    status = 503
    expect(await turnOff()).toBe(true)
    expect(subscription).toBeNull()
    expect(await currentPrefs()).toBeNull()
  })
  it('shows as off once the browser has dropped the subscription', async () => {
    await writePrefs({ place: SHADMOT_MEHOLA, at: '07:00' })
    expect(await currentPrefs()).toBeNull()
  })
})

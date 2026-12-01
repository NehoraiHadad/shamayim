import type { Place } from '../config/place'
import type { FeedbackContext } from './feedback'
import { MAX_VALUE } from './feedback'

/** What the app knows at the moment of sending (App.tsx). */
export interface AppState {
  place: Pick<Place, 'id' | 'nameHe' | 'lat' | 'lon'>
  /** The device's local time the app runs on (`?at=` in development). */
  now: string
  /** The hour the scene shows, when one was picked. */
  sceneAt: string | null
  status: string
  freshness: string | null
  /** Which service the forecast came from. */
  source: string
  theme: string
  sceneStyle: string
}

/** The browser's part, read once at sending; a parameter so the tests need no DOM. */
export interface DeviceState {
  userAgent: string
  language: string
  timeZone: string
  screen: string
  viewport: string
  standalone: boolean
  online: boolean
  reducedMotion: boolean
  dark: boolean
  connection: string | null
}

/** Rounded to 0.01° (about a kilometre): enough to see the place's weather again, not to find a house. */
const round2 = (x: number) => Math.round(x * 100) / 100

/**
 * The technical details attached to a report, in a fixed order the dialog lists them in. The time is both the device's
 * clock (with its offset) and the Worker's arrival time (added there), so a wrong device clock shows.
 */
export function feedbackContext(app: AppState, device: DeviceState, sentAt: Date, build: string = __APP_BUILD__): FeedbackContext {
  const clip = (s: string) => s.slice(0, MAX_VALUE)
  const offset = -sentAt.getTimezoneOffset()
  return {
    sentAt: sentAt.toISOString(),
    utcOffsetMin: offset,
    timeZone: clip(device.timeZone),
    appTime: app.now,
    sceneAt: app.sceneAt,
    placeId: clip(app.place.id),
    placeName: clip(app.place.nameHe),
    lat: round2(app.place.lat),
    lon: round2(app.place.lon),
    status: app.status,
    freshness: app.freshness,
    source: app.source,
    theme: app.theme,
    sceneStyle: app.sceneStyle,
    build: clip(build),
    screen: device.screen,
    viewport: device.viewport,
    standalone: device.standalone,
    online: device.online,
    reducedMotion: device.reducedMotion,
    dark: device.dark,
    connection: device.connection,
    language: clip(device.language),
    userAgent: clip(device.userAgent),
  }
}

/** The browser's state now. */
export function readDevice(): DeviceState {
  const media = (q: string) => window.matchMedia?.(q).matches ?? false
  const connection = (navigator as Navigator & { connection?: { effectiveType?: string } }).connection?.effectiveType ?? null
  return {
    userAgent: navigator.userAgent,
    language: navigator.language,
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? '',
    screen: `${screen.width}x${screen.height}@${Math.round(devicePixelRatio * 100) / 100}`,
    viewport: `${innerWidth}x${innerHeight}`,
    standalone: media('(display-mode: standalone)'),
    online: navigator.onLine,
    reducedMotion: media('(prefers-reduced-motion: reduce)'),
    dark: media('(prefers-color-scheme: dark)'),
    connection,
  }
}

/**
 * The service worker's part of the morning summary, built on its own (vite.config.ts `morningWorker`) and imported by the
 * generated `sw.js`. An empty push arrives at the hour asked for; the forecast is read and worded here, as the app does.
 */
import { openMeteoIcon } from '../data/openMeteo/provider'
import { nowIn } from '../domain/now'
import { register, serverKey } from './api'
import { noteOptions } from './notify'
import { readPrefs } from './prefs'
import { morningNote, NO_FORECAST, type MorningNote } from './summary'

/** What this file uses of the service worker's global scope (the app is typed against the page's). */
interface Scope {
  registration: ServiceWorkerRegistration
  clients: {
    matchAll(o: { type: 'window'; includeUncontrolled: boolean }): Promise<{ url: string; focus(): Promise<unknown> }[]>
    openWindow(url: string): Promise<unknown>
  }
  addEventListener(type: string, listener: (event: ExtendableEvent) => void): void
}
interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void
  notification?: Notification
}
const sw = globalThis as unknown as Scope

/** A phone gives a push about half a minute; a browser that sees no notification by then may end the subscription. */
const TIMEOUT_MS = 20_000

async function note(): Promise<MorningNote> {
  const prefs = await readPrefs()
  if (!prefs) return NO_FORECAST
  try {
    const forecast = await openMeteoIcon.getForecast(prefs.place, AbortSignal.timeout(TIMEOUT_MS))
    return morningNote(prefs.place, forecast, nowIn(prefs.place.timezone), Date.now())
  } catch {
    return NO_FORECAST
  }
}

async function show(): Promise<void> {
  const n = await note()
  await sw.registration.showNotification(n.title, noteOptions(n))
}

/** The page already open, else a new one. */
async function open(): Promise<void> {
  const home = sw.registration.scope
  const pages = await sw.clients.matchAll({ type: 'window', includeUncontrolled: true })
  const page = pages.find(({ url }) => new URL(url).pathname === new URL(home).pathname)
  await (page ? page.focus() : sw.clients.openWindow(home))
}

/** The browser replaced the push address: the new one asks for the same hour (the old one is dropped when it fails). */
async function renew(): Promise<void> {
  const prefs = await readPrefs()
  if (!prefs) return
  const subscription = await sw.registration.pushManager.getSubscription()
    ?? await sw.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await serverKey() })
  await register(subscription.endpoint, prefs.at)
}

sw.addEventListener('push', (event) => event.waitUntil(show()))
sw.addEventListener('pushsubscriptionchange', (event) => event.waitUntil(renew()))
sw.addEventListener('notificationclick', (event) => {
  event.notification?.close()
  event.waitUntil(open())
})

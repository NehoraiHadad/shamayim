import type { Place } from '../config/place'
import { register, serverKey } from './api'
import type { MorningTime } from './contract'
import { noteOptions } from './notify'
import { clearPrefs, readPrefs, writePrefs, type MorningPrefs } from './prefs'
import type { MorningNote } from './summary'

/** `install`: an iPhone or iPad gives notifications only to an app on its home screen. */
export type Support = 'yes' | 'install' | 'no'

export function supportOf(w: { PushManager?: unknown; Notification?: unknown; navigator: { serviceWorker?: unknown; userAgent: string; maxTouchPoints?: number } }): Support {
  if (w.PushManager && w.Notification && w.navigator.serviceWorker) return 'yes'
  const { userAgent, maxTouchPoints = 0 } = w.navigator
  // An iPad says it is a Mac; no Mac has a touch screen.
  return /iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1) ? 'install' : 'no'
}

/** Not `ready`, which waits for ever where no service worker was registered. */
async function registration(): Promise<ServiceWorkerRegistration> {
  const found = await navigator.serviceWorker.getRegistration()
  if (!found) throw new Error('No service worker')
  return found.active ? found : navigator.serviceWorker.ready
}

/** The summary this device is signed up for, or null. */
export async function currentPrefs(): Promise<MorningPrefs | null> {
  const prefs = await readPrefs()
  if (!prefs || Notification.permission !== 'granted') return null
  const subscription = await (await registration()).pushManager.getSubscription()
  return subscription ? prefs : null
}

export type TurnOnResult = 'on' | 'denied' | 'failed'

/** Asks for permission (so call it from a tap), signs the device up, and shows the first note at once as a sample. */
export async function turnOn(place: Place, at: MorningTime, sample: MorningNote | null): Promise<TurnOnResult> {
  try {
    if (await Notification.requestPermission() !== 'granted') return 'denied'
    const reg = await registration()
    const had = await reg.pushManager.getSubscription()
    const subscription = had
      ?? await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: await serverKey() })
    try {
      await register(subscription.endpoint, at)
    } catch (err) {
      if (!had) await subscription.unsubscribe()
      throw err
    }
    await writePrefs({ place, at })
    if (sample) await reg.showNotification(sample.title, noteOptions(sample)).catch(() => {})
    return 'on'
  } catch (err) {
    console.warn('[shamayim] morning summary', err)
    return 'failed'
  }
}

/** Ending the browser's subscription is enough: the Worker drops an address that is gone, if it could not be told now. */
export async function turnOff(): Promise<boolean> {
  try {
    const subscription = await (await registration()).pushManager.getSubscription()
    if (subscription) {
      await register(subscription.endpoint, null).catch(() => {})
      if (!await subscription.unsubscribe()) return false
    }
    await clearPrefs()
    return true
  } catch {
    return false
  }
}

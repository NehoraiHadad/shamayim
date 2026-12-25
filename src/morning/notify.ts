import type { MorningNote } from './summary'

export function noteOptions({ body }: MorningNote): NotificationOptions {
  return { body, lang: 'he', dir: 'rtl', tag: 'morning', icon: `${import.meta.env.BASE_URL}icon-192.png` }
}

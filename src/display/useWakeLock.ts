import { useEffect } from 'react'

/** Keeps the screen on while the page is seen, where the browser can. */
export function useWakeLock(): void {
  useEffect(() => {
    let lock: WakeLockSentinel | null = null
    let gone = false
    const hold = () => {
      if (document.visibilityState !== 'visible' || !navigator.wakeLock) return
      // Refused in a low-battery mode or inside another site's frame: the display still works, the screen may sleep.
      navigator.wakeLock.request('screen').then((next) => {
        if (gone) void next.release()
        else lock = next
      }, () => {})
    }
    hold()
    document.addEventListener('visibilitychange', hold)
    return () => {
      gone = true
      document.removeEventListener('visibilitychange', hold)
      void lock?.release()
    }
  }, [])
}

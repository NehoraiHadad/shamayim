import type { WorkerLike } from './remoteCache'

/**
 * The paint worker (`paintWorker.ts`) where the browser can paint in one: a module worker with a 2D `OffscreenCanvas`
 * that hands back `ImageBitmap`s. Null elsewhere (the surface then paints on the main thread, as before); a browser that
 * has the classes but no 2D context in workers fails its first batch, and the surface goes back to painting itself.
 */
export function paintWorker(): WorkerLike | null {
  return spares.pop() ?? spawn()
}

function spawn(): WorkerLike | null {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined'
    || typeof OffscreenCanvas.prototype.transferToImageBitmap !== 'function') return null
  try {
    return new Worker(new URL('./paintWorker.ts', import.meta.url), { type: 'module', name: 'scene-paint' }) as unknown as WorkerLike
  } catch {
    return null
  }
}

/** Workers started ahead of their surfaces (`warmPaintWorkers`), so their script loads while the world is built. */
const spares: WorkerLike[] = []

/** `?paint=main` keeps the painting on the main thread (to compare; the perf runner's `--paint=main`). */
export const offThread = () => typeof location === 'undefined' || new URLSearchParams(location.search).get('paint') !== 'main'

let warmed = false
/**
 * Starts the paint workers of the sky, the land and the wear card, once: as the scene's code is asked for, so their script
 * is in by the time the first world is built (a worker started with its surface took ~100 ms more to show the first layer,
 * CPU ×4).
 */
export function warmPaintWorkers() {
  if (warmed || !offThread()) return
  warmed = true
  while (spares.length < 3) {
    const worker = spawn()
    if (!worker) return
    spares.push(worker)
  }
}

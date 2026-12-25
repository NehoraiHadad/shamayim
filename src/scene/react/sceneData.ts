import { loadBounds } from '../../data/city/bounds'
import { loadFar } from '../../data/city/farData'
import { loadWaterMask } from '../../data/water/waterMask'
import { warmPaintWorkers } from '../compose/worker'

/**
 * The files every scene waits for before its first world (`CanvasScene`), asked for beside its chunk rather than once
 * the chunk has loaded and run, and the paint workers, whose script is the scene's other half. Each keeps what it began,
 * so the scene takes these.
 */
export function loadSceneData(): void {
  void loadFar()
  void loadBounds()
  void loadWaterMask()
  warmPaintWorkers()
}

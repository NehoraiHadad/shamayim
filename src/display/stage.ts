import { SCENE_H } from '../world/sceneBox'

/**
 * The scene is laid in its own px (the land is always `SCENE_H` tall: its heights are real angles). A display lays a small
 * stage and enlarges it to the screen, so on a wall the land grows with the picture instead of lying as a thin strip.
 */
const STAGE_H = 480
const STAGE_MIN_W = 360
/** Canvas pixels past this many are not seen from across a room, and cost a weak tablet its frames. */
const MAX_PIXELS = 2560 * 1440

export interface Stage { width: number; height: number; scale: number; dpr: number }

export function stageFor(width: number, height: number, screenDpr: number): Stage {
  const scale = Math.max(0.2, Math.min(height / STAGE_H, width / STAGE_MIN_W))
  // At least the land and as much sky, whatever the frame.
  const w = Math.ceil(width / scale), h = Math.max(2 * SCENE_H, Math.ceil(height / scale))
  const dpr = Math.min(screenDpr * scale, Math.sqrt(MAX_PIXELS / (w * h)))
  return { width: w, height: h, scale, dpr: Math.max(1, Math.round(dpr * 100) / 100) }
}

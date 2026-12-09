import { LAND_FOOT, SCENE_H } from './sceneBox'

/**
 * The scene's layout constants and box helpers (stage C4): the world places the marks with them
 * (`world/marks.ts`, `world/place.ts`).
 */

/** The sheet rises 14 px over the scene (Sheet.module.css `margin: -14px …`): below this line nothing shows. */
export const SHEET_OVERLAP = 14
export const SHEET_LINE = SCENE_H - SHEET_OVERLAP
/**
 * The line the world's marks (the town, the landmarks, the near water's rows) keep above: where the sheet stood before the
 * foreground strip was added under the land (`sceneBox.ts`), so they stand where they always did and the strip is ground.
 */
export const MARKS_BOTTOM = LAND_FOOT - SHEET_OVERLAP
/** A base closer than this to the sheet edge reads as a stub cut by the card. */
export const SHEET_CLEAR = 6
/** The small clearing kept round the place's exact spot (`place3.dot`): nothing marks the spot, but the town is laid round it. */
export const DOT_R = 4.5

/** A drawn box in scene px (y grows down). */
export interface Box { left: number; right: number; top: number; bottom: number }
export interface Point { x: number; y: number }

export function overlaps(a: Box, b: Box, pad = 0) {
  return a.left < b.right + pad && b.left < a.right + pad && a.top < b.bottom + pad && b.top < a.bottom + pad
}

export function boxAround(x: number, y: number, half: number): Box {
  return { left: x - half, right: x + half, top: y - half, bottom: y + half }
}

/** 0, +step, −step, +2·step, … up to ±max: the nearest shifts first. */
export function shifts(max: number, step: number) {
  const out = [0]
  for (let d = step; d <= max; d += step) out.push(d, -d)
  return out
}

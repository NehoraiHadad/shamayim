import { HOUSE_M } from '../../data/village/cellSource'
import type { VillageFrame } from './frame'

/** A house of two storeys is drawn this high, share of its width. */
export const HOUSE_HIGH = .72

/**
 * How many houses stand for `houses` real ones: Töpfer's radical law (the root of the drawn house over the true one at the
 * picture's mean scale), but never more than the houses' faces, each as wide as a house and `HOUSE_HIGH` as high, would
 * cover once the ground they show on: the ellipse of their feet, grown up by a house's height. Seen from the ground the
 * rows overlap, a house behind showing over the one before it, so a shallow land band holds as many as its faces fill,
 * not as many as its feet would.
 */
export function drawnCount(houses: number, { ppm, housePx, widthPx, deepKm }: VillageFrame, depthPx: number): number {
  const mean = Math.sqrt(ppm * depthPx / (deepKm * 1000))
  const law = Math.max(1, Math.sqrt(housePx / (HOUSE_M * mean)))
  const faceH = HOUSE_HIGH * housePx
  return Math.min(houses / law, Math.PI / 4 * widthPx * (depthPx + faceH) / (faceH * housePx))
}

import { markBoxAt, type WorldMark } from './markGeometry'
import { hits, type ScreenBox } from './sceneClearance'

/** Screen bounds used to clear both ordinary and seated outside glyphs. */
export function visibleOutsideMark<T extends WorldMark>(mark: T, x: number, clear: readonly ScreenBox[]) {
  // A field lies under its base (`markBoxAt`); a building rises over it.
  const bounds = mark.depth === undefined ? { ...markBoxAt(mark, x), top: mark.base - mark.h * mark.scale } : markBoxAt(mark, x)
  const { left, top, right, bottom } = bounds
  return hits(clear, left, top, right, bottom) ? [] : [{ mark, x, bounds }]
}

import type { RGB } from '../../../../../world/types'
import { mix } from '../../base/hand'
import { Kit, rect } from '../glyphs/kit'

/**
 * The Western Wall (stage C4 icon; owner, 2 Dec 2026: recognisable through shape, colour and light, not height): the
 * Temple Mount's retaining wall seen across its plaza, a long low face of warm Jerusalem stone in four courses, the big
 * Herodian ashlars below and smaller later stones above, caper bushes in the joints (references: photographs from the
 * plaza; the SVG icon `curated/jerusalem.tsx`). No vertical joints: at a few px they read as the windows of an office
 * block. At its foot the paved plaza in shade, and on it the flagpole with the blue and white flag, the cue that
 * survives at 2 px. Floodlit by night, so the stone stays warm and pale. Drawn without the Dome of the Rock (owner,
 * 2026-11-17). Signed lateral light rakes the courses' lit margin on the side it comes from.
 */
/** Course heights from the plaza up (px): Herodian ashlars, then smaller stones. */
const COURSES = [3.2, 2.8, 2.2, 1.6]
const HERODIAN = 2
const LEFT = -9, W = 18
/** The plaza at the wall's foot (px). */
const PLAZA = 1.3
/** The flagpole's x, its top, and the flag's size (px). */
const POLE_X = 5.6, POLE_TOP = -13, FLAG_W = 3, FLAG_H = 2
/** The flag's colours when the glyph carries no received ones (the drawn hand). */
const WHITE: RGB = [0.93, 0.93, 0.9], BLUE: RGB = [0.05, 0.22, 0.62]

export function westernWall(k: Kit) {
  const { t } = k
  const flood = k.nightFade(0.3, 0.5)
  const [face, lit] = k.surfaces?.jerusalemStone ?? [mix(t.stone, t.roofLit, 0.15), mix(t.stoneLit, t.roofLit, 0.15)]
  const stone = mix(lit, t.win, 0.3 * flood)
  // The courses, each a shade apart, a fine shaded joint under each and the lit draft on the side of the light.
  let y = -PLAZA
  COURSES.forEach((height, i) => {
    y -= height
    const tone = i % 2 ? mix(stone, face, 0.3) : stone
    k.fill(rect(LEFT, y, W, height), i < HERODIAN ? tone : mix(tone, face, 0.2))
    k.fill(rect(LEFT, y + height - 0.4, W, 0.4), t.shade, 0.55)
    k.fill(rect(LEFT, y, W, 0.35), t.rim, 0.5 + 0.3 * k.k)
  })
  const top = y
  k.fill(rect(LEFT, top, 0.6, -top - PLAZA), lit, 0.8 * k.kl)
  k.fill(rect(LEFT + W - 0.6, top, 0.6, -top - PLAZA), t.shade, 0.5 + 0.3 * k.kl)
  // The caper bushes in the upper joints.
  for (const [x, yy, w, h] of [[-6, top + 1.2, 1.3, 0.8], [2.4, top + 3.4, 1.1, 0.7], [-1.8, top + 0.4, 0.9, 0.6]] as const) {
    k.fill(rect(x, yy, w, h), t.green)
  }
  // The plaza in front, darker than the lit stone; the people at prayer a broken dark line at the wall's foot.
  k.fill(rect(LEFT - 0.5, -PLAZA, W + 1, PLAZA), mix(t.shade, face, 0.3))
  for (let x = LEFT + 1.2; x < LEFT + W - 2; x += 1.7 + (x % 1.3)) k.fill(rect(x, -PLAZA - 0.9, 0.5, 0.9), t.deep, 0.55)
  // The flagpole and the flag of Israel: white with a blue band at top and bottom.
  const [white, blue] = k.surfaces?.flag ?? [mix(t.lit, WHITE, 0.3), mix(t.deep, BLUE, 0.5)]
  k.fill(rect(POLE_X - 0.25, POLE_TOP, 0.5, -POLE_TOP), mix(t.wall, t.deep, 0.3))
  const fx = POLE_X + 0.25
  k.fill(rect(fx, POLE_TOP, FLAG_W, FLAG_H), white)
  k.fill(rect(fx, POLE_TOP + 0.2, FLAG_W, 0.5), blue)
  k.fill(rect(fx, POLE_TOP + FLAG_H - 0.7, FLAG_W, 0.5), blue)
}

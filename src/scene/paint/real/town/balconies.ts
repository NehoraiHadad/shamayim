import type { RGB } from '../../../model/types'
import { rng } from '../../shared/base/core'
import { css, mix, type Ctx2D } from '../../shared/base/hand'

/*
 * The balconies of a block of flats, the look of an Israeli town's walls through a long lens: each storey's openings in
 * the dark of a deep balcony, the balcony's solid parapet a pale band across the front under them (it sees more sky than
 * the wall it stands out from), so a block reads as horizontal stripes of pale and dark, not a grid of holes. Some blocks
 * have them across their whole front, some in a run at one end or the middle (the stair's bay plain), some none (an
 * older house, an office). Drawn over the windows: a parapet hides an opening's lower half. The runs and the bands are the
 * body's own (their own draw of its seed); only their tones follow the light. Screen px. Pure.
 */

/** A block's share with balconies; its least storeys; the parapet's height and the recess over it (shares of a storey). */
const SHARE = .7, LEAST_STOREYS = 3, PARAPET = .3, RECESS = .42
/** A two-storey flat-roofed house's share with one (its upper floor's balcony or terrace over the street door). */
const HOUSE_SHARE = .4
/** The parapet's tone, from the wall toward its sky-lit top; the recess's depth (both gone by night, when the lit rooms show). */
const PARAPET_SKY = .35, RECESS_DEPTH = .55

export interface BalconyTones { wall: RGB; top: RGB; recess: RGB }

/** A block's balconies over its front `[x0, x1]`, `storeys` from `top` to `foot`; `detail` its facade's resolution. */
export function balconies(ctx: Ctx2D, x0: number, x1: number, top: number, foot: number, storeys: number, seed: number,
  t: BalconyTones, detail: number, night: number) {
  const storey = (foot - top) / storeys
  if (storeys < LEAST_STOREYS - 1 || storey < .7 || x1 - x0 < 2 || detail <= 0) return
  const r = rng(seed * 71 + 29)
  if (r() > (storeys < LEAST_STOREYS ? HOUSE_SHARE : SHARE)) return
  const run = r(), w = x1 - x0
  const [a, b] = run < .5 ? [x0, x1] : run < .7 ? [x0, x0 + w * (.45 + .2 * r())] : run < .85 ? [x1 - w * (.45 + .2 * r()), x1]
    : [x0 + w * .2, x1 - w * .2]
  // The ground floor's shops and the roof's parapet keep their own.
  const from = top + storey, to = foot - .6 * storey
  ctx.fillStyle = css(t.recess, RECESS_DEPTH * detail * (1 - night))
  ctx.beginPath()
  for (let y = from; y < to; y += storey) ctx.rect(a, y + storey * (1 - PARAPET - RECESS), b - a, storey * RECESS)
  ctx.fill()
  ctx.fillStyle = css(mix(t.wall, t.top, PARAPET_SKY), detail * (1 - night))
  ctx.beginPath()
  for (let y = from; y < to; y += storey) ctx.rect(a - .1, y + storey * (1 - PARAPET), b - a + .2, storey * PARAPET)
  ctx.fill()
}

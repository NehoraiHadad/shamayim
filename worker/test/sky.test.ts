import { describe, expect, it } from 'vitest'
import { decodePng } from '../src/png'
import { AREA_HEIGHT, AREA_WIDTH, BOX_CELLS, boxAt, cutBox, maskGrid, offsetKm, topGrid, topMetres } from '../src/sky'
import { agreementMotion, skyMotion } from '../src/skyMotion'
import { fixture } from './fixtures'

const SHADMOT = { lat: 32.348, lon: 35.53 }

async function slot(time: string) {
  const mask = maskGrid(await decodePng(fixture(`clm-20261129T${time}.png`)))
  const tops = topGrid(await decodePng(fixture(`cth-20261129T${time}.png`)))
  return { mask, tops }
}

/** Share (0–100) of the given codes among the middle `inner`×`inner` cells of a box. */
function middleShare(cells: string, codes: string, inner = 12): number {
  const from = (BOX_CELLS - inner) / 2
  let hit = 0
  for (let j = from; j < from + inner; j++) for (let i = from; i < from + inner; i++) if (codes.includes(cells[j * BOX_CELLS + i])) hit++
  return (100 * hit) / (inner * inner)
}

describe('area grids', () => {
  it('reads every pixel of the recorded slots', async () => {
    const { mask, tops } = await slot('1430')
    expect(mask.length).toBe(AREA_WIDTH * AREA_HEIGHT)
    expect(tops.length).toBe(AREA_WIDTH * AREA_HEIGHT)
    expect(mask).toMatch(/^[#.]+$/)
    // Every opaque cloud-top colour in the recorded images is on the legend's ramp.
    const { rgba } = await decodePng(fixture('cth-20261129T1430.png'))
    let opaque = 0
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i] >= 128) opaque++
    expect([...tops].filter((c) => c !== '-').length).toBe(opaque)
  })

  it('refuses an image of another size', async () => {
    expect(() => maskGrid(decodePngSync(16, 16))).toThrow('not the area')
  })

  it('codes heights in 250 m steps', () => {
    expect(topMetres('0')).toBe(0)
    expect(topMetres('p')).toBe(16000)
    expect(topMetres('-')).toBeNull()
  })
})

function decodePngSync(width: number, height: number) {
  return { width, height, rgba: new Uint8Array(width * height * 4) }
}

describe('boxAt', () => {
  it('centres the box on the nearest area pixel and keeps the place within it', () => {
    const box = boxAt(SHADMOT.lat, SHADMOT.lon)!
    expect(box.cells.length).toBe(BOX_CELLS * BOX_CELLS)
    const off = offsetKm(box, SHADMOT.lat, SHADMOT.lon)
    expect(Math.abs(off.east)).toBeLessThanOrEqual(1.1)
    expect(Math.abs(off.north)).toBeLessThanOrEqual(1.1)
    // Places in the same pixel share the box.
    expect(boxAt(box.centre.lat + 0.005, box.centre.lon - 0.005)!.pixel).toEqual(box.pixel)
    expect(boxAt(box.centre.lat, box.centre.lon + 0.03)!.pixel).not.toEqual(box.pixel)
  })

  it('reads the pixels the research script reads for the 30 km cover', () => {
    const box = boxAt(SHADMOT.lat, SHADMOT.lon)!
    // verify_cloud_nowcast.py: offsets (i − 5.5) / cos(lat) pixels around the place, rounded.
    const phi = (box.centre.lat * Math.PI) / 180
    const offsets = Array.from({ length: 12 }, (_, i) => (i - 5.5) / Math.cos(phi))
    let same = 0
    offsets.forEach((dy, j) => offsets.forEach((dx, i) => {
      const k = Math.round(box.pixel.y + dy) * AREA_WIDTH + Math.round(box.pixel.x + dx)
      if (box.cells[(26 + j) * BOX_CELLS + 26 + i] === k) same++
    }))
    expect(same).toBe(144)
  })

  it('has no box where it would leave the area', () => {
    expect(boxAt(31.8, 35.2)).not.toBeNull() // Jerusalem
    expect(boxAt(29.55, 34.95)).not.toBeNull() // Eilat
    expect(boxAt(33.27, 35.57)).not.toBeNull() // Metula
    expect(boxAt(51.5, 0)).toBeNull()
    expect(boxAt(28.0, 34.9)).toBeNull()
    expect(boxAt(Number.NaN, 35)).toBeNull()
  })
})

describe('cutBox', () => {
  it('sees Shadmot Mehola on 29 Nov 2026, 14:15: clear overhead, cloud to the north', async () => {
    const { mask, tops } = await slot('1415')
    const cells = cutBox(boxAt(SHADMOT.lat, SHADMOT.lon)!, mask, tops)
    expect(cells).toMatch(/^[.lmhc?]{4096}$/)
    // The plan's table for the 14:15 mask: overhead clear, cloud in the north.
    expect(middleShare(cells, 'lmhc', 4)).toBe(0)
    const north = cells.slice(0, 16 * BOX_CELLS), south = cells.slice(48 * BOX_CELLS)
    const cloudy = (part: string) => [...part].filter((c) => c !== '.' && c !== '?').length / part.length
    expect(cloudy(north)).toBeGreaterThan(cloudy(south))
  })

  it('marks cloud without a top as unknown, and keeps the mask over the tops', async () => {
    const { mask } = await slot('1430')
    const box = boxAt(SHADMOT.lat, SHADMOT.lon)!
    const bare = cutBox(box, mask, null)
    expect(bare).toMatch(/^[.c]+$/)
    const allHigh = 'p'.repeat(mask.length)
    const high = cutBox(box, mask, allHigh)
    expect([...high].map((c) => (c === 'h' ? 'c' : c)).join('')).toBe(bare)
    expect(cutBox(box, '?'.repeat(mask.length), allHigh)).toBe('?'.repeat(4096))
  })
})

describe('motion', () => {
  it('measures a shifted box exactly', () => {
    const n = BOX_CELLS
    const blob = (ox: number, oy: number) => Array.from({ length: n * n }, (_, k) => {
      const x = k % n, y = Math.floor(k / n)
      return (x - 20 - ox) ** 2 + ((y - 30 - oy) ** 2) / 4 < 64 ? 'l' : '.'
    }).join('')
    const pair = agreementMotion(blob(0, 0), blob(3, -2), 15)!
    expect(pair.dx * 15).toBe(3)
    expect(pair.dy * 15).toBe(-2)
    // 6 cells east and 4 north in 30 min at 2.5 km a cell: 30 km/h east, 20 km/h north.
    expect(skyMotion([blob(6, -4), blob(3, -2), blob(0, 0)])).toMatchObject({ vx: 30, vy: 20, minutes: 30 })
    // Without the slot in between, the one pair there is.
    expect(skyMotion([blob(3, -2), null, null])).toBeNull()
    expect(skyMotion([blob(3, -2), blob(0, 0), null])).toMatchObject({ vx: 30, vy: 20, minutes: 15 })
  })

  it('gives no motion with too little cloud, or a missing slot in between', () => {
    const empty = '.'.repeat(BOX_CELLS * BOX_CELLS)
    expect(skyMotion([empty, empty, empty])).toBeNull()
    const full = 'm'.repeat(BOX_CELLS * BOX_CELLS)
    expect(skyMotion([full, full, full])).toBeNull()
    expect(skyMotion([empty, null, empty])).toBeNull()
  })

  /**
   * That afternoon MTG IR (1 km, 10 min) showed cloud moving east at about 30 km/h, and the models' wind at cloud
   * height was 37–41 km/h from 250–270°. The 4–5 km binary mask mostly holds still: the big decks barely change. The
   * agreement shift finds one cell east in 30 minutes (5 km/h), as the replay found for this case (4 km/h); over its 35
   * dates it still beat the still map by day (research/verification/README.md, "Observed cloud map by direction").
   */
  it('measures the 29 Nov 2026 cloud at Shadmot Mehola, mostly holding still', async () => {
    const box = boxAt(SHADMOT.lat, SHADMOT.lon)!
    const boxes = await Promise.all(['1430', '1415', '1400'].map(async (t) => {
      const { mask, tops } = await slot(t)
      return cutBox(box, mask, tops)
    }))
    expect(skyMotion(boxes)).toEqual({ vx: 5, vy: 0, cells: 1352, minutes: 30 })
  })

  /**
   * CPU, measured in Node 22 on these fixtures (30 runs, median; the first run of each is 5–20 times slower while the
   * code is compiled): decoding one 184×292 image 1.2–2 ms, the mask grid 0.3 ms, the tops grid 0.7 ms, so a slot of
   * both products about 5 ms, once per slot and isolate; per request, cutting three boxes 0.3 ms and the motion
   * 0.4 ms. The free plan allows 10 ms of CPU a request.
   */
  it('measures the motion in a few milliseconds', async () => {
    const box = boxAt(SHADMOT.lat, SHADMOT.lon)!
    const boxes = await Promise.all(['1430', '1415', '1400'].map(async (t) => cutBox(box, (await slot(t)).mask, null)))
    skyMotion(boxes)
    // The fastest of five runs: one sample on a shared CI runner can take a GC pause or a slow moment (24 ms once,
    // 8 Dec, for ~0.4 ms of work), which measures the runner, not this code.
    const runs = Array.from({ length: 5 }, () => {
      const started = performance.now()
      skyMotion(boxes)
      return performance.now() - started
    })
    expect(Math.min(...runs)).toBeLessThan(20)
  })
})

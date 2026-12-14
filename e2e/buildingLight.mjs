import assert from 'node:assert/strict'
import { buildingCompatibility } from './buildingCompatibility.mjs'
import { buildingColorChecks } from './buildingColorChecks.mjs'
import { buildingMasks } from './buildingMasks.mjs'
import { buildingShadowChecks } from './buildingShadowChecks.mjs'
import { CLIP, launch, loadScene, openPage, sceneUrl, startServer } from './harness.mjs'

const cases = ['tiberias-1200', 'haifa-1200', 'jerusalem-1200', 'tel-aviv-1200', 'rosh-pina-1200',
  ...['tiberias', 'jerusalem', 'tel-aviv', 'rosh-pina'].flatMap(place => [`${place}-0620`, `${place}-1630`]),
  'haifa-1200-overcast', 'haifa-1630', 'haifa-0620', 'haifa-1710', 'haifa-1734', 'haifa-1735', 'jerusalem-2100',
  'jerusalem-1200-broken', 'jerusalem-0700-fog', 'tel-aviv-1200-fog']
// Pre-stage-7 native stills measured at the same footprint and rounded to four decimals.
const preStage7FineRms = { tiberias: .0208, haifa: .0260, jerusalem: .0300, 'tel-aviv': .0267, 'rosh-pina': .0268 }
const server = await startServer()
const browser = await launch()
const failures = []
const band = (v, lo, hi, name) => assert.ok(v >= lo && v <= hi, `${name} ${v?.toFixed(3)} outside [${lo}, ${hi}]`)
const rasterBand = ([min, max], lo, hi, label) => assert.ok(max >= lo && min <= hi,
  `${label} [${min.toFixed(3)}, ${max.toFixed(3)}] misses [${lo}, ${hi}] with 4 sRGB levels of tolerance`)
// The light's hue on shaded walls, their own colour divided out, against half the sky's dome and half the place's own ground:
// obstructed walls see .82 of that sky and .92 of that ground, so they lie under 1 (.973-.984 at the five places), never bluer.
const WALL_LIGHT = [.95, 1.02]
let canopy = false, water = false

try {
  for (const name of cases) {
    const [, place, time, weather] = /^(.+)-(\d{4})(?:-(overcast|broken|fog))?$/.exec(name)
    const at = `2026-11-17T${time.slice(0, 2)}:${time.slice(2)}`
    const { context, page } = await openPage(browser, server.url, 1)
    try {
      await loadScene(page, sceneUrl(server.url, { place, at, weather }))
      if (weather === 'broken') {
        const s = await page.evaluate(buildingShadowChecks)
        console.log(name, JSON.stringify(s))
        assert.ok(s.blobs.length >= 2 && s.broad.length === 2, 'exercise both foreshortened CI shadows')
        for (const b of s.blobs) {
          assert.ok(b.lobes >= .08, `cell ${b.id} needs a varied outline`)
          band(b.areaRatio, .95, 1.05, 'per-cell removed beam area')
        }
        for (const b of s.broad) {
          band(b.edgePx, 4.2, 8, 'vertical 10–90% transmission width in CSS px')
          band(b.stampArea / b.area, .95, 1.05, 'raster stamp beam area')
          assert.ok(b.samples >= 40 && b.diffuseView > 0 && b.diffuseView < 1, 'sample real shade and diffuse view')
          band(b.shadowY, .35, .60, 'shadow / sun')
          band(b.cool, 1, 1.65, 'shadow / sun B/R')
        }
        assert.ok(s.endpointStep <= 1e-5, 'a blob grazing the receiver must not step its endpoint')
        assert.ok(s.singleStep <= 1e-6, 'the last trace of a shadow must carry vanishing diffuse light')
        assert.ok(s.movingEndpoint > 0 && s.movingStep <= 1e-6, 'a moving blob must carry its diffuse endpoint into the next minute')
        assert.ok(s.movingGrazingStep <= 1e-6, 'a moving blob must fade in at the edge of the receiver sweep')
        continue
      }
      const passes = await page.evaluate(buildingCompatibility)
      assert.ok(passes.background, 'land, canopy or water changed with architecture')
      assert.ok(passes.lampPass && passes.changedArchitecture, 'swapped facade must change architecture while preserving its emissions')
      canopy ||= passes.hasCanopy
      water ||= passes.hasWater
      if (time >= '1710') assert.ok(passes.lampPixels > 0, 'lamp pass needs visible samples')
      if (time >= '1700') continue
      const png = await page.screenshot({ clip: CLIP, animations: 'disabled' })
      const m = await page.evaluate(buildingMasks, png.toString('base64'))
      console.log(name, JSON.stringify(m))
      if (weather === 'fog') {
        assert.ok(m.n.bare >= 100 && m.n.front >= 150, 'exercise visible walls and their fogged ground')
        // The walls as seen, their finishes in them: the fog is what must bring a white wall and a grey one to the ground.
        // Tel Aviv's fog is a thin one with the sun's disc in it: its fronts stand in the sky's shade under the veil while
        // the ground before them takes the sun through it, so the veil closes most of the clear day's gap (fronts .60 of
        // the ground there), not all of it: .848, since the finishes keep their own reflectance (the light ones were lifted
        // over it by the curve's pivot, `town/material`) and the ground under the fog is 4 % paler; .82 below that.
        band(m.frontSeen, .82, 1.15, 'fogged wall / neighbouring ground Y')
        continue
      }
      const colors = await page.evaluate(buildingColorChecks)
      console.log(`${name} colors`, JSON.stringify(colors))
      // Pairs of fronts (`buildingMasks`: a block's tone is its front's): a village's houses show a few px of front each.
      // (11: Rosh Pina's low sun, once its roofs took their own forms, Dec 2026: a gable end is the front wall up to its
      // ridge, an eaves roof sits lower, and a few neighbours' fronts no longer meet over the 3 px each pair needs.)
      assert.ok(m.n.bare >= 100 && m.n.front >= 150 && m.pairs >= 11, 'need visible ground and contacting facades')
      if (time === '1200' && !weather) {
        for (const pane of colors.glass) band(pane.ratio, 1, 1.8, 'glass / corresponding shaded wall')
        assert.ok(colors.light.walls >= 20, 'measure the light on shaded walls')
        for (const ratio of colors.light.ratio) band(ratio, ...WALL_LIGHT, 'wall light / ground light, B/R, over the expected sky and bounce')
        assert.ok(colors.light.skyOnly > WALL_LIGHT[1], 'the band must refuse a wall lit by the sky alone')
        // The ground-relative lows (×~.88, Nov 2026): the ground under a town is now lived-on land, dustier and paler than the
        // open hillside these bands were first measured on.
        // .55: the town's walls take the air of the ground they are painted standing on (Dec 2026), not the veil of their
        // map distance, which lifted a shaded front toward the air's light (Rosh Pina .564, its fronts' air a third of it).
        band(m.front, .55, .94, 'shaded wall/ground')
        assert.ok(m.n.roof >= 80, 'flat caps should resolve including beside clay roofs')
        // .70: Rosh Pina's caps .721 once the walls and roofs took their ground's air (Dec 2026), the veil off them.
        band(m.roof, .70, 1.50, 'flat roof/ground')
        // Tiberias: 1.645 while the "פני הים" label kept one block of the front row off the picture, 1.664 with the block drawn
        // (its shaded front joins the fronts' median; no other wall's pixel changed).
        // Jerusalem 1.697 once its walls took their ground's air (Dec 2026): the veil no longer closes the cap and the front.
        // 1.95: the caps no longer held at 1.3 of the lit wall (Dec 2026, owner: the town read as mush): a pale slab under
        // the noon sun takes the whole beam the shaded front takes none of (Jerusalem 1.83, Tiberias 1.76, Shadmot 1.86).
        band(m.roof / m.front, 1.17, 1.95, 'flat roof/front')
        // Where the town shows one (`buildingMasks`: a body shows one return, by its own turn; Haifa's noon shows none).
        if (m.returnBodies.sun) band(m.sun, .69, 1.12, 'sunward return/ground')
        // Jerusalem: .248 since its icons read as themselves (Dec 2026): the Chords Bridge's white pylon and the Wall's warm lit
        // stone stand apart from the blocks on purpose (owner); every other place is unchanged.
        // Rosh Pina .28 (from .226) once its walls took their ground's air (Dec 2026): the veil of its far rows had pressed
        // its plasters together; a hill village's whitewash, cream and sand stand that far apart in the noon shade.
        band(m.spread, .11, .29, 'all-neighbour spread')
        // Tel Aviv's brightest roof pixel kept its own light (.353 to .358, one sRGB level) while the clouds at the horizon
        // beside it darkened (.319 to .305): 1.11 to 1.17 of the horizon.
        assert.ok(m.peak <= 1.18, `built pixel at ${m.peakAt} exceeds 1.18 of frame horizon Y`)
        // The measure counts the roof line's step to the sky behind it: Tiberias's horizon clouds are a tenth brighter, with the
        // walls as they were (.0270 to .0280), so its room alone was 1.36 (the rest 1.34).
        // 1.5 (Dec 2026, owner: "the houses still look really blurry"): the town's soften pass is gone, whitewash is white
        // beside the warm ground and the caps stand over the walls, so a body's edges, faces and windows step as a sharp
        // photograph's do (Tiberias 1.44, Haifa 1.31, Jerusalem 1.33 of the pre-stage-7 stills; 83dec4b's were 1.15–1.2).
        assert.ok(m.highpass <= 1.5 * preStage7FineRms[place], '1 px high-pass RMS exceeds the relief limit')
        if (place === 'rosh-pina') {
          assert.ok(m.n.tile >= 100, 'clay planes should resolve')
          band(m.tile, .56, .85, 'clay roof/ground')
          // The reddest tile as a reflectance: its red over the light the ground's red shows (the ground's red over its own
          // reflectance), on the most a 30° roof plane can take over the ground (turned square to the sun, its beam alone),
          // four sRGB levels off for the raster. Fired clay reflects at most about half the red. (The sky's red 26° up was the
          // bound while the tiles were the receivers' brown clay; the real hand's terracotta, Dec 2026, is the red-orange of
          // Israeli tiles, and a lit tile plane is redder than a clear sky's red there, as in a photograph.) .19 at noon.
          const byte = Math.round(m.tileRed * m.horizonRed) - 4, sun = colors.sunAlt * Math.PI / 180
          const red = byte / 255 <= .04045 ? byte / 3294.6 : ((byte / 255 + .055) / 1.055) ** 2.4
          const plane = Math.sin(Math.min(Math.PI / 2, sun + Math.PI / 6)) / Math.sin(sun)
          const clay = red / m.groundRed * colors.groundRho[0] / plane
          assert.ok(clay <= .5, `tile red ${clay.toFixed(3)} exceeds fired clay's reflectance`)
        }
      }
      if (weather === 'overcast') {
        // The fronts are measured on their plaster now, their finish divided out (`buildingRasterMasks`); the cap is its
        // roof's own and keeps it. 1.07 against the finished fronts is 1.15 against their plaster (the town's median finish
        // about 1.07), so the top moves with them, to 1.25: still under the light, as the hand holds its caps (`capTone`): a
        // flat roof under an overcast sees the whole sky, a wall half of it and the dim ground, about half the roof's light.
        band(m.roof / m.front, .97, 1.25, 'overcast cap/facade')
        // A body shows one return, its side its own turn (`town/facets`): at Haifa the sun's side is the one its bodies hardly
        // show (a few one-px slivers), so the two sides' light is compared where the real hand takes each return's tone.
        if (m.returnBodies.sun >= 3 && m.returnBodies.side >= 3) assert.ok(Math.abs(m.sun - m.side) < .08, 'overcast returns should have similar radiance')
        assert.ok(colors.returnsApart / m.ground < .08, `overcast returns should have similar radiance (${(colors.returnsApart / m.ground).toFixed(3)} apart)`)
        assert.ok(m.n.cooling >= 4 && m.n.chimney >= 4, 'both industrial silhouettes need samples')
        band(m.chimney, .16, .64, 'chimney/horizon')
        // .253 since the place's towers take the air of the ground they stand on (Dec 2026): the veil lifted it .03.
        band(m.cooling, .24, .60, 'cooling tower/horizon')
      }
      if (time !== '1200') {
        rasterBand(m.frontYRange, .6, 1.3, 'twilight wall/ground Y')
        rasterBand(m.frontBRRange, .8, 1.25, 'twilight wall/ground B/R')
        if (place === 'haifa' || place === 'tel-aviv') assert.ok(colors.glass.length > 0, 'measure twilight panes')
        for (const pane of colors.glass) {
          band(pane.frontRatio, .75, 1.001, 'twilight glass / corresponding front wall')
          // Against the light on its own wall (`buildingColorChecks`), not a fixed red: the twilight's own light is warm now
          // (the dome's mean B/R about 1 at sunrise, where it was 1.33), and walls and ground take it alike. A pane facing the
          // eye mirrors the low sky behind it, the hand's pink band at dawn, over a room the dome lights: .79-.88 of its wall's
          // B/R at sunrise, .97-1.07 at sunset. A lamp's warm light (B/R a third of the twilight's or less) stands far below.
          assert.ok(pane.paneBR >= .75 * pane.wallBR, `no red panes in the twilight skyline (B/R ${(pane.paneBR / pane.wallBR).toFixed(3)} of its wall's light)`)
        }
      }
      if (place === 'haifa') {
        assert.ok(m.n.dome >= 14, 'gilded curved surface should resolve')
        // Twilight gold on the shrine: 21 pixels near byte 77, where one sRGB level is .003 of linear chroma (.0438 to .0479).
        band(m.chroma, time === '1200' ? .09 : .04, .20, 'gold chroma')
        if (time !== '1200') {
          // 1.95: the paler lived-on ground under the town (Nov 2026). 1.9: at 16:30 the ground takes the haze's warm dusk light
          // (Dec 2026), 2.5 times what it took; the gold mirrors the same low sky and rose 2.3 times (1.94 of the ground).
          band(m.dome, 1.9, 3.1, 'gold/ground')
          // .246 at dawn once the walls took their ground's air (Dec 2026): less veil over the plasters' own differences.
          band(m.spread, .10, .25, 'twilight neighbour spread')
        }
      }
    } catch (error) {
      failures.push(`${name} ${error.message}`)
    } finally {
      await context.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}

assert.ok(canopy && water, 'same-run comparisons must exercise canopy and water')
assert.deepEqual(failures, [])

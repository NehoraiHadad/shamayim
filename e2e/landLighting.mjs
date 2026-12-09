// Targeted rendered regressions for Stage 7, using the real scene harness and unchanged approved stills.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { CASES } from './cases.mjs'
import { caseName, CLIP, launch, loadScene, openPage, root, sceneUrl, startServer } from './harness.mjs'
import { receiverPixels } from './landReceiver.mjs'

const capture = process.argv.find((arg) => arg.startsWith('--capture='))?.slice('--capture='.length)
const cases = CASES.filter((c) => /-(0620|1200|1630)$/.test(caseName(c)) || caseName(c) === 'tiberias-1200-snow')
const texturePatches = { tiberias: [238, 375, 350, 417], jerusalem: [92, 404, 148, 420], 'ramon-crater': [87, 391, 143, 420] }
// Horizon-strip medians measured on bea595f8, before the cloud-colour changes.
// A reference entry takes its independent baseline from the checked-in still.
const APPROVED_STILL = Symbol('approved still')
const baseSky = {
  'tel-aviv-1200': .570, 'jerusalem-1200': .570, 'rosh-pina-1200': .572,
  'haifa-1200': .563, 'ramon-crater-1200': .554,
  // Measured on ef86dd1. The twilight sky was repainted on purpose in 73d6775 (2083129): under broken cloud it keeps its
  // blue, and the clouds are lit by the Earth's shadow geometry, so the horizon strip at 06:20 and 16:30 is brighter
  // (e.g. Tel Aviv 16:30 .178 -> .260). Each value equals the approved still's.
  'tel-aviv-0620': .3216, 'rosh-pina-0620': .3414, 'ein-gedi-0620': .3531, 'jerusalem-0620': .3496, 'haifa-0620': .3120,
  'ramon-crater-1630': .3482, 'tel-aviv-1630': .2601,
  'haifa-1630': APPROVED_STILL,
  'ein-gedi-1200': APPROVED_STILL, 'ein-gedi-1630': APPROVED_STILL, 'ramon-crater-0620': APPROVED_STILL,
  'rosh-pina-1630': APPROVED_STILL, 'shadmot-mehola-0620': APPROVED_STILL, 'shadmot-mehola-1200': APPROVED_STILL,
  'shadmot-mehola-1630': APPROVED_STILL, 'tiberias-0620': APPROVED_STILL,
  // Tiberias's strip stands high, over the Galilee: the soft cover of real's cloud bodies there (.489 in the approved still).
  // The 16:30 pair measured on ef86dd1, after 73d6775's twilight sky (above): .157 -> .2419 and .1705 -> .2559.
  'tiberias-1200': .520, 'tiberias-1630': .2419, 'jerusalem-1630': .2559,
  // Measured on 676d6cd3: the thick deck's base carries its own light since the clouds slice (.0970 in the approved still).
  'tiberias-1200-snow': .0991,
}
const failures = []
const server = await startServer()
const browser = await launch()

try {
  if (capture) fs.mkdirSync(capture, { recursive: true })
  for (const c of cases) {
    const name = caseName(c)
    const { context, page } = await openPage(browser, server.url)
    try {
      assert.ok(Object.hasOwn(baseSky, name), `missing horizon baseline for ${name}`)
      await loadScene(page, sceneUrl(server.url, c))
      const actual = await page.screenshot({ clip: CLIP, animations: 'disabled' })
      if (capture) fs.writeFileSync(path.join(capture, name + '.png'), actual)
      const ref = fs.readFileSync(path.join(root, 'e2e/__pixels__', name + '.png'))
      const result = await page.evaluate(async ({ images, patch, snow }) => {
        const { groundAt } = await import('/src/world/sceneLight.ts')
        const { near, far, back } = window.__world.terrain
        const crest = (x) => groundAt(near.points, x) + 300
        const skyline = (x) => 300 + Math.min(...[near, far, back].filter((p) => p?.points.length).map((p) => groundAt(p.points, x)))
        const lin = (byte) => {
          const v = byte / 255
          return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
        }
        const q = (values, p) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * p)]
        return Promise.all(images.map(async (base64) => {
          const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
          const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
          const ctx = new OffscreenCanvas(image.width, image.height).getContext('2d')
          ctx.drawImage(image, 0, 0)
          const { data, width, height } = ctx.getImageData(0, 0, image.width, image.height)
          const Y = (x, y) => {
            const i = (y * width + x) * 4
            return 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2])
          }
          const land = [], sky = [], texture = [], snowNear = [], snowFar = []
          for (let x = 0; x < width; x++) {
            const edge = Math.round(skyline(x))
            for (let y = edge + 2; y < height; y++) land.push(Y(x, y))
            for (let y = edge - 14; y < edge - 3; y++) if (y >= 0) sky.push(Y(x, y))
            if (snow && x >= 41 && x < 71) {
              const ridge = Math.round(crest(x))
              for (let d = 3; d <= 6; d++) { snowNear.push(Y(x, ridge + d)); snowFar.push(Y(x, ridge - d)) }
            }
          }
          if (patch) for (let x = patch[0]; x < patch[2]; x++) for (let y = patch[1]; y < patch[3]; y++) {
            const neighbours = (Y(x - 5, y) + Y(x + 5, y) + Y(x, y - 5) + Y(x, y + 5)) / 4
            if (neighbours > 0) texture.push(Math.abs(Y(x, y) - neighbours) / neighbours)
          }
          const skyY = q(sky, 0.5)
          return { skyY, ratio: q(land, 0.5) / skyY, spread: [q(land, 0.1), q(land, 0.5), q(land, 0.9)],
            texture: q(texture, 0.5), snowPair: snow ? [q(snowNear, 0.5), q(snowFar, 0.5)] : undefined }
        }))
      }, { images: [actual, ref].map((image) => image.toString('base64')),
        patch: name.endsWith('-1200') ? texturePatches[c.place] : undefined, snow: c.weather === 'snow' })
      const [a, b] = result
      console.log(name, JSON.stringify(a), 'reference', JSON.stringify(b))
      const baseline = baseSky[name] === APPROVED_STILL ? b.skyY : baseSky[name]
      const tolerance = 0.02
      assert.ok(Math.abs(a.skyY / baseline - 1) <= tolerance, 'horizon luminance outside cloud review tolerance')
      if (name.endsWith('-0620') || name.endsWith('-1630')) {
        assert.ok(a.ratio / b.ratio >= 0.75 && a.ratio / b.ratio <= 1.25, 'twilight ratio outside 25% of the reference')
      } else if (name.endsWith('-1200')) {
        // The floor allows for the relief the light reads (planeLight LIGHT_RELIEF, 900e6a4/ad90b8e). Raising the across
        // slope by 2.6 lowers a hillside's mean n_z: Lambertian land seen along the slope dims by that factor when the sun
        // is high. At the steepest baseline median slope (9°) that is cos(atan(2.6·tan 9°)) / cos 9° ≈ 0.94, so the old
        // 0.22 floor becomes 0.21. The stills measured this: the hill places dimmed 4–7 % at noon (Rosh Pina's modelled
        // land above LAND_FOOT .236 -> .217, its whole frame .2285 -> .2152), while flat Tel Aviv and Jerusalem held.
        // The near strip is not the cause: its ratio sits close to the modelled land's.
        assert.ok(a.ratio >= 0.21 && a.ratio <= 0.40, 'noon ratio outside the land target')
      }
      if (a.texture !== undefined && c.place !== 'jerusalem') assert.ok(a.texture / b.texture >= 0.72 && a.texture / b.texture <= 1.33, 'foreground texture outside reference band')
      if (a.snowPair) assert.ok(Math.abs(a.snowPair[0] - a.snowPair[1]) > 0.035, 'snowy planes have no visible separation')
    } catch (error) {
      failures.push(name + ' ' + error.message)
    } finally {
      await context.close()
    }
  }
  const { page, context } = await openPage(browser, server.url)
  try {
    await page.goto(server.url + '/scene.html')
    await receiverPixels(page)
    await receiverPixels(page, 2)
  } catch (error) {
    failures.push(error.message)
  } finally {
    await context.close()
  }
} finally {
  await browser.close()
  await server.close()
}
assert.deepEqual(failures, [])

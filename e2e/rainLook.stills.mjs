// Prototype stills for docs/design/RAIN-OVER-LAND.md: the app's scene per rain look (`?rainLook=`), with synthetic radar.
// usage: node e2e/rainLook.stills.mjs <out-dir> [HH:MM]
import fs from 'node:fs'
import path from 'node:path'
import { openAppPage } from './appPage.mjs'
import { DEFAULT_DAY, launch, root, startServer } from './harness.mjs'
import { STILL_OPTIONS, waitForSky } from './skyShown.mjs'

const [outDir, time = '11:00'] = process.argv.slice(2)
if (!outDir) { console.log('usage: node e2e/rainLook.stills.mjs <out-dir> [HH:MM]'); process.exit(2) }
const CASES = [
  // Raining on us: heavy rain over the place.
  { name: 'jerusalem-here', id: 'jerusalem', rain: 'here', wx: 'cloud:100,wind:25,gust:40,dir:270,hum:95' },
  // Rain over there: a shower 10 km to the south-west, dry here, under broken cloud.
  { name: 'jerusalem-there', id: 'jerusalem', rain: '225:10:6:3,150:22:8:2', wx: 'cloud:70,wind:20,dir:270,rain:0,code:3' },
  { name: 'shadmot-here', id: 'shadmot-mehola', rain: 'here', wx: 'cloud:100,wind:25,gust:40,dir:270,hum:95' },
]
fs.mkdirSync(path.resolve(root, outDir), { recursive: true })
// A linked node_modules (a worktree) stays readable: fonts are served from its real path.
const server = await startServer(root, { server: { fs: { allow: [root, fs.realpathSync(path.join(root, 'node_modules'))] } } })
const browser = await launch()
try {
  for (const c of CASES) {
    for (const look of ['a', 'b', 'c']) {
      const app = await openAppPage(browser, server.url, { id: c.id, at: `${DEFAULT_DAY}T${time}`, dpr: 2, wx: c.wx })
      try {
        await app.page.goto(`${server.url}/?${new URLSearchParams({ wx: c.wx, rain: c.rain, rainLook: look })}`)
        const stable = await waitForSky(app.page)
        await app.page.waitForTimeout(1500)
        const box = await app.page.locator('figure[data-canvas]').boundingBox()
        const top = Math.max(0, box.y - 200)
        const shot = await app.page.screenshot({ ...STILL_OPTIONS, clip: { x: 0, y: top, width: 375, height: box.y + box.height - top } })
        fs.writeFileSync(path.resolve(root, outDir, `${c.name}-${look}.png`), shot)
        console.log(`${stable ? 'ok  ' : 'unstable'} ${c.name}-${look}${app.errors.length ? ' errors: ' + app.errors.join(' | ') : ''}`)
      } finally { await app.context.close() }
    }
  }
} finally {
  await browser.close()
  await server.close()
}

// Load and interaction of the whole app on production builds, compared: cold loads (a fresh profile each) and warm ones
// (the service worker's and storage's), CPU x4, on a shaped link (`appReplay.mjs`, 150 ms and 1.6 Mbit/s: Lighthouse's
// slow 4G), at a phone's viewport. Builds take turns run by run, so a busy machine falls on all of them.
//   VITE_WEATHER_API_BASE=/ npx vite build                      (the build must ask its own origin, as production's does)
//   node e2e/app.load.mjs --record                              (once: keeps the live answers in test-results/replay)
//   node e2e/app.load.mjs --builds=before:/path/dist,after:dist --runs=7 [--rate=4] [--rtt=150] [--kbps=1638] [--no-inp]
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { root } from './harness.mjs'
import { APP_HOST, startReplay } from './appReplay.mjs'

const { chromium } = createRequire(import.meta.url)('playwright')
const args = process.argv.slice(2)
const arg = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const record = args.includes('--record')
const builds = arg('builds', 'dist:dist').split(',').map((b) => { const [name, dir] = b.split(':'); return { name, dir: path.resolve(root, dir) } })
const runs = record ? 1 : Number(arg('runs', 5))
const rate = Number(arg('rate', 4))
/** `--profile=<path>`: writes the loads' CPU profiles there (use a build with `--minify false`, `--runs=1`). */
const profile = arg('profile')
const [rttMs, kbps] = record ? [0, 0] : [Number(arg('rtt', 150)), Number(arg('kbps', 1638))]
const CLOCK = path.join(root, 'test-results/replay/clock.txt')
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const median = (list) => { const s = list.filter(Number.isFinite).sort((a, b) => a - b); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : NaN }

/** In the page before anything of the app: the paint, shift, long-task and event timings, and when the screen's parts show. */
function observe(at) {
  const RealDate = Date, offset = at - RealDate.now()
  class Shifted extends RealDate {
    constructor(...a) { super(...(a.length ? a : [Shifted.now()])) }
    static now() { return RealDate.now() + offset }
  }
  globalThis.Date = Shifted
  const m = globalThis.__m = { cls: 0, long: [], events: [] }
  const watch = (type, fn, extra = {}) => new PerformanceObserver((list) => list.getEntries().forEach(fn)).observe({ type, buffered: true, ...extra })
  watch('paint', (e) => { if (e.name === 'first-contentful-paint') m.fcp = e.startTime })
  watch('largest-contentful-paint', (e) => { m.lcp = e.startTime; m.lcpEl = e.element?.className || e.element?.tagName })
  watch('layout-shift', (e) => { if (!e.hadRecentInput) { m.cls += e.value; (m.shifts ??= []).push([Math.round(e.startTime), +e.value.toFixed(4), ...e.sources.map((s) => `${(s.node?.className?.baseVal ?? s.node?.className) || s.node?.nodeName} ${Math.round(s.previousRect.y)}>${Math.round(s.currentRect.y)} h${Math.round(s.previousRect.height)}>${Math.round(s.currentRect.height)}`)]) } })
  watch('longtask', (e) => m.long.push([e.startTime, e.duration]))
  watch('event', (e) => { if (e.interactionId) m.events.push([e.name, e.duration, e.startTime]) }, { durationThreshold: 16 })
  const look = () => {
    if (!m.numbers && document.querySelector('.lower')) m.numbers = performance.now()
    const s = globalThis.__sceneStats
    if (!m.scene && s?.steps['firstShown.sky'] && s.steps['firstShown.land']) m.scene = performance.now()
    // The place's own land is in the world (before it, the scene stands in its mist).
    if (!m.land && globalThis.__world?.flightTerrain) m.land = performance.now()
    if (!m.numbers || !m.scene || !m.land) requestAnimationFrame(look)
  }
  requestAnimationFrame(look)
}

async function visit(page, replay, settleMs) {
  const from = replay.log.length
  await page.goto(`https://${APP_HOST}/`, { waitUntil: 'commit' })
  await page.waitForFunction(() => globalThis.__m?.scene, null, { timeout: 90_000 }).catch(() => console.error('  no scene'))
  await sleep(settleMs)
  const m = await page.evaluate(() => ({ ...globalThis.__m, steps: Object.fromEntries(Object.entries(globalThis.__sceneStats?.steps ?? {}).map(([k, v]) => [k, v.slice(0, 5)])),
    net: performance.getEntriesByType('resource').map((e) => [Math.round(e.startTime), Math.round(e.responseStart), Math.round(e.responseEnd), e.encodedBodySize, e.name.replace(/^https:\/\/(shamayim[^/]*)?/, '').slice(0, 70)]) }))
  const seen = replay.log.slice(from)
  const total = (test) => seen.filter((r) => test.test(r.url)).reduce((n, r) => n + r.bytes, 0) / 1000
  const blocked = (until) => m.long.filter(([t]) => t >= m.fcp && t < until).reduce((n, [, d]) => n + d - 50, 0)
  return { raw: m, FCP: m.fcp, LCP: m.lcp, numbers: m.numbers, scene: m.scene, land: m.land, CLS: m.cls,
    'TBT to scene': blocked(m.scene), 'TBT all': blocked(Infinity), 'longest task': Math.max(0, ...m.long.map(([, d]) => d)),
    requests: seen.length, 'kB all': total(/./), 'kB js': total(/\.js$/), 'kB /v1': total(/\/v1\//), 'kB /data': total(/nehoraihadad\.com\/data\//), 'kB other hosts': total(/^https:\/\/(?!shamayim\.neh)/) }
}

/** Clicks and scrubs, each one's worst event duration. */
async function interact(page) {
  const out = {}
  const measure = async (name, act, after) => {
    await page.evaluate(() => { globalThis.__m.events.length = 0 })
    await act()
    await sleep(1500)
    out[`INP ${name}`] = await page.evaluate(() => Math.max(0, ...globalThis.__m.events.map((e) => e[1])))
    await after?.()
    await sleep(700)
  }
  const click = (selector) => async () => {
    const target = page.locator(selector).first()
    await target.scrollIntoViewIfNeeded({ timeout: 5000 })
    await sleep(400)
    await target.click({ timeout: 8000 })
  }
  const close = async () => { await page.keyboard.press('Escape') }
  for (const [name, selector, after] of INTERACTIONS) {
    try { await measure(name, click(selector), after === 'close' ? close : undefined) } catch (error) { console.error(`  ${name}: ${String(error).split('\n')[0]}`) }
  }
  return out
}
const INTERACTIONS = JSON.parse(arg('interactions', 'null')) ?? [
  ['place picker', 'header button', 'close'],
  ['pick an hour', '[data-index="5"]'],
  ['next hour', '[data-index="7"]'],
  ['back to now', '[data-index="0"]'],
  ['rain map', '[data-overhead-entry]', 'close'],
  ['wear details', 'details summary'],
  ['a day', '[aria-controls]:not([aria-haspopup]) >> nth=2'],
  ['feedback', 'footer button', 'close'],
]

const results = new Map(builds.map((b) => [b.name, { cold: [], warm: [], inp: [] }]))
for (let run = 0; run < runs; run++) {
  // Every other round in reverse order.
  for (const build of run % 2 ? [...builds].reverse() : builds) {
    const replay = await startReplay(build.dir, { rttMs, kbps, record })
    if (record) fs.writeFileSync(CLOCK, String(Date.now()))
    const at = Number(fs.readFileSync(CLOCK, 'utf8'))
    const browser = await chromium.launch({ proxy: replay.proxy, args: ['--disable-gpu', '--force-color-profile=srgb', ...replay.args] })
    try {
      const context = await browser.newContext({ viewport: { width: 375, height: 812 }, deviceScaleFactor: 2.75, isMobile: true, hasTouch: true })
      await context.addInitScript(observe, at)
      const open = async () => {
        const page = await context.newPage()
        page.on('pageerror', (error) => console.error('  page error', String(error)))
        const cdp = await context.newCDPSession(page)
        await cdp.send('Emulation.setCPUThrottlingRate', { rate })
        return { page, cdp }
      }
      const cold = await open()
      if (profile) { await cold.cdp.send('Profiler.enable'); await cold.cdp.send('Profiler.start') }
      const first = await visit(cold.page, replay, record ? 25_000 : 8000)
      if (profile) fs.writeFileSync(`${profile}.${build.name}.cpuprofile`, JSON.stringify((await cold.cdp.send('Profiler.stop')).profile))
      await cold.cdp.send('HeapProfiler.collectGarbage').catch(() => {})
      first['JS heap MB'] = (await cold.cdp.send('Runtime.getHeapUsage')).usedSize / 1e6
      results.get(build.name).cold.push(first)
      if (!args.includes('--no-inp')) results.get(build.name).inp.push(await interact(cold.page))
      if (!args.includes('--no-warm')) {
        await cold.page.waitForFunction(() => navigator.serviceWorker.ready.then(() => true), null, { timeout: 60_000 }).catch(() => {})
        await sleep(kbps ? 6000 : 1000)
        await cold.page.close()
        const warm = await open()
        if (profile) { await warm.cdp.send('Profiler.enable'); await warm.cdp.send('Profiler.start') }
        results.get(build.name).warm.push(await visit(warm.page, replay, 5000))
        if (profile) fs.writeFileSync(`${profile}.${build.name}.warm.cpuprofile`, JSON.stringify((await warm.cdp.send('Profiler.stop')).profile))
      }
      if (args.includes('--raw')) {
        const { net, shifts, long, ...rest } = first.raw
        console.log(build.name, JSON.stringify(rest))
        console.log([...new Set(replay.log.map((r) => `${r.priority} ${r.url.replace(/^https:..[^/]*/, '').slice(0, 50)}`))].slice(0, 45).join('\n'))
        console.log(net.map((n) => n.join('\t')).join('\n'))
        console.log('shifts', JSON.stringify(shifts), '\nlong tasks', JSON.stringify(long.map((l) => l.map(Math.round))))
      }
      const { raw: _, ...line } = first
      console.log(`${run} ${build.name}`, Object.entries(line).map(([k, v]) => `${k} ${v < 10 ? v?.toFixed(2) : Math.round(v)}`).join(' · '))
      if (replay.missing.size) console.log('  not recorded:', [...replay.missing].map((u) => u.slice(0, 140)).join('\n    '))
      if (record) for (const r of replay.log) console.log(' ', r.status, r.bytes, r.url.slice(0, 150))
    } finally {
      await browser.close()
      replay.close()
    }
  }
}
for (const kind of ['cold', 'warm', 'inp']) {
  const keys = Object.keys(results.get(builds[0].name)[kind][0] ?? {}).filter((k) => k !== 'raw')
  if (!keys.length) continue
  console.log(`\n${kind} (median [min-max] of ${runs})`)
  for (const key of keys) {
    console.log(key.padEnd(18), builds.map((b) => {
      const list = results.get(b.name)[kind].map((r) => r[key]).filter(Number.isFinite)
      const f = (v) => (Math.abs(v) < 10 ? v.toFixed(3) : v.toFixed(0))
      return `${b.name} ${f(median(list))} [${f(Math.min(...list))}-${f(Math.max(...list))}]`.padEnd(34)
    }).join(''))
  }
}

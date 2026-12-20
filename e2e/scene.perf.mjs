// Performance of the canvas scene (docs/design/CANVAS-SCENE-PLAN.md §3, performance budget), in Chromium with the CPU
// throttled ×4 (CDP Emulation.setCPUThrottlingRate) at the reference phone's dpr (2.75): a cold load, 120 scrub frames
// across the day and, once a layer animates (C6–C8), 10 s of animation. Prints p50 / p95 per step and fails a gated
// step above 1.5 × its ceiling (`BUDGET`; the slack is for run-to-run noise).
// With the paint worker (the default where the browser has one) the main thread only asks for layers and lays the bitmaps
// it gets back: a step's time is the main thread's (asking, laying each arrival), and the wait for the worker is
// reported beside it (`firstShown`, `scrub.latency`). `--paint=main` keeps the painting on the main thread to compare.
// The animation (C6: the clouds drifting, lightning, shimmer) is measured on its own page with motion on, at a stormy
// hour (`thunder`: every cloud layer drifting and flashes in the raining banks); the cold load and the scrub frames on a
// page with reduced motion, so no loop races them.
// C8: the land not known yet, on its own pages with motion on: the cold world, model and first paint of the mist, its
// frames for 6 s (the bank drifting, the line forming), and the frames of the land's arrival (2.5 s from the start of its
// reveal: the land's layers fading up, the mist thinning, the crest drawn, the sky gliding).
// Each place's cold load runs `--cold=3` times in fresh pages (a cold step is gated on the loads' median); the animated
// frame is the sky's and the land's ticks of one animation frame summed. A fixed piece of JavaScript is timed before each
// measured block (`calibration`, printed) and the load average sampled: on a busy machine (load above its cores) the overs
// are printed as inconclusive and do not fail the run unless `--strict`; a functional problem of the app's living-land
// mount (`land.perf.mjs`, on the production build unless `--app-dev`) always fails it.
// Method, budgets and their reasons: docs/design/qa/canvas/perf.md.
//   npm run test:perf [-- --place=haifa] [-- --rate=4] [-- --gpu] [-- --paint=main] [-- --no-land] [-- --style=drawn]
//     [-- --cold=3] [-- --no-app-land] [-- --app-dev] [-- --strict]
import { launch, loadScene, openPage, root, sceneUrl, startPreview, startServer } from './harness.mjs'
import { runAppLandPerf } from './land.perf.mjs'
import { measurePaintJobs } from './scenePerfJobs.mjs'
import os from 'node:os'

const args = process.argv.slice(2)
const arg = (name, fallback) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? fallback
const places = arg('place', 'haifa,tel-aviv,shadmot-mehola').split(',')
const rate = Number(arg('rate', 4))
const paintMain = arg('paint', 'worker') === 'main'
/** The scene's hand (`drawn`); empty: the real one. */
const style = arg('style', '')
const DPR = 2.75
const SLACK = 1.5
/** The idle time between the frames of the idle scrub (ms): a slow drag's or the keyboard's pace. */
const IDLE_GAP_MS = Number(arg('idle-gap', 150))
/** Cold loads per place (each in a fresh page): a cold step is one sample a load, so it is gated on their median. */
const coldRuns = Math.max(1, Number(arg('cold', 3)))
/** The app's living-land mount on the production build (`vite build` + preview); `--app-dev`: on the dev server, as before
 *  (its first paint then holds Vite's transform of every module, seconds at ×4, which no user sees). */
const appDev = args.includes('--app-dev')

/**
 * Budgets (ms; memory MB). `target` is the plan's §3 figure for the reference phone (CPU ×4 here); `ceiling` is the gate:
 * a step fails above `ceiling` × SLACK. Where the scene costs more than its target today the ceiling is today's measured
 * cost, so the gate catches a regression while the gap to the target stays printed (`above target`); a step without a
 * ceiling is reported only. Each figure's reason: docs/design/qa/canvas/perf.md, "Budgets (2026-12-18)".
 */
const BUDGET = {
  // The cold world holds the place's static parts (terrain, towns, life schedules): reported, as since C0.
  worldCold: { target: 15 },
  // One per place and box: the planes' vegetation, the near strip, the outside shape, the cloud sheets' grids.
  modelCold: { target: 10, ceiling: 400 },
  // The main thread's share of the first paint with the worker (asking, laying the arrivals).
  firstPaint: { target: 60, ceiling: 60 },
  // Until every layer shows (the worker's wait included): reported.
  firstShown: { target: 60 },
  // A 2D canvas defers raster to the first blit, so a cold slice holds at least one layer's whole raster: reported.
  'slice.land': { target: 8 },
  'slice.sky': { target: 8 },
  // A scrub frame on the land: its light canvases only (with the worker: laying what arrived; its p95 is the frames where
  // a plane's light arrives and its receivers are blended again).
  'scrub.land': { target: 10, ceiling: 28 },
  'scrub.sky': { target: 10, ceiling: 10 },
  // The minute's world (its static parts memoised): reported.
  'scrub.world': { target: 10 },
  // From a scrub frame's ask until its light shows (the worker's wait): reported; 33 ms (two frames at 60 Hz) a proposal.
  'scrub.latency': { target: 33 },
  'scrub.model': { target: 10, ceiling: 100 },
  // An animated frame (the sky's and the land's loops in one frame), at 30 fps.
  anim: { target: 4, ceiling: 7 },
  loading: { target: 4, ceiling: 5 },
  arrive: { target: 4, ceiling: 7 },
  memory: { target: 48, ceiling: 48 },
}

/**
 * A machine is busy when its 1-minute load average is above its core count (sampled at every calibration): its wall-clock
 * steps then measure the other jobs as much as the scene (on a 4-core container at load 16–24 the same tree read 2–3×
 * its quiet figures while the calibration moved only 1.0–1.5×). A busy run's overs are printed as inconclusive and do not
 * fail it, unless `--strict`.
 */
const strict = args.includes('--strict')
const loads = []
const sampleLoad = () => loads.push(os.loadavg()[0] / os.cpus().length)

/** The steps sampled once a cold load. */
const COLD_STEPS = new Set(['worldCold', 'modelCold', 'firstPaint', 'firstShown'])

const q = (list, p) => {
  const sorted = [...list].sort((a, b) => a - b)
  return sorted.length ? sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))] : NaN
}

/**
 * A fixed piece of plain JavaScript timed in a throttled page (best of 5), to tell a busy machine from a slow scene: the
 * steps below are only comparable between runs whose calibration agrees (a shared runner or other jobs on the machine
 * can slow a run by 1.5–3×).
 */
async function calibrate(page) {
  sampleLoad()
  return page.evaluate(() => {
    let best = Infinity, sink = 0
    for (let k = 0; k < 5; k++) {
      const t = performance.now()
      for (let i = 0; i < 2e6; i++) sink += Math.sqrt(i) * Math.sin(i)
      best = Math.min(best, performance.now() - t)
    }
    return sink === 1 ? -1 : best
  })
}
const calibrations = []
const failures = []
/** Functional problems (not timings): they fail a run on any machine. */
const broken = []

let place = ''
/** Prints a step's p50 / p95 and gates it: a cold step (one sample a load) on the loads' median, a frame step on its p95. */
function report(step, list, note = '') {
  const budget = BUDGET[step]
  const p50 = q(list, 0.5), p95 = q(list, 0.95)
  const cold = COLD_STEPS.has(step), gated = cold ? p50 : p95
  const limit = budget.ceiling && budget.ceiling * SLACK
  const over = limit && gated > limit
  if (over) failures.push(`${place} ${step} ${cold ? 'p50' : 'p95'} ${gated.toFixed(1)} ms > ${limit.toFixed(1)}`)
  const above = !over && gated > budget.target ? '  above target' : ''
  const gate = budget.ceiling ? `ceiling ${budget.ceiling}, gate ${cold ? 'p50' : 'p95'} ≤ ${limit.toFixed(0)}` : 'reported only'
  console.log(`  ${step.padEnd(12)} p50 ${p50.toFixed(2).padStart(7)}  p95 ${p95.toFixed(2).padStart(7)} ms  (n ${String(list.length).padStart(3)}, `
    + `target ${budget.target}, ${gate}${note ? `; ${note}` : ''})${over ? '  OVER' : above}`)
}

/**
 * The animated frames over `seconds`: the sky's and the land's loops tick in the same animation frame, one after the
 * other on the main thread, so a frame's cost is the sum of the ticks that run back to back (a tick starting within 1 ms
 * of the previous one's end). Summing the two loops' p95s instead (as before Dec 2026) adds spikes that never share a frame.
 */
async function animFrames(page, seconds) {
  await page.evaluate(() => {
    const stats = window.__sceneStats, record = stats.record
    stats.steps['anim.sky'] = []
    stats.steps['anim.land'] = []
    window.__animTicks = []
    stats.record = (step, ms) => {
      if (step.startsWith('anim.')) window.__animTicks.push([performance.now(), ms])
      return record(step, ms)
    }
  })
  await page.waitForTimeout(seconds * 1000)
  const { sky, land, ticks } = await page.evaluate(() => ({ sky: window.__sceneStats.steps['anim.sky'] ?? [],
    land: window.__sceneStats.steps['anim.land'] ?? [], ticks: window.__animTicks }))
  const frames = []
  let end = -Infinity
  for (const [at, ms] of ticks) {
    if (at - ms - end < 1 && frames.length) frames[frames.length - 1] += ms
    else frames.push(ms)
    end = at
  }
  return { sky, land, frames }
}

const server = await startServer()
const gpu = args.includes('--gpu')
const browser = await launch({ gpu })
try {
  // Warm Vite's module graph so the first measured load is the scene's, not the server's.
  const warm = await openPage(browser, server.url, 1)
  await loadScene(warm.page, sceneUrl(server.url, { place: 'haifa', at: '2026-11-17T12:00' }))
  await warm.context.close()
  for (place of places) {
    const url = sceneUrl(server.url, { place, at: '2026-11-17T06:00', style }) + (paintMain ? '&paint=main' : '')
    // The cold load `coldRuns` times, each in a fresh page (its own isolate: no JIT, no caches kept); the scrub and the
    // rest run on the last one.
    const colds = []
    let context, page
    for (let run = 0; run < coldRuns; run++) {
      if (context) await context.close()
      ;({ context, page } = await openPage(browser, server.url, DPR))
      const cdp = await context.newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate })
      await loadScene(page, url, 180000)
      colds.push(await page.evaluate(() => {
        const s = window.__sceneStats
        return {
          steps: JSON.parse(JSON.stringify(s.steps)), memory: Object.values(s.memory).reduce((a, b) => a + b, 0),
          workerCold: { sky: [...(s.steps['worker.sky'] ?? [])], land: [...(s.steps['worker.land'] ?? [])] },
        }
      }))
    }
    // The machine's load, timed in the last cold page before its scrub (and again before each animation below).
    const calibration = await calibrate(page)
    calibrations.push(calibration)
    const cold = colds.at(-1)
    const coldOf = (step) => colds.map((c) => c.steps[step]?.[0]).filter((v) => v !== undefined)
    const offThread = await page.evaluate(() => window.__scene.offThread)
    // A scrub frame: the synchronous frame (world, model, paint or ask, composite) and, with the worker, the main thread's
    // time laying what arrived before the next frame.
    const { frames: scrub, latency, workerMs } = await page.evaluate(async () => {
      const steps = window.__sceneStats.steps
      const since = (name, from) => (steps[name] ?? []).slice(from).reduce((a, b) => a + b, 0)
      const scrubAt = (i) => {
        const minutes = 6 * 60 + i * 6
        return `2026-11-17T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
      }
      const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()))
      const workerStart = ['sky', 'land'].map((name) => steps[`worker.${name}`]?.length ?? 0)
      // Warm the scrub path before collecting frame and worker timings.
      for (let i = -9; i <= 0; i++) {
        window.__scene.scrub(scrubAt(i))
        await nextFrame()
      }
      await window.__scene.settled()
      const workerEnd = ['sky', 'land'].map((name) => steps[`worker.${name}`]?.length ?? 0)
      const frames = []
      const latency0 = steps['latency.land']?.length ?? 0
      for (let i = 1; i <= 120; i++) {
        const n = { land: steps['arrive.land']?.length ?? 0, sky: steps['arrive.sky']?.length ?? 0 }
        const frame = window.__scene.scrub(scrubAt(i))
        await nextFrame()
        frames.push({ ...frame, land: frame.land + since('arrive.land', n.land), sky: frame.sky + since('arrive.sky', n.sky),
          landArrivals: (steps['arrive.land']?.length ?? 0) - n.land })
      }
      await window.__scene.settled()
      const workerMs = ['sky', 'land'].map((name, i) => {
        const list = steps[`worker.${name}`] ?? []
        return [name, [...list.slice(0, workerStart[i]), ...list.slice(workerEnd[i])]]
      })
      return { frames, latency: (steps['latency.land'] ?? []).slice(latency0), workerMs }
    })
    // The scrub with the page idle between frames (a slow drag, the keyboard's steps): the same frames with the idle
    // prefetch off and on (`WorldPrefetch`: the next positions' worlds built and their clouds run while idle), in
    // alternating rounds of 20 at distinct minutes, 6 min a step and `IDLE_GAP_MS` between frames.
    const idleScrub = await page.evaluate(async (gap) => {
      const scrubAt = (offset, i) => {
        const minutes = 6 * 60 + offset + i * 6
        return `2026-11-17T${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
      }
      const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()))
      const rows = { off: { world: [], model: [] }, on: { world: [], model: [] } }
      let stats = null
      for (const [round, on] of [[1, false], [2, true], [3, false], [4, true]]) {
        window.__scene.prefetch(on)
        for (let i = 0; i < 20; i++) {
          const frame = window.__scene.scrub(scrubAt(round, (round - 1) * 20 + i))
          await nextFrame()
          await new Promise((r) => setTimeout(r, gap))
          rows[on ? 'on' : 'off'].world.push(frame.world)
          rows[on ? 'on' : 'off'].model.push(frame.model)
        }
        await window.__scene.settled()
        stats = window.__scene.prefetch(false)
      }
      return { rows, stats }
    }, IDLE_GAP_MS)
    if (offThread) {
      const peak = Math.max(...scrub.map(f => f.landArrivals))
      const shown = scrub.filter(f => f.landArrivals > 0).length
      console.log(`${place} land arrivals in ${shown}/${scrub.length} scrub frames (max ${peak}/frame)`)
    }
    const memoryAfter = await page.evaluate(() => window.__sceneStats.memory)
    const layerMs = await page.evaluate(() => Object.entries(window.__sceneStats.layers)
      .map(([id, l]) => `${id} ${l.lastMs.toFixed(1)}`).join(', '))
    // The scrub's worker timings past the cold paint (main's warm-up frames are already left out of `workerMs`).
    const workerScrubMs = workerMs.map(([name, list]) => [name, list.slice(cold.workerCold[name].length)])
    const firstPaint = colds.map((c) => (c.steps['firstPaint.sky']?.[0] ?? 0) + (c.steps['firstPaint.land']?.[0] ?? 0))
    // The two surfaces' workers paint side by side: every layer shows when the later one is done.
    const firstShown = offThread
      ? colds.map((c) => Math.max(c.steps['firstShown.sky']?.[0] ?? 0, c.steps['firstShown.land']?.[0] ?? 0)) : firstPaint
    const repainted = [...new Set(scrub.flatMap((f) => f.painted))].sort()
    const rows = {
      worldCold: coldOf('worldCold'),
      modelCold: coldOf('modelCold'),
      firstPaint,
      firstShown,
      'slice.land': colds.flatMap((c) => c.steps['slice.land'] ?? []),
      'slice.sky': colds.flatMap((c) => c.steps['slice.sky'] ?? []),
      'scrub.world': scrub.map((f) => f.world),
      'scrub.model': scrub.map((f) => f.model),
      'scrub.land': scrub.map((f) => f.land),
      'scrub.sky': scrub.map((f) => f.sky),
      ...(offThread ? { 'scrub.latency': latency } : {}),
    }
    console.log(`\n${place}  (CPU ×${rate}, dpr ${DPR}, ${gpu ? 'GPU raster (SwiftShader)' : 'software raster'}, painted ${offThread ? 'in the worker' : 'on the main thread'}; calibration ${calibration.toFixed(0)} ms)`)
    for (const [step, list] of Object.entries(rows)) {
      // The cold slices are the main thread's painting: none with the worker.
      if (list.length) report(step, list)
    }
    for (const on of ['off', 'on']) {
      const { world, model } = idleScrub.rows[on]
      console.log(`  idle.${on.padEnd(3)} world p50 ${q(world, 0.5).toFixed(2).padStart(6)} p95 ${q(world, 0.95).toFixed(2).padStart(6)}`
        + `, model p50 ${q(model, 0.5).toFixed(2).padStart(6)} p95 ${q(model, 0.95).toFixed(2).padStart(6)} ms`
        + ` (n ${model.length}, ${IDLE_GAP_MS} ms idle a frame, prefetch ${on})`)
    }
    const ps = idleScrub.stats
    console.log(`  idle.prefetch hits ${ps.hits}/${ps.hits + ps.misses}, built ${ps.built}, clouds run ${ps.warmed}, evicted ${ps.evicted}`)
    const mb = Object.values(memoryAfter).reduce((a, b) => a + b, 0) / 2 ** 20
    // Memory does not depend on the machine's load: its ceiling is not scaled.
    if (mb > BUDGET.memory.ceiling * SLACK) failures.push(`${place} memory ${mb.toFixed(1)} MB > ${(BUDGET.memory.ceiling * SLACK).toFixed(1)}`)
    console.log(`  memory       ${mb.toFixed(1)} MB (target ${BUDGET.memory.target}, ceiling ${BUDGET.memory.ceiling} × ${SLACK})`)
    console.log(`  scrub repainted: ${repainted.join(', ') || 'nothing'}`)
    if (offThread) {
      console.log(`  worker cold  (ms, form+light): sky ${cold.workerCold.sky.map((v) => v.toFixed(1)).join('/') || '-'}, land ${cold.workerCold.land.map((v) => v.toFixed(1)).join('/') || '-'}`)
      console.log(`  worker scrub (ms, light only): ${workerScrubMs.map(([name, list]) =>
        `${name} p50 ${q(list, 0.5).toFixed(1)} p95 ${q(list, 0.95).toFixed(1)} (n ${list.length})`).join(', ')}`)
      const jobs = await measurePaintJobs(page)
      for (const name of ['land', 'paired', 'sky']) {
        const list = jobs.map((step) => step[name])
        console.log(`  scrub.jobs.${name} p50 ${q(list, 0.5).toFixed(2)} p95 ${q(list, 0.95).toFixed(2)} ms (n ${list.length})`)
      }
    } else console.log(`  last paint per layer (ms): ${layerMs}`)
    await context.close()
    // The sky's animation: 10 s at a stormy hour with the loop running.
    const moving = await openPage(browser, server.url, DPR, { motion: true })
    const cdp2 = await moving.context.newCDPSession(moving.page)
    await cdp2.send('Emulation.setCPUThrottlingRate', { rate })
    await loadScene(moving.page, sceneUrl(server.url, { place, at: '2026-11-17T12:00', weather: 'thunder', style }) + (paintMain ? '&paint=main' : ''), 180000)
    // C7: the land animates too (falling rain, mist, smoke, water, the place's trees): both surfaces' frames are measured,
    // and the animated frame is their sum (two loops on one main thread).
    const firstBatches = await moving.page.evaluate(() => ({ sky: window.__sceneStats.steps['worker.sky'] ?? [],
      land: window.__sceneStats.steps['worker.land'] ?? [] }))
    const animCalibration = await calibrate(moving.page)
    calibrations.push(animCalibration)
    const anims = await animFrames(moving.page, 10)
    for (const name of ['sky', 'land']) {
      const anim = anims[name]
      console.log(`  anim.${name.padEnd(8)} p50 ${q(anim, 0.5).toFixed(2).padStart(7)}  p95 ${q(anim, 0.95).toFixed(2).padStart(7)} ms  (n ${anim.length}, 10 s, thunder)`)
    }
    report('anim', anims.frames, `sky + land a frame, 10 s, thunder; calibration ${animCalibration.toFixed(0)} ms`)
    if (offThread) {
      console.log(`  worker cold batch at thunder (ms): sky ${firstBatches.sky.map((v) => v.toFixed(0)).join('/') || '-'}, land ${firstBatches.land.map((v) => v.toFixed(0)).join('/') || '-'}`)
    }
    const mem = await moving.page.evaluate(() => window.__sceneStats.memory)
    console.log(`  memory (thunder) ${(Object.values(mem).reduce((a, b) => a + b, 0) / 2 ** 20).toFixed(1)} MB`)
    await moving.context.close()
    if (!args.includes('--no-land')) for (const [land, seconds] of [['loading', 6], ['arrive', 2.5]]) {
      const page = await openPage(browser, server.url, DPR, { motion: true })
      const cdp3 = await page.context.newCDPSession(page.page)
      await cdp3.send('Emulation.setCPUThrottlingRate', { rate })
      await loadScene(page.page, sceneUrl(server.url, { place, at: '2026-11-17T16:30', land, style }) + (paintMain ? '&paint=main' : ''), 180000)
      const coldLand = await page.page.evaluate(() => window.__sceneStats.steps)
      const landCalibration = await calibrate(page.page)
      calibrations.push(landCalibration)
      const frames = await animFrames(page.page, seconds)
      const first = (coldLand['firstPaint.sky']?.[0] ?? 0) + (coldLand['firstPaint.land']?.[0] ?? 0)
      console.log(`  ${land.padEnd(8)} world ${(coldLand.worldCold?.[0] ?? NaN).toFixed(1)} ms, model ${(coldLand.modelCold?.[0] ?? NaN).toFixed(1)} ms,`
        + ` first paint ${first.toFixed(1)} ms (sky ${q(frames.sky, 0.5).toFixed(2)}/${q(frames.sky, 0.95).toFixed(2)},`
        + ` land ${q(frames.land, 0.5).toFixed(2)}/${q(frames.land, 0.95).toFixed(2)} ms p50/p95)`)
      report(land, frames.frames, `sky + land a frame, ${seconds} s; calibration ${landCalibration.toFixed(0)} ms`)
      await page.context.close()
    }
  }
  if (!args.includes('--no-app-land')) {
    // The app as it ships: the production build, served by Vite's preview (the dev server's per-module transforms are
    // what its first paint measured before: 7–11 s at ×4).
    let app = server
    if (!appDev) {
      const { build } = await import('vite')
      await build({ root, logLevel: 'error' })
      app = await startPreview(root)
    }
    try {
      const appLand = await runAppLandPerf(browser, app.url, { rate, dpr: DPR })
      for (const p of appLand.problems) broken.push(`app-land: ${p}`)
    } finally {
      if (app !== server) await app.close()
    }
  }
} finally {
  await browser.close()
  await server.close()
}
const spread = Math.max(...calibrations) / Math.min(...calibrations)
console.log(`\ncalibration ${calibrations.map((c) => c.toFixed(0)).join(' / ')} ms${spread > 1.3
  ? ` (×${spread.toFixed(2)} apart: the machine's load changed during the run)` : ''}`)
const busy = Math.max(...loads, os.loadavg()[0] / os.cpus().length)
console.log(`load average ${busy.toFixed(1)} a core at its highest${busy > 1 ? ': a busy machine' : ''}`)
if (broken.length) console.log(`\nBROKEN:\n  ${broken.join('\n  ')}`)
if (failures.length) {
  console.log(`\nOVER BUDGET (×${SLACK}):\n  ${failures.join('\n  ')}`)
  if (busy > 1 && !strict) {
    console.log('\nINCONCLUSIVE: the machine was busy (load above its cores), so the overs above are not counted; rerun on a'
      + ' quiet machine, or with --strict to fail anyway')
    process.exit(broken.length ? 1 : 0)
  }
  process.exit(1)
}
if (broken.length) process.exit(1)
console.log('\nwithin budget')

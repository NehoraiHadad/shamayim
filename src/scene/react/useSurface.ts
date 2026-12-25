import { useEffect, useRef, useState } from 'react'
import { animates, makeLoop } from '../compose/loop'
import { settleEnd } from '../model/anim'
import { paintSliced } from '../compose/schedule'
import { makeStats, type SceneStats } from '../compose/stats'
import { Surface } from '../compose/surface'
import { offThread, paintWorker, warmPaintWorkers } from '../compose/worker'
import type { LayerDesc } from '../model/types'
import { DEFAULT_STYLE, type SceneStyle } from '../paint/hands'

/** The page's scene timings (`compose/stats.ts`), left on `window.__sceneStats` for the perf runner and the HUD. */
const trackShown = typeof window !== 'undefined' && Boolean((window as Window & { __trackSceneShown?: boolean }).__trackSceneShown)
export const SCENE_STATS: SceneStats = makeStats(undefined, { trackShown })
if (typeof window !== 'undefined') (window as Window & { __sceneStats?: SceneStats }).__sceneStats = SCENE_STATS

export const reducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  || Boolean((navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData)

/**
 * The scene's one animation clock (C8): every loop's phase runs from here (`performance.now()` when the scene's code
 * loaded, the frame callback's timeline), so a motion carries on through a new model, and the land's clock
 * (`useLandClock`) names its moments as phases of it.
 */
export const SCENE_EPOCH = typeof performance === 'undefined' ? 0 : performance.now()

/** The scene clock's phase now (s). */
export const scenePhase = () => (performance.now() - SCENE_EPOCH) / 1000

/**
 * The scene harness lays its stills itself (a frame at a given phase, `window.__sceneStill`): no loop then, not even the
 * arrival's settling one under reduced motion, which would lay its own phase over the still.
 */
const harnessStill = () => typeof window !== 'undefined' && (window as Window & { __sceneStill?: boolean }).__sceneStill === true

// Started already with the scene's data in the app (`sceneData.ts`); the harness and the pages without it start them here.
if (typeof window !== 'undefined') warmPaintWorkers()

/** What a surface is painted for: its CSS box, its pixel ratio and the scene's hand (`real` when not given). */
export interface SurfaceSize { width: number; height: number; dpr: number; style?: SceneStyle }

/**
 * A visible canvas and its compositor (§1e). With the paint worker (where the browser has one) every layer is painted
 * there: a cold start asks for them all at once and lays each batch as it arrives, a scrub frame asks for the stale light
 * and lays what it has. Without it a cold start paints the layers sliced across frames (sky first, ≤ 8 ms each), and a
 * change of model (a scrub frame) repaints what is stale in one synchronous frame. Animated layers run the one loop
 * while the page is visible and the canvas is on screen. `onReady` fires once every layer is painted and composited.
 *
 * Timings (`SCENE_STATS`): `firstPaint.<name>` is the main thread's time for the cold start (its slices; with the
 * worker, asking and laying the arrivals), `firstShown.<name>` the time until every layer shows, `arrive.<name>` and
 * `latency.<name>` each batch's laying and wait.
 */
export function useSurface(name: string, layers: readonly LayerDesc[], size: SurfaceSize, onReady?: (canvas: HTMLCanvasElement) => void,
  onLaid?: (phase: number, still: boolean, canvas: HTMLCanvasElement) => void) {
  const ref = useRef<HTMLCanvasElement>(null)
  const surfaceRef = useRef<Surface | null>(null)
  const ready = useRef(onReady)
  /** The main thread's time laying the worker's arrivals since the last cold start. */
  const arrived = useRef(0)
  const laid = useRef(onLaid)
  useEffect(() => { ready.current = onReady }, [onReady])
  useEffect(() => { laid.current = onLaid }, [onLaid])
  const { width, height, dpr, style = DEFAULT_STYLE } = size
  // Without a worker the painters' chunk comes first (`compose/pagePainters.ts`): the effect runs again once it is in.
  const [painters, setPainters] = useState(false)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas || width <= 0 || height <= 0) return
    const surface = (surfaceRef.current ??= new Surface(canvas, { stats: SCENE_STATS, worker: offThread() ? paintWorker : undefined,
      scheduleArrival: name === 'land' ? requestAnimationFrame : undefined,
      onArrive: ({ ms, latency, workerMs }) => {
        SCENE_STATS.record(`worker.${name}`, workerMs)
        arrived.current += ms
        SCENE_STATS.record(`arrive.${name}`, ms)
        SCENE_STATS.record(`latency.${name}`, latency)
        SCENE_STATS.memory[name] = surface.bytes()
      } }))
    if (!surface.paints) {
      let live = true
      surface.canPaint().then(() => { if (live) setPainters(true) }, () => {})
      return () => { live = false }
    }
    surface.resize(width, height, dpr)
    surface.style = style
    surface.still = reducedMotion()
    const phase = harnessStill() ? 0 : scenePhase()
    const done = () => {
      SCENE_STATS.memory[name] = surface.bytes()
      ready.current?.(canvas)
    }
    let cancel = () => {}
    const cold = layers.some((layer) => !surface.peek(layer.id) && !surface.fresh(layer))
    if (cold && surface.remote) {
      let live = true
      const start = performance.now()
      arrived.current = 0
      SCENE_STATS.time(`ask.${name}`, () => surface.render(layers, phase))
      const asked = performance.now() - start
      void surface.settled().then(() => {
        if (!live) return
        SCENE_STATS.record(`firstPaint.${name}`, asked + arrived.current)
        SCENE_STATS.record(`firstShown.${name}`, performance.now() - start)
        done()
      })
      cancel = () => { live = false }
    } else if (cold) {
      const slicer = paintSliced([{ surface, layers }], { frame: (cb) => requestAnimationFrame(cb), cancelFrame: (id) => cancelAnimationFrame(id),
        now: () => performance.now(), phase, onSlice: (ms) => SCENE_STATS.record(`slice.${name}`, ms) })
      slicer.done.then((report) => {
        SCENE_STATS.record(`firstPaint.${name}`, report.totalMs)
        done()
      })
      cancel = slicer.cancel
    } else {
      SCENE_STATS.time(`frame.${name}`, () => surface.render(layers, phase))
      done()
    }
    laid.current?.(phase, surface.still, canvas)
    if (!animates(layers) || harnessStill()) return cancel
    // The canvas is on screen (any pixel of it, with a small margin so a motion is running as it scrolls in). Until the
    // observer's first report it counts as shown, so the first frames never wait on it.
    let onScreen = true
    const shown = () => document.visibilityState === 'visible' && onScreen
    const loop = makeLoop((phase, still) => {
      SCENE_STATS.time(`anim.${name}`, () => surface.render(layers, phase, still))
      laid.current?.(phase, still, canvas)
    }, {
      frame: (cb) => requestAnimationFrame(cb), cancelFrame: (id) => cancelAnimationFrame(id),
      visible: shown, still: reducedMotion }, 30, settleEnd(layers.map((layer) => layer.animated)),
    SCENE_EPOCH)
    loop.start()
    // The loop stops while the page is hidden or the canvas is scrolled off screen (reading the week or the hours: no
    // frames composited for nobody), and starts again when both hold; its phase runs from the scene epoch, so a motion
    // picks up where the clock is, not where it paused.
    const onVisible = () => (shown() ? loop.start() : loop.stop())
    document.addEventListener('visibilitychange', onVisible)
    const observer = typeof IntersectionObserver === 'undefined' ? null : new IntersectionObserver((entries) => {
      const entry = entries[entries.length - 1]
      if (!entry) return
      onScreen = entry.isIntersecting
      onVisible()
    }, { rootMargin: '64px 0px' })
    observer?.observe(canvas)
    return () => {
      cancel()
      loop.stop()
      observer?.disconnect()
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [name, layers, width, height, dpr, style, painters])

  return { ref, surface: surfaceRef }
}

import { lazy, startTransition, Suspense, useCallback, useEffect, useMemo, useOptimistic, useRef, useState } from 'react'
import { sunElevation } from './atmo/airInput'
import { Rainfall } from './ui/Rainfall'
import { usePlace } from './data/usePlace'
import type { LocalTime } from './domain/types'
import { entryHeadline, rainIsNear } from './domain/rainVerdict'
import { outsideNow } from './text/outside'
import { sceneFacts } from './text/sceneFacts'
import { restOfDayWearTip, wearTip } from './text/wear'
import { sheetVars, useSheetPaper } from './theme/sheetLight'
import { skyLightVars } from './theme/skyLight'
import { DARK_SHEET, SKY_THEMES, themeVars } from './theme/skyThemes'
import { Attribution } from './ui/Attribution'
import { Hero } from './ui/Hero'
import { OutsideNow } from './ui/OutsideNow'
import { PlayDay } from './ui/PlayDay'
import { HourlyStrip } from './ui/hourly/HourlyStrip'
import { useIntro } from './ui/motion/useIntro'
import { OverheadEntry } from './ui/overhead/OverheadEntry'
import { OverheadPage } from './ui/overhead/OverheadPage'
import { clockIn, firstRainHour, rainClock } from './ui/overhead/timing'
import { useOverheadDialog } from './ui/overhead/useOverheadDialog'
import { loadSceneData } from './scene/react/sceneData'
import { SceneFallback } from './scene/react/SceneFallback'
import { SceneTimeReadout } from './ui/SceneTimeReadout'
import { Sentence } from './ui/Sentence'
import { Sheet } from './ui/Sheet'
import { Sky } from './ui/Sky'
import { StyleVotePanel } from './ui/styleVote/StyleVotePanel'
import { StyleVoteToggle } from './ui/styleVote/StyleVoteToggle'
import { useStyleVote } from './ui/styleVote/useStyleVote'
import { ErrorState, LoadingState } from './ui/States'
import { SpecialLine } from './ui/SpecialLine'
import { StatusLine } from './ui/StatusLine'
import { TopBar } from './ui/TopBar'
import { useSpecialEvent } from './ui/useSpecialEvent'
import { useThemeChrome } from './ui/useThemeChrome'
import { WearCard } from './ui/WearCard'
import { WeekList } from './ui/WeekList'
import type { AppState } from './data/feedbackContext'
import { FeedbackButton } from './ui/feedback/FeedbackButton'
import { MorningButton } from './ui/morning/MorningButton'
import { useRainfall } from './data/rainfall'
import { DisplayLink } from './display/DisplayLink'
import { useSkyNow } from './useSkyNow'

/**
 * The valley scene, drawn on canvas (docs/design/CANVAS-SCENE-PLAN.md): its world, model, painters and compositor load as
 * their own chunk, so the page's text and the sky's CSS gradient paint first; until it arrives the figure's place is held.
 * The chunk is asked for once the page's first frame is committed (`App`'s effect), beside the forecast's fetch, rather
 * than when the forecast arrives and the scene first renders.
 */
let sceneChunk: Promise<typeof import('./scene/react/CanvasScene')> | undefined
const loadScene = () => (sceneChunk ??= import('./scene/react/CanvasScene'))
const CanvasScene = lazy(loadScene)

export default function App() {
  // A failed load is the scene's own to show (its Suspense); here it is only started.
  useEffect(() => {
    loadScene().catch(() => {})
    loadSceneData()
  }, [])
  const { place, recent, selectPlace } = usePlace()
  const { now, arrivalMs, status, freshness, error, refresh, terrain, landmarks, cover, land, footprints, observedCloud,
    outlook, raining, forecast, forced, themeId, sentences, hourly, sceneTime, selected, selectedSlot, readout, lastHour, shownHour, worldInput, light } = useSkyNow(place)
  const wear = useMemo(() => (forecast ? wearTip(forecast, now) : null), [forecast, now])
  const restOfDayWear = useMemo(() => (forecast ? restOfDayWearTip(forecast, now) : null), [forecast, now])
  const rainfall = useRainfall(place)
  const nowButton = useRef<HTMLButtonElement>(null)
  const focusNowButton = useCallback(() => nowButton.current?.focus(), [])
  const outside = useMemo(() => (forecast ? outsideNow(forecast, now) : []), [forecast, now])
  // A picked hour is marked on the strip at once; the page's light, the scene and its world follow in the next task, so the
  // tap is answered before that work. A drag stays in step with the finger.
  const [marked, mark] = useOptimistic(selected)
  const { pick } = sceneTime
  const pickHour = useCallback((time: LocalTime | null) => startTransition(() => { mark(time); pick(time) }), [mark, pick])
  const intro = useIntro(Boolean(forecast))
  const paper = useSheetPaper(useMemo(() => sunElevation(now, place), [now, place]), themeId)
  const darkSheet = forced ? DARK_SHEET.has(themeId) : paper.dark
  // The wear card's clothesline is drawn by the scene's chunk from the scene's own world, on the sheet's paper.
  const sheet = forced ? SKY_THEMES[themeId] : paper
  const wearLine = useMemo(() => (wear ? { garments: wear.garments, paper: { sheet: sheet.sheet, ink: sheet.sheetInk, muted: sheet.sheetMuted,
    accent: sheet.sheetAccent } } : null), [wear, sheet.sheet, sheet.sheetInk, sheet.sheetMuted, sheet.sheetAccent])
  const special = useSpecialEvent(place, freshness === 'stale' ? null : forecast, now, terrain, arrivalMs, cover)
  const overhead = useOverheadDialog()
  const styleVote = useStyleVote()
  const modelRain = forecast ? firstRainHour(forecast.hours, now) : undefined
  // The radar's verdict on the rain nearby; the model only fills in when the radar sees nothing close.
  const rain = useMemo(() => ({ outlook, now: raining, forecastRainAt: modelRain ? rainClock(modelRain, now) : null,
    clockIn: (m: number) => clockIn(now, m) }), [outlook, raining, modelRain, now])
  const rainy = Boolean(modelRain) || rainIsNear(outlook, raining)
  const rainHeadline = rainy ? entryHeadline(outlook, raining, rain.clockIn, rain.forecastRainAt) : null
  useThemeChrome(forced ? SKY_THEMES[themeId].top : light.top)

  const [waters, setWaters] = useState<{ placeId: string; names: string[] } | null>(null)
  const onWaters = useCallback((placeId: string, names: string[]) => setWaters({ placeId, names }), [])
  const facts = forecast ? sceneFacts(place.nameHe, forecast.elevation, waters?.placeId === place.id ? waters.names : []) : null

  // Read when a report is written, so it carries the screen as it was then.
  const source = forecast?.fallback ? 'met-norway' : forecast ? 'open-meteo' : 'none'
  const appState = useCallback((): AppState => ({ place, now, sceneAt: selected ?? null, status, freshness, source, theme: themeId,
    sceneStyle: styleVote.style }), [place, now, selected, status, freshness, source, themeId, styleVote.style])

  const classes = ['app', darkSheet ? 'dark-sheet' : '', intro ? 'intro' : ''].join(' ')
  const statusLine = (
    <StatusLine
      status={status}
      freshness={freshness}
      fetchedAt={forecast?.fetchedAt ?? null}
      failure={error?.cause ?? null}
      fallback={Boolean(forecast?.fallback)}
      onRefresh={refresh}
    />
  )

  return (
    <div className={classes} data-scrubbing={sceneTime.scrubbing || sceneTime.playing || undefined} style={{ ...themeVars(themeId), ...(forced ? {} : { ...skyLightVars(light), ...sheetVars(paper) }) }}>
      <main>
        {/* The scene paints into this host after the CSS gradient's first paint. */}
        <Sky />
        <div className="sky-area" data-air-band>
          <TopBar place={place} recent={recent} onSelectPlace={selectPlace} status={statusLine} />
          {!forecast && status === 'error' && <ErrorState failure={error} onRetry={refresh} />}
          {!forecast && status !== 'error' && <LoadingState />}
          {forecast && (
            <>
              <Hero current={forecast.current} now={now} shown={shownHour} />
              <Sentence sentences={sentences} />
              <HourlyStrip slots={hourly} label="24 השעות הקרובות" selected={marked} onSelect={pickHour}
                onScrub={sceneTime.scrub} onRelease={sceneTime.release} scrubbing={sceneTime.scrubbing} nowButton={nowButton} />
            </>
          )}
        </div>
        {forecast && (
          <div className="lower">
            {worldInput && (
              <Suspense fallback={<SceneFallback />}>
                <CanvasScene input={worldInput} forecast={worldInput.forecast} now={now} selected={selected}
                  temperature={selectedSlot?.type === 'hour' ? selectedSlot.temp : forecast.current.temperature}
                  readout={readout}
                  first={hourly.find((slot) => slot.type === 'hour')?.time ?? now}
                  last={lastHour}
                  onScrub={sceneTime.scrub} onRelease={sceneTime.release} onNow={sceneTime.toNow} wear={wearLine} onWaters={onWaters}
                  sceneStyle={styleVote.style} />
              </Suspense>
            )}
            <div className="paper" data-intro="sheet">
              {worldInput && <PlayDay playing={Boolean(sceneTime.playing)} onPlay={() => sceneTime.play(lastHour)} onStop={sceneTime.toNow} />}
              {worldInput && <StyleVoteToggle state={styleVote} />}
              <Sheet overlapsScene={Boolean(worldInput)}>
                {readout && !sceneTime.playing && <SceneTimeReadout readout={readout} onNow={sceneTime.toNow} returnFocus={focusNowButton} />}
                {/* Rain in one place: what is coming (the map) and what has fallen (the gauges). */}
                <div className="rain-card">
                  <OverheadEntry headline={rainHeadline} onOpen={overhead.show} />
                  {rainfall.enabled && <Rainfall key={place.id} report={rainfall.report} retry={rainfall.retry} />}
                </div>
                <OutsideNow facts={outside} />
                <WearCard tip={wear} restOfDay={restOfDayWear} />
                <SpecialLine text={special} />
                <WeekList forecast={forecast} now={now} />
              </Sheet>
              <Attribution feedback={<><FeedbackButton appState={appState} /> <DisplayLink place={place} /> <MorningButton place={place} forecast={forecast} /></>} facts={facts} withIms={Boolean(forecast.imsBlend)} fallback={forecast.fallback} use={{
                year: new Date(arrivalMs).getFullYear(),
                forecast: forecast.fallback ? 'met-norway' : 'open-meteo',
                ims: [
                  ...(forecast.imsLive || rainfall.report?.ims ? ['observations' as const] : []),
                  ...(forecast.imsBlend || forecast.fallback?.ims ? ['city' as const] : []),
                  ...(forecast.imsBlend ? ['inca' as const] : []),
                ],
                cabri: Boolean(rainfall.report?.cabri),
                air: Boolean(forecast.air), normals: Boolean(forecast.normals),
                observedCloud: Boolean(observedCloud),
                sentinelYear: land.near?.date?.slice(0, 4) ?? null,
                worldCover: Boolean(land.cover || cover), gibs: Boolean(land.far?.source),
                terrain: Boolean(terrain.sightAt),
                place: place.usesOsm ? 'osm' : place.usesGeoNames ? 'geonames' : null,
                landmarks: Boolean(landmarks.usesOsm), footprints,
                // The comet line already names COBS and JPL (text/specialEvent.ts); their credit follows it here.
                comet: Boolean(special?.includes('COBS')),
              }} />
            </div>
          </div>
        )}
      </main>
      {styleVote.open && (
        <StyleVotePanel state={styleVote} placeName={place.nameHe} at={selected ?? now} />
      )}
      <OverheadPage open={overhead.open} place={place} rain={rain} onClose={overhead.close} />
    </div>
  )
}

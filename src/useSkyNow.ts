import { useMemo } from 'react'
import { airInput } from './atmo/airInput'
import { dustShare } from './world/airParts'
import { mapAir } from './world/mapAir'
import { useLandmarks } from './data/landmarks/useLandmarks'
import { coverMarks } from './data/landmarks/coverMarks'
import { useLand, useLandCover } from './data/land/useLand'
import { useCity } from './data/city/useCity'
import { useHasFootprints } from './data/village/useVillageTile'
import { useObservedCloud } from './data/overhead/useObservedCloud'
import { useRainOutlook } from './data/overhead/useRainOutlook'
import { useGround } from './data/ground'
import { openMeteoIcon } from './data/openMeteo/provider'
import { useForecast } from './data/useForecast'
import { useTerrain } from './data/terrain/terrain'
import { conditionOf } from './domain/conditions'
import { rollForward, sameLocalHour } from './domain/now'
import { withObservedCloud } from './domain/observedCloud'
import { withObservedRain } from './domain/observedRain'
import { rainNow } from './domain/rainNow'
import { composeSummary } from './text/compose'
import { pickTheme } from './theme/pickTheme'
import { skyLight } from './theme/skyLight'
import { SKY_THEMES } from './theme/skyThemes'
import { forcedTheme, forcedWeather } from './ui/devParams'
import type { ShownHour } from './ui/Hero'
import { describeHour } from './ui/hourly/stripLayout'
import { next24h } from './ui/hourly/timeline'
import { useSceneTime } from './ui/scrub/useSceneTime'
import { useSceneSightings } from './ui/scrub/useSceneSightings'
import { withVisibleSun } from './world/visibleSun'
import { useNow } from './ui/useNow'
import type { Place } from './config/place'

/**
 * Everything the screen knows about a place now: the forecast with what the radar, the gauges and the satellite see laid
 * over it, the moment being looked at, the light and the scene's world input. The app and the display page
 * (`display/Display.tsx`) both read it, so they cannot tell different stories.
 */
export function useSkyNow(place: Place) {
  const { now, arrivalMs, receiptTime } = useNow(place.timezone)
  const { forecast: raw, status, freshness, error, refresh } = useForecast(place, openMeteoIcon, receiptTime)
  const terrain = useTerrain(place)
  // The scene's own pool: beyond the place only landmarks (C5).
  const landmarks = useLandmarks(place, Boolean(terrain.sightAt), false, true)
  // Trees the satellite sees round the place, where the map names no grove: part of the place's portrait.
  const cover = useLandCover(place)
  // Living-land observations (WorldCover, near S2, far GIBS, recent weather); never blocks first paint.
  const land = useLand(place, true)
  const marks = useMemo(() => [...landmarks.marks, ...coverMarks(place, cover, landmarks.marks)], [landmarks.marks, place, cover])
  const city = useCity(place)
  const footprints = useHasFootprints(place)
  const observedCloud = useObservedCloud(place, receiptTime)
  const outlook = useRainOutlook(place)
  const gauges = useGround(place)
  // The satellite's cloud around the place corrects "now" (fading over ~2.5 h); later hours stay the model's.
  // Each day also learns when the sun is really seen to rise and set over the land around (horizon panorama).
  const timeline = useMemo(() => raw ? withVisibleSun(rollForward(raw, now), terrain, place) : null, [raw, now, terrain, place])
  const hasCurrent = timeline !== null && sameLocalHour(timeline.current.time, now)
  // Whether it rains at the place now, decided once (domain/rainNow.ts): the radar moved on to now, weighed by the air's
  // humidity near the ground and the nearest IMS gauge. The rain row, the rain map and the forecast's "now" all read it.
  const modelRh = timeline?.current.humidity ?? null
  const raining = useMemo(() => rainNow(outlook, gauges, modelRh, arrivalMs), [outlook, gauges, modelRh, arrivalMs])
  // A fresh, covering radar picture with no rain near and none coming makes "now" dry; rain at the place makes it rain
  // at the band's rate under a deck the satellite correction keeps. Both fade by an hour ahead; the card, the strip, the
  // sentence and the scene all read it.
  const wetness = useMemo(() => timeline && hasCurrent ? withObservedRain(timeline, outlook, now, arrivalMs, raining) : timeline,
    [timeline, hasCurrent, outlook, now, arrivalMs, raining])
  const forecast = useMemo(() => wetness && hasCurrent ? withObservedCloud(wetness, observedCloud, now, arrivalMs) : wetness,
    [wetness, hasCurrent, observedCloud, now, arrivalMs])
  const today = forecast?.days.find((d) => d.date === now.slice(0, 10))
  const forced = forcedTheme()
  const themeId = forced ?? (forecast ? pickTheme(forecast, today, now) : 'night')
  const sentences = useMemo(() => (forecast ? composeSummary(forecast, now) : []), [forecast, now])
  const hourly = useMemo(() => (forecast ? next24h(forecast, now) : []), [forecast, now])
  const sceneTime = useSceneTime(now)
  const selected = sceneTime.at
  const selectedSlot = hourly.find((s) => s.type === 'hour' && s.time.slice(0, 13) === selected?.slice(0, 13))
  const sceneHasForecast = hasCurrent || Boolean(selectedSlot)
  const weather = useMemo(() => {
    if (!wetness || !sceneHasForecast) return null
    const forced = forcedWeather()
    const options = { arrivalMs, observedCloud }
    return airInput(wetness, now, place, selected, forced, options)
  }, [wetness, sceneHasForecast, now, place, selected, arrivalMs, observedCloud])
  const readout = selectedSlot?.type === 'hour' && weather
    ? describeHour({ ...selectedSlot, kind: conditionOf(weather.weatherCode, weather.cloudCover) }, selected ?? undefined)
    : null
  const lastHour = [...hourly].reverse().find((slot) => slot.type === 'hour')?.time ?? now
  const shownHour: ShownHour | null = selected && selectedSlot?.type === 'hour' && weather ? { time: selected, temperature: selectedSlot.temp,
    kind: conditionOf(weather.weatherCode, weather.cloudCover), isDay: selectedSlot.isDay } : null
  const { seenClouds, cloudsSeen } = useSceneSightings(weather, observedCloud, now, arrivalMs)
  const shown = useMemo(() => weather ? { ...weather, cloudsSeen } : null, [weather, cloudsSeen])
  const air = useMemo(() => (shown ? mapAir(shown) : null), [shown])
  // The scene's world state (`src/world/`): one state, built from the data, drives the sky and the land.
  const worldInput = useMemo(() => (wetness && sceneHasForecast ? { place, forecast: wetness, now, selected, arrivalMs, observedCloud, terrain,
    landmarks: marks, seatCandidates: landmarks.seatCandidates, cropAreas: landmarks.cropAreas, city, seenClouds, forced: forcedWeather(),
    land } : null),
    [place, wetness, sceneHasForecast, now, selected, arrivalMs, observedCloud, terrain, marks, landmarks.seatCandidates, landmarks.cropAreas, city, seenClouds,
      land])
  const light = useMemo(() => shown ? skyLight({ altitude: shown.sunElevation, rising: shown.localHour < 12,
    cloudCover: shown.cloudCover, wet: Math.min(1, shown.rainMmH / 0.8), pm10: shown.opticalPm10,
    air: air ? { visibilityKm: air.haze.visibilityKm, dustWeight: dustShare(shown) } : undefined }) : SKY_THEMES[themeId],
  [shown, themeId, air])
  return { now, arrivalMs, status, freshness, error, refresh, terrain, landmarks, cover, land, footprints, observedCloud,
    outlook, raining, forecast, forced, themeId, sentences, hourly, sceneTime, selected, selectedSlot, readout, lastHour, shownHour, worldInput, light }
}

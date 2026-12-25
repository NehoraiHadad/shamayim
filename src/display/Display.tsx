import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { persistPlace, readPlace, readRecentPlaces } from '../data/placeStorage'
import { SHADMOT_MEHOLA } from '../config/place'
import { conditionLabel, conditionOf } from '../domain/conditions'
import { sameLocalHour } from '../domain/now'
import { clockOf } from '../domain/time'
import { formatTemp } from '../text/format'
import { freshnessText } from '../text/status'
import { loadSceneData } from '../scene/react/sceneData'
import { skyLightVars } from '../theme/skyLight'
import { themeVars } from '../theme/skyThemes'
import { deriveProblem } from '../ui/statusLive'
import { useThemeChrome } from '../ui/useThemeChrome'
import { WeatherIcon } from '../ui/WeatherIcon'
import { useSkyNow } from '../useSkyNow'
import styles from './Display.module.css'
import { displayPath, placeFromLink } from './placeLink'
import { stageFor } from './stage'
import { useWakeLock } from './useWakeLock'

const loadScene = () => import('../scene/react/CanvasScene')
const CanvasScene = lazy(loadScene)

/** The buttons leave the picture alone after this long without a touch. */
const QUIET_MS = 4000

/** The picture's box (all of the frame but the credits' line), kept current. */
function useFrame() {
  const ref = useRef<HTMLDivElement>(null)
  const [frame, setFrame] = useState(() => ({ width: window.innerWidth, height: window.innerHeight }))
  useEffect(() => {
    const node = ref.current
    if (!node) return
    const observer = new ResizeObserver(() => setFrame({ width: node.clientWidth, height: node.clientHeight }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  return [ref, frame] as const
}

/** True for a while after any touch, move or key. */
function useAwake(): boolean {
  const [awake, setAwake] = useState(true)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    const wake = () => {
      setAwake(true)
      clearTimeout(timer)
      timer = setTimeout(() => setAwake(false), QUIET_MS)
    }
    wake()
    const events = ['pointermove', 'pointerdown', 'keydown'] as const
    for (const e of events) window.addEventListener(e, wake)
    return () => {
      clearTimeout(timer)
      for (const e of events) window.removeEventListener(e, wake)
    }
  }, [])
  return awake
}

const dateText = (date: string) => new Intl.DateTimeFormat('he-IL', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
  .format(new Date(`${date}T12:00Z`))

/**
 * The place alone, for a wall tablet, a television or a frame in another site: the painted sky and land, the hour, the
 * temperature and one line, from the same data as the app. The scene is painted on the device that shows it; the
 * server gives only the answers it already keeps for everyone. docs/design/DISPLAY.md.
 */
export default function Display() {
  const [place] = useState(() => {
    const saved = readPlace()
    return placeFromLink(location.search, [saved, ...readRecentPlaces(), SHADMOT_MEHOLA]) ?? saved
  })
  const sky = useSkyNow(place)
  const { now, forecast, worldInput, light, forced, themeId, sentences, sceneTime, selected, shownHour, hourly, lastHour, readout, error } = sky
  const [picture, frame] = useFrame()
  const stage = stageFor(frame.width, frame.height, window.devicePixelRatio || 1)
  const awake = useAwake()
  const [copied, setCopied] = useState(false)
  const [full, setFull] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  useWakeLock()
  useEffect(() => {
    loadScene().catch(() => {})
    loadSceneData()
  }, [])
  useThemeChrome(light.top)
  useEffect(() => {
    const onChange = () => setFull(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])
  useEffect(() => {
    if (!copied) return
    const timer = setTimeout(() => setCopied(false), 2000)
    return () => clearTimeout(timer)
  }, [copied])

  const link = new URL(displayPath(place), new URL(import.meta.env.BASE_URL, location.origin)).href
  const copy = () => { void navigator.clipboard?.writeText(link).then(() => setCopied(true), () => {}) }
  const current = forecast?.current
  const isNow = Boolean(current && sameLocalHour(current.time, now))
  const kind = shownHour?.kind ?? (current ? conditionOf(current.weatherCode, current.cloudCover) : null)
  const isDay = shownHour?.isDay ?? current?.isDay ?? true
  const old = forecast ? freshnessText(forecast.fetchedAt, deriveProblem(navigator.onLine !== false, error?.cause ?? null), undefined, Boolean(forecast.fallback)) : null
  const ims = Boolean(forecast?.imsLive || forecast?.imsBlend || forecast?.fallback?.ims)

  return (
    <div ref={root} className={styles.display} data-display data-awake={awake || undefined}
      data-scrubbing={sceneTime.scrubbing || sceneTime.playing || undefined}
      style={{ ...themeVars(themeId), ...(forced ? {} : skyLightVars(light)) }}>
      <div ref={picture} className={styles.picture}>
        <div className={styles.stage} style={{ width: stage.width, height: stage.height, transform: `scale(${stage.scale})` }}>
          <div className={styles.sky} data-sky aria-hidden="true" />
          {worldInput && forecast && (
            <div className={styles.land}>
              <Suspense>
                <CanvasScene input={worldInput} forecast={worldInput.forecast} now={now} selected={selected}
                  temperature={shownHour?.temperature ?? forecast.current.temperature} readout={readout}
                  first={hourly.find((slot) => slot.type === 'hour')?.time ?? now} last={lastHour}
                  onScrub={sceneTime.scrub} onRelease={sceneTime.release} onNow={sceneTime.toNow} dpr={stage.dpr} />
              </Suspense>
            </div>
          )}
        </div>
        <main className={styles.words}>
          <div>
            <h1 className={styles.place}>{place.nameHe}</h1>
            <p className={styles.date}>{dateText((selected ?? now).slice(0, 10))}</p>
          </div>
          <time className={styles.clock} dateTime={selected ?? now}>{clockOf(selected ?? now)}</time>
          {current && kind && (
            <>
              <p className={styles.temp}>
                <span className={styles.digits}>{formatTemp(shownHour?.temperature ?? current.temperature, false)}<span className={styles.degree}>°</span></span>
                <span className={styles.condition}>
                  <WeatherIcon kind={kind} isDay={isDay} size={26} decorative />
                  {conditionLabel(kind, isDay)}
                </span>
              </p>
              {sentences.slice(0, 2).map((text) => <p key={text} className={styles.sentence}>{text}</p>)}
            </>
          )}
          {!forecast && <p className={styles.sentence}>{sky.status === 'error' ? 'אין כרגע חיבור לתחזית. ננסה שוב בעוד רגע.' : 'טוען את התחזית…'}</p>}
          {(old?.text || (current && !isNow)) && <p className={styles.old}>{old?.text || `נתון מ־${clockOf(current!.time)}`}</p>}
        </main>
        <div className={styles.tools}>
          {document.fullscreenEnabled && (
            <button type="button" onClick={() => void (full ? document.exitFullscreen() : root.current?.requestFullscreen())?.catch(() => {})}>
              {full ? 'יציאה ממסך מלא' : 'מסך מלא'}
            </button>
          )}
          {worldInput && <button type="button" onClick={() => (sceneTime.playing ? sceneTime.toNow() : sceneTime.play(lastHour))}>
            {sceneTime.playing ? 'עצירה' : 'היממה בתנועה'}</button>}
          <button type="button" onClick={copy}>{copied ? 'הקישור הועתק' : 'העתקת קישור'}</button>
          <a href={import.meta.env.BASE_URL} target={window.top === window ? undefined : '_blank'} rel="noreferrer"
            onClick={() => { if (window.top === window) persistPlace(place) }}>לאפליקציה</a>
        </div>
      </div>
      <footer className={styles.credit}>
        {ims && <>חלק מהמידע מ<a href="https://ims.gov.il/" target="_blank" rel="noreferrer">השירות המטאורולוגי</a>, שאינו נושא באחריות למידע ולשימוש בו ואינו צד לפרסומו. </>}
        {forecast && (forecast.fallback ? <a href="https://api.met.no/" target="_blank" rel="noreferrer"><bdi>Data from MET Norway</bdi></a>
          : <a href="https://open-meteo.com/" target="_blank" rel="noreferrer"><bdi>Weather data by Open-Meteo.com</bdi></a>)}
        {' · '}<a href={import.meta.env.BASE_URL} target="_blank" rel="noreferrer">שמיים: כל המקורות</a>
      </footer>
    </div>
  )
}

import type { ForecastFallback } from '../domain/types'
import styles from './Attribution.module.css'
import { SceneFacts } from './SceneFacts'

const OSM_COPYRIGHT = 'https://www.openstreetmap.org/copyright'
const ODBL = 'https://opendatacommons.org/licenses/odbl/1-0/'
const IMS = 'https://ims.gov.il/'

/** What the IMS forecasts gave, for the footer's IMS credit; null when nothing of theirs is in the forecast. */
function imsParts(withIms: boolean, fallback: ForecastFallback | null): string | null {
  if (withIms) return 'התחזית העירונית ו־INCA'
  return fallback?.ims ? 'התחזית העירונית' : null
}

/** The footer's closing note: how the forecast is made, and in fallback why it is from one model. */
function noteText(withIms: boolean, fallback: ForecastFallback | null): string {
  const tail = 'מהיום השישי והלאה זו הערכה כללית בלבד.'
  if (!fallback) {
    return `התחזית משלבת שני מודלים אירופיים${withIms ? ', ולימים הקרובים גם את תחזית השירות המטאורולוגי' : ''}. כשהם לא מסכימים, היום מסומן ״עשוי להשתנות״. ${tail}`
  }
  const ims = fallback.ims ? `, וסיכוי הגשם והמשבים מהתחזית של השירות המטאורולוגי ל${fallback.ims.name}` : ''
  const unknown = fallback.noRainChance ? ' אין כרגע נתון על סיכוי הגשם.' : ''
  return `השירות הרגיל לא זמין כרגע, ולכן התחזית ממקור חלופי: מודל אירופי אחד (ECMWF דרך MET Norway)${ims}.${unknown} ${tail}`
}

export function Attribution({ facts, withAir, withIms = false, fallback = null, withOsm = false, withLandmarks = false, withFootprints = false, landDate = null }: {
  /** The line about the scene (`text/sceneFacts`). */
  facts: string | null
  withAir: boolean
  /**
   * The IMS city forecasts and INCA were blended in (domain/correction/imsBlend). The IMS terms ask for a visible note
   * of the source, and that the IMS is not responsible for the information and is not a party to its publication.
   */
  withIms?: boolean
  /** The forecast is from the Worker's backup source (MET Norway, CC BY 4.0, which asks for the credit). */
  fallback?: ForecastFallback | null
  withOsm?: boolean; withLandmarks?: boolean
  /** The scene draws a village's real building footprints. */
  withFootprints?: boolean
  /** The Sentinel-2 scene's date when the land is drawn in its real colours. */
  landDate?: string | null }) {
  const ims = imsParts(withIms, fallback)
  return (
    <footer className={styles.attribution}>
      <SceneFacts text={facts} />
      <ul className={styles.sources}>
        {fallback ? (
          <>
            <li>
              נתונים: <a href="https://api.met.no/" target="_blank" rel="noreferrer">MET Norway</a>
              {' '}(ECMWF, <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noreferrer">CC BY 4.0</a>)
            </li>
            {withAir && <li>איכות האוויר: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>, CAMS</li>}
          </>
        ) : (
          <li>
            נתונים: <a href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a>
            {', '}DWD ICON, ECMWF{withAir ? ', CAMS' : ''}
          </li>
        )}
        <li>תצפיות לכיול: <a href={IMS} target="_blank" rel="noreferrer">השירות המטאורולוגי</a></li>
        {ims && (
          <li>
            חלק מנתוני התחזית: <a href={IMS} target="_blank" rel="noreferrer">השירות המטאורולוגי</a>
            {' '}({ims}). השירות אינו אחראי למידע ואינו צד לפרסומו.
          </li>
        )}
        <li>גבהי השטח: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noreferrer">Terrain Tiles</a> (SRTM ועוד)</li>
        {landDate && (
          <li>
            כיסוי הקרקע: <a href="https://esa-worldcover.org/" target="_blank" rel="noreferrer">© ESA WorldCover 2021 (CC BY 4.0)</a>
            {'; '}צבעי הקרקע: Copernicus Sentinel-2, {landDate}
          </li>
        )}
        {withFootprints && (
          <li>
            מבני היישוב: <a href={OSM_COPYRIGHT} target="_blank" rel="noreferrer">© תורמי OpenStreetMap</a>
            {', '}<a href="https://docs.overturemaps.org/attribution/" target="_blank" rel="noreferrer">Overture Maps Foundation</a>
            {', '}Global ML Building Footprints, ברישיון Microsoft (<a href={ODBL} target="_blank" rel="noreferrer">ODbL</a>)
          </li>
        )}
        {withOsm && <li>מיקום: <a href={OSM_COPYRIGHT} target="_blank" rel="noreferrer">OpenStreetMap</a></li>}
        {withLandmarks && (
          <li>נתוני ציוני דרך: <a href={OSM_COPYRIGHT} target="_blank" rel="noreferrer">© תורמי OpenStreetMap (ODbL)</a></li>
        )}
      </ul>
      <p className={styles.note}>{noteText(withIms, fallback)}</p>
    </footer>
  )
}

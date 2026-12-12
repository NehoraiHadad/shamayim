/**
 * Every external data source the app shows something from, and the credit its terms require (checked 1 Dec 2026;
 * docs/credits.md has each source's terms page and the exact wording asked for). The footer (`Attribution.tsx`) shows
 * the credits of the sources actually in use on the screen.
 *
 * A new source needs an entry in SOURCE_HOSTS (the test `credits.test.ts` finds every host the code fetches from) and,
 * if its terms ask for one, a credit here. Wording that a provider prescribes stays in its own language; the app's own
 * explanations are Hebrew.
 */

/** Hebrew text, a link, or a provider's own (Latin-script) wording, kept in its own direction inside the Hebrew line. */
export type Piece = string | { text: string; href: string } | { en: string }

export interface Credit {
  id: string
  /** What the source gave, in Hebrew ("התחזית", "השמיים עכשיו"…). */
  topic: string
  pieces: Piece[]
}

export interface CreditUse {
  /** Calendar year, for the credits that name one (Copernicus, ECMWF, EUMETSAT). */
  year: number
  forecast: 'open-meteo' | 'met-norway' | null
  /** IMS data in what is shown: station observations (the live correction), city forecasts, INCA. Empty: none. */
  ims: readonly ('observations' | 'city' | 'inca')[]
  cabri?: boolean
  air: boolean
  normals: boolean
  /** The satellite's cloud picture of now (EUMETSAT Meteosat) shaped the sky. */
  observedCloud: boolean
  /** Year of the newest Sentinel-2 scene in the land's colours, or null. */
  sentinelYear: string | null
  worldCover: boolean
  gibs: boolean
  terrain: boolean
  place: 'geonames' | 'osm' | null
  landmarks: boolean
  footprints: boolean
  comet: boolean
}

const link = (text: string, href: string): Piece => ({ text, href })
const en = (text: string): Piece => ({ en: text })
const CC_BY = link('CC BY 4.0', 'https://creativecommons.org/licenses/by/4.0/')
const OSM = 'https://www.openstreetmap.org/copyright'
const ODBL = link('ODbL', 'https://opendatacommons.org/licenses/odbl/1-0/')

const IMS_PART: Record<CreditUse['ims'][number], string> = {
  observations: 'תצפיות התחנות', city: 'התחזית העירונית', inca: 'מודל INCA',
}

/** The credits for what is in use, in the footer's order: the forecast first, then the sky, the land, the places. */
export function creditsFor(use: CreditUse): Credit[] {
  const out: Credit[] = []
  const y = String(use.year)

  if (use.ims.length) {
    // IMS terms (ims.gov.il/he/termOfuse): a prominent, visible credit that the source is the IMS, that it bears no
    // responsibility for the information or its use, and that it is not a party to its publication. It covers any
    // information the IMS gives, station observations included.
    out.push({ id: 'ims', topic: 'השירות המטאורולוגי', pieces: [
      'מקור חלק מהמידע: ', link('השירות המטאורולוגי', 'https://ims.gov.il/'),
      ` (${use.ims.map((p) => IMS_PART[p]).join(', ')}). השירות המטאורולוגי אינו נושא באחריות כלשהי למידע ולשימוש בו, ואינו צד לפרסומו.`,
    ] })
  }
  if (use.cabri) out.push({ id: 'cabri', topic: 'דיווחי הגשם', pieces: [
    link('משקעים', 'https://rain.cabri.org.il/'), ' — דיווחי תחנות יומיים וסיכומים חודשיים ועונתיים.',
  ] })
  if (use.forecast === 'open-meteo') {
    out.push({ id: 'open-meteo', topic: 'התחזית', pieces: [
      link('Weather data by Open-Meteo.com', 'https://open-meteo.com/'), ' (', CC_BY, '), מהמודלים ',
      en('Datenbasis: Deutscher Wetterdienst'), ' (ICON) ו־',
      link(`© ${y} European Centre for Medium-Range Weather Forecasts (ECMWF)`, 'https://www.ecmwf.int/'),
      ', משולבים ומתוקנים. ECMWF אינו אחראי לטעויות או להשמטות בנתונים.',
    ] })
  }
  if (use.forecast === 'met-norway') {
    out.push({ id: 'met-norway', topic: 'התחזית (מקור חלופי)', pieces: [
      link('Data from MET Norway', 'https://api.met.no/'), ' (', CC_BY, '), מודל ',
      link(`© ${y} ECMWF`, 'https://www.ecmwf.int/'), '. ECMWF אינו אחראי לטעויות או להשמטות בנתונים.',
    ] })
  }
  if (use.air) {
    out.push({ id: 'cams', topic: 'איכות האוויר', pieces: [
      en(`Generated using Copernicus Atmosphere Monitoring Service information ${y} (CAMS European air quality forecasts, ENSEMBLE)`), ', דרך ',
      link('Open-Meteo', 'https://open-meteo.com/'),
    ] })
  }
  if (use.normals) {
    out.push({ id: 'era5', topic: 'הממוצע הרב־שנתי', pieces: [
      en(`Generated using Copernicus Climate Change Service information ${y} (ERA5)`), ', דרך ',
      link('Open-Meteo', 'https://open-meteo.com/'),
    ] })
  }
  if (use.observedCloud) {
    out.push({ id: 'eumetsat', topic: 'העננים עכשיו', pieces: [
      link(`Contains modified EUMETSAT Meteosat product ${y}`, 'https://www.eumetsat.int/'), ' (', CC_BY, ')',
    ] })
  }
  if (use.sentinelYear || use.worldCover || use.gibs) {
    const pieces: Piece[] = []
    if (use.sentinelYear) pieces.push(en(`Contains modified Copernicus Sentinel data ${use.sentinelYear}`))
    if (use.worldCover) {
      if (pieces.length) pieces.push('; ')
      pieces.push(link('© ESA WorldCover project 2021', 'https://esa-worldcover.org/'),
        ' ', en('/ Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium'), ' (', CC_BY, ')')
    }
    if (use.gibs) {
      if (pieces.length) pieces.push('; ')
      pieces.push('תמונות משירותי ', link('GIBS של NASA', 'https://www.earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs'), ' (ESDIS)')
    }
    out.push({ id: 'land', topic: 'צבעי הקרקע', pieces })
  }
  if (use.terrain) {
    out.push({ id: 'terrain', topic: 'גבהי השטח', pieces: [
      link('Terrain Tiles', 'https://registry.opendata.aws/terrain-tiles/'),
      ': ', en('SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey; ETOPO1: NOAA'),
    ] })
  }
  if (use.footprints) {
    out.push({ id: 'footprints', topic: 'מבני היישוב', pieces: [
      link('© OpenStreetMap contributors', OSM), ', ', link('Overture Maps Foundation', 'https://docs.overturemaps.org/attribution/'),
      ', ', en('Global ML Building Footprints, Licensed by Microsoft under the Open Database License'), ' (', ODBL, ')',
    ] })
  }
  if (use.landmarks) {
    out.push({ id: 'landmarks', topic: 'ציוני הדרך', pieces: [link('© OpenStreetMap contributors', OSM), ' (', ODBL, ')'] })
  }
  if (use.place === 'geonames') {
    out.push({ id: 'geonames', topic: 'המקום', pieces: [link('Location data based on GeoNames', 'https://www.geonames.org/'), ' (', CC_BY, ')'] })
  }
  if (use.place === 'osm') {
    out.push({ id: 'nominatim', topic: 'המקום', pieces: [link('© OpenStreetMap contributors', OSM), ' (', ODBL, ')'] })
  }
  if (use.comet) {
    out.push({ id: 'comet', topic: 'השביט', pieces: [
      link('COBS Comet Observation Database', 'https://cobs.si/'), ' (',
      link('CC BY-NC-SA 4.0', 'https://creativecommons.org/licenses/by-nc-sa/4.0/'), '), סוכמו מתצפיות; מסלול: ',
      link('NASA/JPL Solar System Dynamics', 'https://ssd.jpl.nasa.gov/'),
    ] })
  }
  if (use.sentinelYear || use.worldCover || use.air || use.normals) {
    // Copernicus licence: a statement that neither the European Commission nor ECMWF is responsible for any use made of
    // the Copernicus information or data it contains.
    out.push({ id: 'copernicus', topic: 'Copernicus', pieces: [
      'הנציבות האירופית ו־ECMWF אינם אחראים לכל שימוש שייעשה במידע של Copernicus או בנתונים שבו.',
    ] })
  }
  return out
}

export interface Chip { text: string; href: string }

/**
 * The footer's always-visible row: one short name per source in use, linked (Open-Meteo and RainViewer ask for a
 * visible link where their data is shown). Names, not logos: most of these bodies restrict the use of their logos, and
 * a logo can read as endorsement, which the IMS terms forbid. The full wording is under "פרטים ורישיונות".
 */
export function chipsFor(use: CreditUse): Chip[] {
  const chips: Chip[] = []
  const add = (text: string, href: string) => { if (!chips.some((c) => c.text === text)) chips.push({ text, href }) }
  if (use.cabri) add('משקעים', 'https://rain.cabri.org.il/')
  if (use.ims.length) add('השירות המטאורולוגי', 'https://ims.gov.il/')
  if (use.forecast === 'open-meteo') {
    add('Open-Meteo.com', 'https://open-meteo.com/')
    add('DWD', 'https://www.dwd.de/')
    add('ECMWF', 'https://www.ecmwf.int/')
  }
  if (use.forecast === 'met-norway') {
    add('MET Norway', 'https://api.met.no/')
    add('ECMWF', 'https://www.ecmwf.int/')
  }
  if (use.air || use.normals || use.sentinelYear) add('Copernicus', 'https://www.copernicus.eu/')
  if (use.observedCloud) add('EUMETSAT', 'https://www.eumetsat.int/')
  if (use.worldCover) add('ESA WorldCover', 'https://esa-worldcover.org/')
  if (use.gibs) add('NASA GIBS', 'https://www.earthdata.nasa.gov/eosdis/science-system-description/eosdis-components/gibs')
  if (use.terrain) add('USGS', 'https://registry.opendata.aws/terrain-tiles/')
  if (use.place === 'geonames') add('GeoNames', 'https://www.geonames.org/')
  if (use.place === 'osm' || use.landmarks || use.footprints) add('OpenStreetMap', OSM)
  if (use.footprints) add('Overture Maps', 'https://docs.overturemaps.org/attribution/')
  if (use.comet) {
    add('COBS', 'https://cobs.si/')
    add('NASA/JPL', 'https://ssd.jpl.nasa.gov/')
  }
  return chips
}

/**
 * Every host the app or the Worker fetches data from, and the credit id that covers it (or why none is needed).
 * `credits.test.ts` fails when the code fetches from a host missing here, so a new source cannot ship uncredited.
 */
export const SOURCE_HOSTS: Record<string, string> = {
  'api.open-meteo.com': 'open-meteo',
  'air-quality-api.open-meteo.com': 'cams',
  'archive-api.open-meteo.com': 'era5',
  'geocoding-api.open-meteo.com': 'geonames',
  'api.met.no': 'met-norway',
  'rain.cabri.org.il': 'cabri',
  'ims.gov.il': 'ims',
  'api.ims.gov.il': 'ims',
  'view.eumetsat.int': 'eumetsat',
  'earth-search.aws.element84.com': 'land (Sentinel-2)',
  'planetarycomputer.microsoft.com': 'land (WorldCover)',
  'ai4edataeuwest.blob.core.windows.net': 'land (WorldCover)',
  'gibs.earthdata.nasa.gov': 'land (GIBS)',
  's3.amazonaws.com': 'terrain',
  'nominatim.openstreetmap.org': 'nominatim',
  'overpass-api.de': 'landmarks',
  'overpass.kumi.systems': 'landmarks',
  'overpass.private.coffee': 'landmarks',
  'cobs.si': 'comet',
  'ssd.jpl.nasa.gov': 'comet',
  'api.rainviewer.com': 'overhead page (RainViewer)',
  'tilecache.rainviewer.com': 'overhead page (RainViewer)',
  'tiles.openfreemap.org': 'overhead page (OpenMapTiles, OpenStreetMap)',
  'api.wheretheiss.at': 'none: wheretheiss.at states no attribution or terms (checked 1 Dec 2026)',
}

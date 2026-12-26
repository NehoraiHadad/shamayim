import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Attribution } from './Attribution'
import type { CreditUse } from './credits'

const NONE: CreditUse = {
  year: 2026, forecast: 'open-meteo', ims: [], air: false, normals: false, observedCloud: false, sentinelYear: null,
  worldCover: false, gibs: false, terrain: false, place: null, landmarks: false, footprints: false, comet: false,
}
const markup = (use: Partial<CreditUse> = {}, props: Partial<Parameters<typeof Attribution>[0]> = {}) =>
  renderToStaticMarkup(createElement(Attribution, { facts: null, use: { ...NONE, ...use }, ...props }))
/** The footer's text, tags out (links and <bdi> wrappers checked separately). */
const render = (use: Partial<CreditUse> = {}, props: Partial<Parameters<typeof Attribution>[0]> = {}) =>
  markup(use, props).replace(/<[^>]+>/g, '')

describe('the footer', () => {
  it('ends with who made the app, linked to their site', () => {
    expect(render()).toMatch(/פותח ע״י נהוראי$/)
    expect(markup()).toContain('<a href="https://nehoraihadad.com/" target="_blank" rel="noreferrer">')
  })

  it('heads the sources and credits Open-Meteo, DWD and ECMWF as their terms ask', () => {
    const html = render()
    expect(html).toContain('מקורות המידע')
    expect(html).toContain('Weather data by Open-Meteo.com')
    expect(markup()).toContain('<a href="https://open-meteo.com/" target="_blank" rel="noreferrer"><bdi>Weather data by Open-Meteo.com</bdi></a>')
    expect(markup()).toContain('<bdi>Datenbasis: Deutscher Wetterdienst</bdi>')
    expect(html).toContain('Datenbasis: Deutscher Wetterdienst')
    expect(html).toContain('© 2026 European Centre for Medium-Range Weather Forecasts (ECMWF)')
    expect(html).toContain('ECMWF אינו אחראי לטעויות')
  })

  it('credits the IMS first, prominently, with both disclaimers its terms require, for observations too', () => {
    const html = render({ ims: ['observations'] })
    expect(html.indexOf('השירות המטאורולוגי')).toBeLessThan(html.indexOf('Open-Meteo'))
    expect(html).toContain('(תצפיות התחנות). השירות המטאורולוגי אינו נושא באחריות כלשהי למידע ולשימוש בו, ואינו צד לפרסומו.')
    expect(render({ ims: ['observations', 'city', 'inca'] })).toContain('(תצפיות התחנות, התחזית העירונית, מודל INCA)')
    expect(render()).not.toContain('השירות המטאורולוגי אינו')
  })

  it('gives the Copernicus sources their year and the licence\'s disclaimer', () => {
    const html = render({ air: true, normals: true, sentinelYear: '2026', worldCover: true })
    expect(html).toContain('Generated using Copernicus Atmosphere Monitoring Service information 2026')
    expect(html).toContain('Generated using Copernicus Climate Change Service information 2026')
    expect(html).toContain('Contains modified Copernicus Sentinel data 2026')
    expect(html).toContain('© ESA WorldCover project 2021')
    expect(html).toContain('הנציבות האירופית ו־ECMWF אינם אחראים')
    expect(render()).not.toContain('הנציבות האירופית')
  })

  it('credits EUMETSAT, NASA GIBS, the terrain, the place search, OSM and COBS only when used', () => {
    const all = render({ observedCloud: true, gibs: true, terrain: true, place: 'geonames', landmarks: true, footprints: true, comet: true })
    for (const text of ['Contains modified EUMETSAT Meteosat product 2026', 'GIBS של NASA', 'U.S. Geological Survey',
      'Location data based on GeoNames', '© OpenStreetMap contributors', 'Microsoft under the Open Database License',
      'COBS Comet Observation Database', 'CC BY-NC-SA 4.0', 'NASA/JPL']) expect(all).toContain(text)
    const none = render()
    for (const text of ['EUMETSAT', 'GIBS', 'Geological', 'GeoNames', 'OpenStreetMap', 'COBS']) expect(none).not.toContain(text)
    expect(markup({ place: 'osm' })).toContain('המקום: <a href="https://www.openstreetmap.org/copyright"')
  })
})

describe('the footer with the backup source', () => {
  it('credits MET Norway and ECMWF instead of Open-Meteo, and says why the forecast has one model', () => {
    const html = render({ forecast: 'met-norway', air: true }, { fallback: { kind: 'met-norway' } })
    expect(markup({ forecast: 'met-norway' })).toContain('<a href="https://api.met.no/" target="_blank" rel="noreferrer"><bdi>Data from MET Norway</bdi></a>')
    expect(html).not.toContain('Deutscher Wetterdienst')
    expect(html).toContain('Copernicus Atmosphere Monitoring Service')
    expect(html).toContain('התחזית ממקור חלופי: מודל אירופי אחד (ECMWF דרך MET Norway)')
    expect(html).not.toContain('שני מודלים')
  })

  it('names the IMS city that gave the rain chance and gusts', () => {
    const html = render({ forecast: 'met-norway', ims: ['city'] }, { fallback: { kind: 'met-norway', ims: { name: 'בית שאן', km: 17 } } })
    expect(html).toContain('(התחזית העירונית). השירות המטאורולוגי אינו נושא באחריות')
    expect(html).toContain('וסיכוי הגשם, הרוח והמשבים מהתחזית של השירות המטאורולוגי לבית שאן.')
  })

  it('says when the rain chance is not known', () => {
    expect(render({ forecast: 'met-norway' }, { fallback: { kind: 'met-norway', noRainChance: true, noGusts: true } }))
      .toContain('אין כרגע נתון על סיכוי הגשם.')
  })

  it('keeps the two-model note for an ordinary forecast', () => {
    expect(render()).toContain('התחזית משלבת שני מודלים אירופיים')
  })
})

describe('the footer\'s layout', () => {
  it('shows the source names as linked chips, deduplicated, and folds the full wording into "פרטים ורישיונות"', () => {
    const html = markup({ ims: ['observations'], air: true, normals: true, sentinelYear: '2026', landmarks: true, footprints: true })
    expect(html).toContain('<a href="https://open-meteo.com/" target="_blank" rel="noreferrer"><bdi>Open-Meteo.com</bdi></a>')
    expect(html.match(/<bdi>Copernicus<\/bdi>/g)).toHaveLength(1)
    expect(html.match(/<bdi>OpenStreetMap<\/bdi>/g)).toHaveLength(1)
    expect(html).toMatch(/<details[^>]*><summary>פרטים ורישיונות<\/summary>/)
    expect(html.indexOf('Generated using Copernicus')).toBeGreaterThan(html.indexOf('<details'))
  })

  it('keeps the IMS credit and its disclaimers visible, outside the folded details', () => {
    const html = markup({ ims: ['observations'] })
    const visible = html.slice(0, html.indexOf('<details'))
    expect(visible).toContain('שאינו נושא באחריות למידע ולשימוש בו ואינו צד לפרסומו')
    expect(markup().slice(0, markup().indexOf('<details'))).not.toContain('שאינו נושא באחריות')
  })
})

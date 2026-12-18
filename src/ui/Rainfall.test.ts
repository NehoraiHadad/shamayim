import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { readRainfall } from '../data/rainfall'
import { rainfallUrl } from '../data/weatherApi'
import { Rainfall } from './Rainfall'

const now = Date.parse('2026-12-12T08:30:00Z')
const ims = { station: 'כברי', distanceKm: 0.2, observedAt: '2026-12-12T08:10:00Z', hourMm: null, last24hMm: 0, last72hMm: 8 }
const cabri = { station: 'יחיעם', distanceKm: 3, date: '2026-12-11', dayMm: null, trace: true, monthMm: 2, seasonMm: 5,
  url: 'https://rain.cabri.org.il/Cabri/Date/11/12/2026' }
const data = { ims, cabri, status: { ims: 'ok', cabri: 'ok' } }

it('keeps measured zero, trace and absent readings distinct and reports the Israel clock', () => {
  const report = readRainfall({ rainfall: data }, now)
  expect(report).toEqual(data)
  const markup = renderToStaticMarkup(createElement(Rainfall, { report, retry: () => undefined }))
  for (const text of ['<bdi>0</bdi> מ״מ', 'אין נתון', '10:10', '11.12', 'כברי', 'יחיעם']) expect(markup).toContain(text)
  // The farther gauge's day adds nothing to the nearer IMS one: only its month and season show.
  expect(markup).not.toContain('ביום הדיווח')
  const nearer = renderToStaticMarkup(createElement(Rainfall, { report: { ...data, cabri: { ...cabri, distanceKm: 0.1 } } as never, retry: () => undefined }))
  for (const text of ['ביום הדיווח', 'טיפות בודדות', 'אין לחבר']) expect(nearer).toContain(text)
})

it('leaves out the second source without an error when it alone fails', () => {
  const show = (r: object) => renderToStaticMarkup(createElement(Rainfall, { report: r as never, retry: () => undefined }))
  const cabriDown = show({ ims, cabri: null, status: { ims: 'ok', cabri: 'unavailable' } })
  expect(cabriDown).not.toContain('אינם זמינים')
  expect(cabriDown).not.toContain('ניסיון נוסף')
  expect(show({ ims: null, cabri: null, status: { ims: 'unavailable', cabri: 'unavailable' } })).toContain('ניסיון נוסף')
})

it('drops invalid and expired station reports independently', () => {
  const parse = (values: unknown) => readRainfall({ rainfall: values }, now)
  expect(parse({ ...data, ims: { ...ims, last24hMm: -1 } })).toMatchObject({ ims: null, cabri })
  expect(parse({ ...data, cabri: { ...cabri, url: 'javascript:alert(0)' } })).toMatchObject({ ims, cabri: null })
  expect(readRainfall({ rainfall: data }, now + 80 * 60000)).toMatchObject({ ims: null, cabri })
  expect(readRainfall({ rainfall: data }, now + 3 * 86400_000)).toMatchObject({ ims: null, cabri: null })
  expect(parse(null).status.ims).toBe('unavailable')
  expect(parse({ status: { ims: 'no-coverage' } }).status.ims).toBe('no-coverage')
})

it('uses the configured worker only', () => {
  const args = new URLSearchParams({ latitude: '32', longitude: '35' })
  expect(rainfallUrl(args, '/')).toBe('/v1/rainfall?latitude=32&longitude=35')
  expect(rainfallUrl(args, '')).toBeNull()
})

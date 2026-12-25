import { describe, expect, it } from 'vitest'
import { SHADMOT_MEHOLA, type Place } from '../config/place'
import { isDisplayPath } from './path'
import { displayPath, placeFromLink } from './placeLink'

const search = (path: string) => path.slice(path.indexOf('?'))
const haifa: Place = { id: 'geo:294801', nameHe: 'חיפה', regionHe: 'מחוז חיפה', lat: 32.81841, lon: 34.9885, timezone: 'Asia/Jerusalem',
  elevation: 40, population: 285316, featureCode: 'PPLA', settlementType: 'city', usesGeoNames: true }

describe('the display link', () => {
  it('opens elsewhere as the same place, under an id of its own', () => {
    expect(placeFromLink(search(displayPath(haifa)), [])).toEqual({ ...haifa, id: 'link:32.8184,34.9885', lat: 32.8184 })
  })

  it('is this device\'s own place where it has one there', () => {
    expect(placeFromLink(search(displayPath(SHADMOT_MEHOLA)), [SHADMOT_MEHOLA])).toBe(SHADMOT_MEHOLA)
  })

  it('never carries the exact spot of a GPS place', () => {
    const path = displayPath({ ...haifa, id: 'gps:32.818412,34.988533', lat: 32.818412, lon: 34.988533 })
    expect(path).toContain('lat=32.82&lon=34.99')
    expect(path).not.toMatch(/32\.818|34\.988/)
  })

  it('takes nothing it cannot check', () => {
    expect(placeFromLink('', [])).toBeNull()
    expect(placeFromLink('?name=x&lat=abc&lon=35', [])).toBeNull()
    expect(placeFromLink('?name=x&lat=91&lon=35', [])).toBeNull()
    expect(placeFromLink('?name=x&lat=32&lon=35&tz=Moon/Base', [])).toBeNull()
    const odd = placeFromLink(`?name=${'א'.repeat(200)}&lat=32&lon=35&kind=<b>&code=a%20b&elev=99999&id=shadmot-mehola`, [])!
    expect(odd.id).toBe('link:32.0000,35.0000')
    expect(odd.nameHe).toHaveLength(60)
    expect([odd.settlementType, odd.featureCode, odd.elevation]).toEqual([undefined, undefined, undefined])
  })

  it('knows its address', () => {
    expect([isDisplayPath('/display'), isDisplayPath('/display/'), isDisplayPath('/')]).toEqual([true, true, false])
  })
})

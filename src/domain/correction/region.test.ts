import { describe, expect, it } from 'vitest'
import type { DayPoint, HourPoint } from '../types'
import { applyRegionDailyMin, calmNight, dailyMinAdd, forecastRegion, isRural, regionContext, regionWind } from './region'
import { DAILY_MIN_ADD, DEAD_SEA_WIND, REGIONS } from './regionTables'

const WINTER = 7200

const hour = (time: string, windSpeed: number, cloudCover: number) => ({ time, windSpeed, cloudCover }) as HourPoint
const night = (date: string, windSpeed: number, cloudCover: number) =>
  Array.from({ length: 24 }, (_, h) => hour(`${date}T${String(h).padStart(2, '0')}:00`, windSpeed, cloudCover))
const day = (date: string, tempMin: number) => ({ date, tempMin, tempMax: tempMin + 10 }) as DayPoint

describe('forecast regions', () => {
  it('places towns and villages as the study grouped its stations', () => {
    expect(forecastRegion(32.3465, 35.5325, -175)).toBe('Jordan Valley') // Shadmot Mehola
    expect(forecastRegion(31.2, 35.36, -390)).toBe('Dead Sea and Judean Desert') // Ein Bokek
    expect(forecastRegion(31.25, 34.79, 280)).toBe('Negev') // Beer Sheva
    expect(forecastRegion(29.56, 34.95, 20)).toBe('Arava and Eilat') // Eilat
    expect(forecastRegion(32.08, 34.78, 20)).toBe('Coastal plain') // Tel Aviv
    expect(forecastRegion(31.78, 35.21, 780)).toBe('Mountains (Jerusalem, Samaria, Galilee)') // Jerusalem
    expect(forecastRegion(33.0, 35.75, 900)).toBe('Golan and Hermon')
    expect(forecastRegion(32.6, 35.3, 60)).toBe('Lowlands, valleys and inland') // Afula
  })

  it('tells villages from towns, and admits not knowing', () => {
    expect(isRural({ settlementType: 'village', population: 700 })).toBe(true)
    expect(isRural({ settlementType: 'city' })).toBe(false)
    expect(isRural({ settlementType: 'town', population: 4000 })).toBe(false)
    expect(isRural({ featureCode: 'PPLA' })).toBe(false)
    expect(isRural({ featureCode: 'PPL', population: 900 })).toBe(true)
    expect(isRural({ featureCode: 'PPL', population: 0 })).toBeNull()
    expect(isRural({ featureCode: 'PPL', population: 30000 })).toBe(false)
    expect(isRural({})).toBeNull()
  })
})

describe('Dead Sea wind', () => {
  const deadSea = regionContext({ lat: 31.2, lon: 35.36 }, -390)
  it('lifts the shore wind by the table for its lead and standard-time hour', () => {
    // 15 January 20:00 (standard time), forecast the same day.
    const [a, b] = DEAD_SEA_WIND[0][20]
    expect(regionWind(6, '2026-01-15T20:00', '2026-01-15T20:00', WINTER, deadSea)).toBeCloseTo(a + b * 6, 1)
    expect(regionWind(6, '2026-01-15T20:00', '2026-01-15T08:00', WINTER, deadSea)).toBeGreaterThan(6)
  })

  it('leaves every other place, and the heights above the shore, alone', () => {
    const jerusalem = regionContext({ lat: 31.78, lon: 35.21 }, 780)
    const maaleAdummimEast = regionContext({ lat: 31.78, lon: 35.32 }, 500)
    expect(regionWind(12.3, '2026-01-15T20:00', '2026-01-15T08:00', WINTER, jerusalem)).toBe(12.3)
    expect(regionWind(12.3, '2026-01-15T20:00', '2026-01-15T08:00', WINTER, maaleAdummimEast)).toBe(12.3)
    expect(regionWind(12.3, '2026-01-15T20:00', '2026-01-15T08:00', WINTER, null)).toBe(12.3)
  })
})

describe('daily low outside towns', () => {
  const village = regionContext({ lat: 32.3465, lon: 35.5325, settlementType: 'village', population: 700 }, -175)
  const town = regionContext({ lat: 32.79, lon: 35.53, settlementType: 'city' }, -150) // Tiberias
  const unknown = regionContext({ lat: 32.3465, lon: 35.5325 }, -175)
  const jv = REGIONS.indexOf('Jordan Valley')

  it('reads a calm clear night from the hours before dawn', () => {
    expect(calmNight(night('2026-01-15', 4, 10), '2026-01-15', () => WINTER)).toBe(true)
    expect(calmNight(night('2026-01-15', 15, 10), '2026-01-15', () => WINTER)).toBe(false)
    expect(calmNight(night('2026-01-15', 4, 80), '2026-01-15', () => WINTER)).toBe(false)
    expect(calmNight(night('2026-01-15', 4, 10), '2026-01-16', () => WINTER)).toBeNull()
  })

  it('cools a village low by the table: winter, a day ahead, calm or not', () => {
    expect(dailyMinAdd('2026-01-15', 1, true, village)).toBeCloseTo(DAILY_MIN_ADD[1][jv][0][1], 1)
    expect(dailyMinAdd('2026-01-15', 1, false, village)).toBeCloseTo(DAILY_MIN_ADD[1][jv][0][0], 1)
    expect(dailyMinAdd('2026-01-15', 1, true, village)).toBeLessThan(-0.5)
  })

  it('leaves towns, places of unknown kind and regions where it did not help as they were', () => {
    expect(dailyMinAdd('2026-01-15', 1, true, town)).toBe(0)
    expect(dailyMinAdd('2026-01-15', 1, true, unknown)).toBe(0)
    const jerusalemVillage = regionContext({ lat: 31.78, lon: 35.21, settlementType: 'village' }, 780)
    expect(dailyMinAdd('2026-01-15', 1, true, jerusalemVillage)).toBe(0)
  })

  it('moves only the days whose night it can read', () => {
    const hours = night('2026-01-16', 3, 5)
    const days = [day('2026-01-15', 8), day('2026-01-16', 8)]
    const out = applyRegionDailyMin(days, hours, '2026-01-15', () => WINTER, village)
    expect(out[0]).toBe(days[0])
    expect(out[1].tempMin).toBeCloseTo(8 + dailyMinAdd('2026-01-16', 1, true, village), 1)
    expect(applyRegionDailyMin(days, hours, '2026-01-15', () => WINTER, town)).toBe(days)
  })
})

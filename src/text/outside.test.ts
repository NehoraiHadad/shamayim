import { expect, it } from 'vitest'
import { makeForecast, TODAY } from '../test/makeForecast'
import { outsideNow } from './outside'

const at = (hour: string, over = {}) => {
  const f = makeForecast([{ max: 20, min: 10 }, { max: 26, min: 15 }, { max: 24, min: 14 }], () => 30)
  f.air = f.air!.map((a) => ({ ...a, uv: 6.2 }))
  f.current = { ...f.current, time: `${TODAY}T${hour}`, isDay: true, windSpeed: 12.4, windDirection: 270, humidity: 25, ...over }
  return outsideNow(f, `${TODAY}T${hour}`)
}

it('gives each figure with what it means, the wind by the side it comes from', () => {
  expect(at('12:00')).toMatchObject([
    { id: 'wind', value: '12 קמ״ש', note: 'מערבית', toward: 90 },
    { id: 'humidity', note: 'יבש' },
    { id: 'uv', value: '6', note: 'גבוהה' },
    { id: 'air', value: 'נקי' },
  ])
})

it('at night the sun is the next sunrise, and a calm has no side', () => {
  const night = at('22:00', { isDay: false, windSpeed: 1 })
  expect(night.find((f) => f.id === 'sun')).toMatchObject({ note: 'מחר' })
  expect(night.some((f) => f.id === 'uv')).toBe(false)
  expect(night[0]).toMatchObject({ value: 'שקט' })
  expect(night[0].toward).toBeUndefined()
})

it('says nothing about now from data of another hour, and leaves out an unknown humidity', () => {
  expect(at('12:00', { time: `${TODAY}T08:00` })).toEqual([])
  expect(at('12:00', { humidity: null }).some((f) => f.id === 'humidity')).toBe(false)
})

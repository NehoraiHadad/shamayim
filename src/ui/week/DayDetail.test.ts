import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { makeForecast } from '../../test/makeForecast'
import { DayDetail } from './DayDetail'

it('renders the daylight value with the sunrise isolate first for a sub-zero forecast', () => {
  const forecast = makeForecast([{ max: -1, min: -5 }])
  const day = forecast.days[0]
  const markup = renderToStaticMarkup(createElement(DayDetail, {
    day, forecast, now: `${day.date}T09:00`, nextDate: undefined,
  }))

  expect(markup).toContain('<dt>אור יום</dt><dd>\u206605:40\u2069–\u206619:45\u2069</dd>')
})

it.each([
  { rain: false, probability: 60, label: 'שלג', value: '60%' },
  { rain: true, probability: 60, label: 'גשם ושלג', value: '60%' },
  { rain: false, probability: null, label: 'שלג', value: 'אין נתון על הסיכוי' },
])('describes $label without presenting its water equivalent as a rain total', ({ rain, probability, label, value }) => {
  const forecast = makeForecast([{ max: 2, min: -5, code: 73,
    hour: (hour) => ({ weatherCode: rain && hour >= 12 ? 63 : 73 }) }])
  const day = { ...forecast.days[0], precipProbMax: probability, precipSum: 4 }
  const markup = renderToStaticMarkup(createElement(DayDetail, {
    day, forecast, now: `${day.date}T09:00`, nextDate: undefined,
  }))

  expect(markup).toContain(`<dt>${label}</dt><dd>${value}</dd>`)
})

it('claims no agreement and no gusts it does not have with the backup source’s single model', () => {
  const normal = makeForecast([{ max: 20, min: 10 }])
  const day = normal.days[0]
  const render = (forecast: typeof normal) =>
    renderToStaticMarkup(createElement(DayDetail, { day, forecast, now: `${day.date}T09:00`, nextDate: undefined }))
  expect(render(normal)).toContain('תחזית יציבה')
  expect(render(normal)).toContain('משבים עד')

  const single = { ...normal, models: ['ecmwf_ifs025'], fallback: { kind: 'met-norway' as const, noGusts: true as const } }
  const html = render(single)
  expect(html).not.toContain('תחזית יציבה')
  expect(html).not.toContain('meter')
  expect(html).toContain('<dt>רוח</dt><dd>אין נתון על המשבים</dd>')
  // Beyond the horizon the day is still marked as unsteady: that does not rest on two models.
  expect(renderToStaticMarkup(createElement(DayDetail, { day: { ...day, lowConfidence: true, confidence: 'low' }, forecast: single,
    now: `${day.date}T09:00`, nextDate: undefined }))).toContain('תחזית לא יציבה')
})

it('words the air by the day\'s 24-hour PM10 mean, and names a short plume at noon beside it', () => {
  // Three plume hours of 400 on a 40 µg/m³ day: a mean of 85, "סביר" (it read "אובך כבד" from the peak).
  const forecast = makeForecast([{ max: 25, min: 15 }], (_, h) => (h >= 12 && h < 15 ? 400 : 40))
  const day = forecast.days[0]
  const markup = renderToStaticMarkup(createElement(DayDetail, { day, forecast, now: `${day.date}T09:00`, nextDate: undefined }))
  expect(markup).toContain('<dt>אוויר</dt><dd>סביר, אובך קל בצהריים</dd>')
})

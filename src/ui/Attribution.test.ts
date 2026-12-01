import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { Attribution } from './Attribution'

describe('the footer credit for the IMS forecasts', () => {
  it('is shown, with the IMS terms’ disclaimer, only when they were blended in', () => {
    const used = renderToStaticMarkup(createElement(Attribution, { facts: null, withAir: false, withIms: true }))
    expect(used).toContain('חלק מנתוני התחזית')
    expect(used).toContain('השירות אינו אחראי למידע ואינו צד לפרסומו')
    const not = renderToStaticMarkup(createElement(Attribution, { facts: null, withAir: false }))
    expect(not).not.toContain('חלק מנתוני התחזית')
    expect(not).toContain('תצפיות לכיול')
  })
})

describe('the footer with the backup source', () => {
  const render = (props: Partial<Parameters<typeof Attribution>[0]>) =>
    renderToStaticMarkup(createElement(Attribution, { facts: null, withAir: false, ...props }))

  it('credits MET Norway under CC BY 4.0 instead of Open-Meteo, and says why the forecast has one model', () => {
    const html = render({ fallback: { kind: 'met-norway' }, withAir: true })
    expect(html).toContain('נתונים: <a href="https://api.met.no/"')
    expect(html).toContain('CC BY 4.0')
    expect(html).not.toContain('DWD ICON')
    expect(html).toContain('איכות האוויר: <a href="https://open-meteo.com/"')
    expect(html).toContain('התחזית ממקור חלופי: מודל אירופי אחד (ECMWF דרך MET Norway)')
    expect(html).not.toContain('שני מודלים')
    expect(html).not.toContain('חלק מנתוני התחזית')
  })

  it('credits the IMS, with its terms’ disclaimer, when its city forecast gave the rain chance and gusts', () => {
    const html = render({ fallback: { kind: 'met-norway', ims: { name: 'בית שאן', km: 17 } } })
    expect(html).toContain('(התחזית העירונית). השירות אינו אחראי למידע ואינו צד לפרסומו')
    expect(html).toContain('וסיכוי הגשם והמשבים מהתחזית של השירות המטאורולוגי לבית שאן.')
  })

  it('says when the rain chance is not known', () => {
    expect(render({ fallback: { kind: 'met-norway', noRainChance: true, noGusts: true } })).toContain('אין כרגע נתון על סיכוי הגשם.')
  })

  it('keeps the two-model note for an ordinary forecast', () => {
    expect(render({})).toContain('התחזית משלבת שני מודלים אירופיים')
  })
})

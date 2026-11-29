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

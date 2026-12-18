import { describe, expect, it } from 'vitest'
import { atHeight, fetchNormalsYears, normalsQuery, reduceNormals, snapNormalsQuery, YEARS } from '../src/normals'

function archive() {
  const time = Array.from({ length: 366 }, (_, i) => new Date(Date.UTC(2000, 0, i + 1)).toISOString().slice(0, 10))
  return { elevation: -249, daily: {
    time, temperature_2m_max: time.map((): number | null => 0),
    temperature_2m_min: time.map((): number | null => 10), wind_gusts_10m_max: time.map(() => 40),
  } }
}

describe('climate reduction', () => {
  it('asks for the snapped cell\'s daily columns, the dates added per year', () => {
    const q = new URLSearchParams(normalsQuery(snapNormalsQuery('latitude=31.1634&longitude=35.5478')))
    expect(Object.fromEntries(q)).toEqual({ latitude: '31.2', longitude: '35.5', timezone: 'auto', wind_speed_unit: 'kmh',
      daily: 'temperature_2m_max,temperature_2m_min,wind_gusts_10m_max' })
    expect(snapNormalsQuery('latitude=-0.04&longitude=35')).toBe('latitude=0&longitude=35')
  })

  it('takes every third year of 1991–2020, centred on the period\'s middle', () => {
    expect(YEARS).toHaveLength(10)
    expect(YEARS[0]).toBe(1992)
    expect(YEARS.at(-1)).toBe(2019)
    expect(YEARS.reduce((a, b) => a + b) / YEARS.length).toBe(2005.5)
  })

  it('merges one request per year, and passes the first refusal on as it is', async () => {
    const asked: string[] = []
    const year = (y: number) => ({ elevation: 700, daily: { time: [`${y}-01-01`, `${y}-01-02`],
      temperature_2m_max: [10, 11], temperature_2m_min: [2, 3], wind_gusts_10m_max: [30, 40] } })
    const ok = await fetchNormalsYears('https://a.test/v1/archive?x=1', async (u) => {
      asked.push(u)
      return new Response(JSON.stringify(year(Number(/start_date=(\d{4})/.exec(u)![1]))))
    })
    expect(asked).toHaveLength(10)
    expect(asked[0]).toBe('https://a.test/v1/archive?x=1&start_date=1992-01-01&end_date=1992-12-31')
    const merged = await ok.json() as { elevation: number; daily: { time: string[]; temperature_2m_max: number[] } }
    expect(merged.elevation).toBe(700)
    expect(merged.daily.time).toHaveLength(20)
    expect(merged.daily.time[2]).toBe('1995-01-01')
    expect(merged.daily.temperature_2m_max).toHaveLength(20)
    const refused = await fetchNormalsYears('https://a.test/v1/archive?x=1', async (u) => u.includes('2001')
      ? new Response('{"error":true,"reason":"Minutely API request limit exceeded"}', { status: 429 })
      : new Response(JSON.stringify(year(1992))))
    expect(refused.status).toBe(429)
    const errorBody = await fetchNormalsYears('u?', async () => new Response('{"error":true,"reason":"overloaded"}'))
    expect(errorBody.status).toBe(503)
  })

  it('moves the cell\'s temperatures to the place\'s height, the gusts left as they are', () => {
    const table = JSON.parse(reduceNormals(JSON.stringify(archive())))
    const moved = JSON.parse(atHeight(JSON.stringify(table), 751)) // 1000 m above the cell's −249 m
    expect(moved.tempMax[0]).toBe(-7)
    expect(moved.tempMin[0]).toBe(6.5)
    expect(moved.gustMax[0]).toBe(40)
    expect(moved.elevation).toBe(751)
    expect(moved.cellElevation).toBe(-249)
    expect(atHeight('not json', 5)).toBe('not json')
  })

  it('keeps 366 leap-calendar slots, including February 29', () => {
    const raw = archive()
    raw.daily.temperature_2m_max[59] = 15
    const table = JSON.parse(reduceNormals(JSON.stringify(raw)))
    expect(table.period).toEqual([1991, 2020])
    expect(table.windowDays).toBe(15)
    expect(table.elevation).toBe(-249)
    for (const key of ['tempMax', 'tempMaxSd', 'tempMin', 'gustMax', 'gustMaxSd']) expect(table[key]).toHaveLength(366)
    expect(table.tempMax[59]).toBe(1)
    expect(table.tempMax[66]).toBe(1)
    expect(table.tempMax[67]).toBe(0)
  })

  it('wraps January 1 through December 25, calculates population sd and skips nulls per column', () => {
    const raw = archive()
    raw.daily.temperature_2m_max[359] = 30
    raw.daily.temperature_2m_max[1] = null
    raw.daily.temperature_2m_min[1] = null
    const table = JSON.parse(reduceNormals(JSON.stringify(raw)))
    expect(table.tempMax[0]).toBe(2.1)
    expect(table.tempMaxSd[0]).toBe(7.7)
    expect(table.tempMin[0]).toBe(10)
    expect(table.gustMax[0]).toBe(40)
    expect(table.gustMaxSd[0]).toBe(0)
  })

  it('maps March 1 of non-leap years to slot 60 and weights every sample', () => {
    const raw = archive()
    raw.daily.time.push('2001-03-01')
    raw.daily.temperature_2m_max.push(32)
    raw.daily.temperature_2m_min.push(10)
    raw.daily.wind_gusts_10m_max.push(40)
    const table = JSON.parse(reduceNormals(JSON.stringify(raw)))
    expect(table.tempMax[67]).toBe(2)
    expect(table.tempMax[68]).toBe(0)
  })

  it('refuses malformed or empty climate data', () => {
    expect(() => reduceNormals('{}')).toThrow()
    const raw = archive()
    raw.daily.temperature_2m_max.fill(null)
    expect(() => reduceNormals(JSON.stringify(raw))).toThrow()
  })
})

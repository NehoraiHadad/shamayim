import { readFileSync, writeFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { adapted, PLACES, RECORDED_AT, type PlaceName } from './metnoCases'

/**
 * The app's contract fixtures (`src/test/fixtures/forecast-fallback-*.json`, read by
 * `src/data/openMeteo/fallbackContract.test.ts`) are the adapter's answers for the recorded MET and IMS fixtures. This
 * test fails when they drift from the adapter; regenerate them with
 * `cd worker && UPDATE_FALLBACK_FIXTURES=1 npx vitest run test/metnoFixtures.test.ts`.
 */
const update = Boolean(process.env.UPDATE_FALLBACK_FIXTURES)

it.each(Object.keys(PLACES) as PlaceName[])('src/test/fixtures/forecast-fallback-%s.json matches the adapter', (name) => {
  const file = new URL(`../../src/test/fixtures/forecast-fallback-${name}.json`, import.meta.url)
  const expected = {
    _generated: `By worker/test/metnoFixtures.test.ts: the MET Norway fallback's answer (worker/src/metnoAdapter.ts) for ` +
      `worker/test/fixtures/${PLACES[name].met} and ${PLACES[name].ims}, at ${new Date(RECORDED_AT).toISOString()}, ` +
      'timezone Asia/Jerusalem, 7 days. Regenerate: cd worker && UPDATE_FALLBACK_FIXTURES=1 npx vitest run test/metnoFixtures.test.ts',
    ...adapted(name).body,
  }
  const text = `${JSON.stringify(expected, null, 1)}\n`
  if (update) writeFileSync(file, text)
  expect(new TextDecoder().decode(readFileSync(file))).toBe(text)
})

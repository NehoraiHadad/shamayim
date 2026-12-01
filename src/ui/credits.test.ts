import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SOURCE_HOSTS } from './credits'

const ROOT = join(__dirname, '..', '..')
/** Where the app and the Worker fetch data from. */
const DIRS = ['src/data', 'src/events', 'src/astro', 'src/ui', 'worker/src']

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path)
    // credits.ts is the registry itself: its links are credits, not fetches.
    return /\.tsx?$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== 'credits.ts' ? [path] : []
  })
}

/** Hosts in URL string literals on code lines (not in comments or links shown to the reader). */
function fetchedHosts(): Map<string, string> {
  const found = new Map<string, string>()
  for (const file of DIRS.flatMap((d) => files(join(ROOT, d)))) {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const code = line.trim()
      if (code.startsWith('*') || code.startsWith('//') || code.startsWith('/*') || /href=|link\(/.test(code)) continue
      for (const [, host] of code.matchAll(/['"`]https:\/\/([a-z0-9.-]+\.[a-z]{2,})/g)) {
        if (!found.has(host)) found.set(host, file.slice(ROOT.length + 1))
      }
    }
  }
  return found
}

/** Hosts that are not data sources: the app's own, an internal cache key, and licence pages only linked to. */
const NOT_SOURCES = new Set(['shamayim.nehoraihadad.com', 'synthetic.invalid', 'budget.shamayim',
  'creativecommons.org', 'opendatacommons.org'])

describe('every data source has a credit decision', () => {
  it('lists each host the code fetches from in SOURCE_HOSTS (add a credit in credits.ts for a new source)', () => {
    const missing = [...fetchedHosts()].filter(([host]) => !(host in SOURCE_HOSTS) && !NOT_SOURCES.has(host))
      .map(([host, file]) => `${host} (${file})`)
    expect(missing).toEqual([])
  })
})

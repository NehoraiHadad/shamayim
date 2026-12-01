#!/usr/bin/env node
/**
 * Reads the feedback reports the Worker keeps in KV (worker/src/feedback.ts), newest first.
 *
 *   CLOUDFLARE_API_TOKEN=… node scripts/feedback.mjs            # the last 30 days, as a readable list
 *   node scripts/feedback.mjs --days 7 --kind bug               # only bugs of the last week
 *   node scripts/feedback.mjs --json > feedback.json            # everything, one JSON array, for analysis
 *
 * The token needs "Workers KV Storage: Read". The account is the token's only account, or CLOUDFLARE_ACCOUNT_ID.
 */
import { readFileSync } from 'node:fs'

const API = 'https://api.cloudflare.com/client/v4'
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : fallback
}
const days = Number(option('days', flag('json') ? 3650 : 30))
const kind = option('kind', null)

const toml = readFileSync(new URL('../worker/wrangler.toml', import.meta.url), 'utf8')
const namespace = toml.match(/binding = "LIVE"\s*\nid = "([0-9a-f]+)"/)?.[1]
const headers = process.env.CLOUDFLARE_API_TOKEN ? { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } : {}

async function api(path) {
  const res = await fetch(`${API}${path}`, { headers })
  if (!res.ok) throw new Error(`${res.status} ${path}: ${(await res.text()).slice(0, 200)}`)
  return res
}

const account = process.env.CLOUDFLARE_ACCOUNT_ID ?? (await (await api('/accounts')).json()).result[0].id
const base = `/accounts/${account}/storage/kv/namespaces/${namespace}`

const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10)
const keys = []
let cursor = ''
do {
  const page = await (await api(`${base}/keys?prefix=feedback:&limit=1000${cursor ? `&cursor=${cursor}` : ''}`)).json()
  keys.push(...page.result)
  cursor = page.result_info?.cursor ?? ''
} while (cursor)

const wanted = keys
  .filter((k) => k.name.slice('feedback:'.length, 'feedback:'.length + 10) >= since)
  .filter((k) => !kind || k.metadata?.kind === kind)
  .sort((a, b) => b.name.localeCompare(a.name))

const reports = []
for (const key of wanted) reports.push(await (await api(`${base}/values/${encodeURIComponent(key.name)}`)).json())

if (flag('json')) {
  console.log(JSON.stringify(reports, null, 2))
} else {
  const label = { bug: '🐞 תקלה', idea: '☀️ רעיון', other: '💬 אחר' }
  for (const r of reports) {
    const c = r.context ?? {}
    console.log(`\n${label[r.kind] ?? r.kind} · ${r.receivedAt}${r.country ? ` · ${r.country}` : ''}${r.contact ? ` · ${r.contact}` : ''}`)
    console.log(r.text)
    if (r.context) {
      console.log(`  ${c.placeName ?? ''} (${c.lat},${c.lon}) · ${c.appTime ?? ''}${c.sceneAt ? ` · scene ${c.sceneAt}` : ''} · ${c.source} ${c.status}/${c.freshness}`)
      console.log(`  ${c.screen} ${c.standalone ? 'app' : 'browser'} · build ${c.build} · ${c.userAgent}`)
    }
  }
  console.log(`\n${reports.length} reports since ${since}${kind ? ` (${kind})` : ''}`)
}

#!/usr/bin/env node
/**
 * Reads the feedback reports the Worker keeps in KV (worker/src/feedback.ts), newest first.
 *
 *   CLOUDFLARE_API_TOKEN=… node scripts/feedback.mjs            # the last 30 days, as a readable list
 *   node scripts/feedback.mjs --days 7 --kind bug               # only bugs of the last week
 *   node scripts/feedback.mjs --json > feedback.json            # everything, one JSON array, for analysis
 *
 * Credentials: CLOUDFLARE_API_TOKEN if set (it needs "Workers KV Storage: Read"), else the login of the Worker's own
 * wrangler (`cd worker && npx wrangler login`, read with `wrangler auth token`). The account is the first one the
 * credentials see, or CLOUDFLARE_ACCOUNT_ID.
 */
import { execSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const API = 'https://api.cloudflare.com/client/v4'
const args = process.argv.slice(2)
const flag = (name) => args.includes(`--${name}`)
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`)
  return at >= 0 ? args[at + 1] : fallback
}
const days = Number(option('days', flag('json') ? 3650 : 30))
const kind = option('kind', null)

/** The Worker's config; its folder is where `wrangler` keeps the login (a file URL, not a folder's: `architecture.test.ts`). */
const TOML = new URL('../worker/wrangler.toml', import.meta.url)
const toml = readFileSync(TOML, 'utf8')
const namespace = toml.match(/binding = "LIVE"\s*\nid = "([0-9a-f]+)"/)?.[1]

/** The request headers: the API token from the environment, else whatever `wrangler login` left (OAuth, or a global key). */
function credentials() {
  if (process.env.CLOUDFLARE_API_TOKEN) return { Authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` }
  let out
  try {
    out = execSync('npx wrangler auth token --json', { cwd: dirname(fileURLToPath(TOML)), encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'] })
  } catch (error) {
    throw new Error(`No Cloudflare credentials: set CLOUDFLARE_API_TOKEN, or run \`cd worker && npx wrangler login\` first.\n${error.stderr ?? error.message}`)
  }
  const auth = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1))
  if (auth.token) return { Authorization: `Bearer ${auth.token}` }
  if (auth.key && auth.email) return { 'X-Auth-Key': auth.key, 'X-Auth-Email': auth.email }
  throw new Error(`wrangler auth token gave no token (type ${auth.type ?? 'unknown'})`)
}
const headers = credentials()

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

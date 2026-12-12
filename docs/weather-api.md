# Shamayim weather API v1

Use the same host as the app. These read-only routes are separate from the app's feedback, voting and provider proxy routes. The machine-readable [OpenAPI 3.1 document](/v1/openapi.json) is served by the Worker. Its path is relative to the running service.

| GET | Response |
| --- | --- |
| `/v1/rainfall` | Rolling IMS measurements and the Cabri daily report |
| `/v1/weather` | The same measurements plus nearby IMS city and INCA forecasts for the next 24 hours and a local temperature anomaly |
| `/v1/openapi.json` | Schema and operations, no query parameters |

## Try locally

Build the app with `npm run build`, then run `npm --prefix worker run dev` from the project root. Use the local port Wrangler prints. No provider tokens are needed for rainfall. Local KV starts empty, so forecast and anomaly stay null until populated. The production app uses same-origin calls. For Vite with a separate local Worker, set `VITE_WEATHER_API_BASE=http://localhost:8787` and open the allowed `http://localhost:5173` origin.

```sh
curl 'http://localhost:8787/v1/rainfall?latitude=32.3465&longitude=35.5325'
curl 'http://localhost:8787/v1/weather?latitude=32.3465&longitude=35.5325'
curl 'http://localhost:8787/v1/openapi.json'
```

The data routes require exactly one latitude (−90…90) and longitude (−180…180) in decimal degrees, up to eight fractional digits. The API rounds to four decimals before lookup. Send no other keys. Outside the reporting area the response has no station data. This does not imply dry weather.

```js
async function localRain(base, latitude, longitude) {
  const url = new URL('/v1/rainfall', base)
  url.search = new URLSearchParams({ latitude, longitude })
  const res = await fetch(url, { signal: AbortSignal.timeout(12000) })
  if (!res.ok) throw new Error((await res.json()).reason)
  const { rainfall } = await res.json()
  if (rainfall.status.ims !== 'ok') return null
  const { station, observedAt, last24hMm } = rainfall.ims
  return { station, observedAt, last24hMm }
}
```

## Interpreting a response

- `version` is the string `"1"`. Within v1, clients should accept additional fields. Breaking changes require a new path version. `generatedAt` is the response assembly time in UTC. Use the source timestamps for freshness.
- `rainfall.status.ims` and `rainfall.status.cabri` are independently `ok`, `no-coverage` (no recent reporting station within 15 km), or `unavailable` (provider or data failure). A missing source has a null object. A missing amount is null. Numeric 0 is a measured zero. Distances are in km to each source's own nearest reporting station.
- [Israel Meteorological Service](https://ims.gov.il/he/Realtimeandaccumulatedobservations) supplies preliminary rolling totals ending at `observedAt` (UTC). `hourMm`, `last24hMm` and `last72hMm` are millimetres over 1, 24 and 72 hours. Readings older than 75 minutes are excluded at lookup.
- [Cabri / משקעים](https://rain.cabri.org.il/) supplies calendar totals through `date` (Israel date, up to two days old). `dayMm`, `monthMm` and `seasonMm` are reported totals. Show `trace: true` as trace precipitation. `url` links to the specific report. The network includes volunteers and some IMS readings. Do not sum across networks or windows.
- `forecast` is null for a missing or expired run. Its `points` are within 12 km, nearest first, with each source's own time steps, UTC times and nullable Celsius, relative humidity (%) and wind (km/h). An empty list means no nearby steps. These are IMS forecasts before the app combines models.
- `anomaly` is null without sufficient recent station evidence. Otherwise `anomalyC` is a weighted forecast-minus-observed residual beyond the usual model error in °C. It is a correction input. Never present it as the current temperature.
- Credit the Israel Meteorological Service and Cabri wherever their values appear, link to each report and retain the IMS disclaimer. IMS is neither responsible for the data or its use nor a party to its publication. Verify redistribution terms before enabling external consumers. The feeds used by the public websites may change without notice.

## Access and operations

- A server client can send GET without an Origin. No secret or user identity is required. For a browser integration, list the exact origin in `PUBLIC_API_ORIGINS` (comma separated, empty by default). This grants no access to the other routes. CORS does not authenticate a client. Do not put private data on these routes.
- The two data reads share a per-network limit of 60 requests per minute per Cloudflare location (IPv4 address or IPv6 /64). The OpenAPI document is independent. The limiter binding is configured in `worker/wrangler.toml`.
- Public site snapshots are cached per source and coalesced on a cold miss. IMS is cached for 10 minutes and Cabri for 30 minutes. Responses have a five-minute TTL, reduced to a minute for a missing rain provider. Respect Cache-Control. Recheck station timestamps before redisplaying a saved copy.
- Error bodies are `{"error":true,"reason":"…"}` with no-store. Fix the request on 400, 403 or 405. On 429 wait for Retry-After (seconds). Back off on 503. A 200 can still be partial. Monitor each provider's status in addition to HTTP errors.
- Validate locally with `npm --prefix worker test` and `npm test -- src/ui/Rainfall.test.ts`. Before release verify both live feeds and check cold Worker CPU usage. No extra scheduled jobs or database writes are required.

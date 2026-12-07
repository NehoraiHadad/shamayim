# Recorded answers

## EUMETView

Real WMS GetMap answers from `https://view.eumetsat.int/geoserver/ows`, recorded on 29 Nov 2026. They test the PNG
decoder (`src/png.ts`), the cloud-top colour table (`src/cthRamp.ts`) and the sky map (`src/sky.ts`).

| File | Request |
|---|---|
| `clm-20261129T{1400,1415,1430}.png` | `layers=msg_fes:clm`, `format=image/png`, the Worker's area (EPSG:3857 `3650000,3320000,4110000,4050000`, 184×292 px), that slot (UTC) |
| `cth-20261129T{1400,1415,1430}.png` | The same for `msg_fes:cth` |
| `*-20261129T1430-png8.png` | The same with `format=image/png8` (palette images; the cloud-top one is quantised, so the Worker does not use it) |
| `clm-small-1bit.png` | `msg_fes:clm`, `image/png8`, 16×16 px, bbox `3700000,3600000,3740000,3640000`, 14:30 |
| `cth-small-4bit.png` | `msg_fes:cth`, `image/png8`, 24×24 px, bbox `3880000,3800000,3940000,3860000`, 14:30 |
| `clm-small-rgb.png` | `msg_fes:clm`, `image/png`, `transparent=false`, 24×24 px, the same bbox, 14:30 |
| `cth-legend.png` | `request=GetLegendGraphic&layer=msg_fes:cth&format=image/png` |

All GetMap requests also carry `service=WMS&version=1.3.0&styles=&transparent=true&crs=EPSG:3857`. The expected
pixel checksums in `png.test.ts` come from Pillow: `sha256(Image.open(f).convert('RGBA').tobytes())`.

## MET Norway and IMS city forecasts (the forecast fallback)

Recorded on 1 Dec 2026 at 13:48 UTC for the MET Norway fallback (`src/metno.ts`, `src/metnoAdapter.ts`,
`src/imsCityPortal.ts`), with the User-Agent `shamayim-weather/1.0 github.com/NehoraiHadad/shamayim`.

| File | Request |
|---|---|
| `metno-shadmot-mehola.json` | `https://api.met.no/weatherapi/locationforecast/2.0/complete?lat=32.3465&lon=35.5325`, whole answer (`updated_at` 13:19:27Z; `Expires` 13:53:56 GMT, `Last-Modified` 13:23:08 GMT) |
| `metno-eilat.json` | The same for `lat=29.5577&lon=34.9519` (`Expires` 14:20:13 GMT) |
| `ims-city-portal-75.json` | `https://ims.gov.il/he/city_portal/75` (Bet Shean), trimmed to `location_info` and the hourly `forecast_time`, `rain_chance`, `gust_speed`, `wind_speed` |
| `ims-city-portal-31.json` | The same for city 31 (Eilat) |

The app's contract fixtures `src/test/fixtures/forecast-fallback-*.json` are the adapter's answers for these
(`test/metnoFixtures.test.ts`; regenerate with `UPDATE_FALLBACK_FIXTURES=1 npx vitest run test/metnoFixtures.test.ts`).
- `ims-station-366.json`: IMS `/stations/366/data` (Sde Eliyahu), the last eight 10-minute records of 7 Dec 2026 to 17:00 (Israel standard time), channels Rain, TD, RH, TG only (`ground.test.ts`).

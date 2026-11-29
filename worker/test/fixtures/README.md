# Recorded EUMETView answers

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

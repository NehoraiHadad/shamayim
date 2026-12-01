# Credits: every data source and what its terms ask for

Checked on 1 Dec 2026 against each provider's own terms page.

**Where the credits live:**
- The main screen's footer comes from `src/ui/credits.ts`. It shows a source's credit only while the screen shows something from that source.
- The rain map's footer is in `src/ui/overhead/OverheadPage.tsx`.
- Wording that a provider prescribes stays in its own language. The app's own explanations are in Hebrew.

**Footer layout:**
- The IMS credit and both of its disclaimers are always visible, as its terms ask: "prominent and visible".
- Below it is a row of source names as linked chips. These are names, not logos: most of these bodies restrict the use of their logos, and a logo can read as endorsement, which the IMS terms forbid.
- The full wording above is under "פרטים ורישיונות" (`<details>`). OSM's guidelines allow a credit that folds away as long as it is easy to find.

**Rule for a new source:** add its host to `SOURCE_HOSTS` in `src/ui/credits.ts`. If its terms ask for a credit, add the credit there too. `src/ui/credits.test.ts` fails when the code fetches from a host missing from `SOURCE_HOSTS`.

## Sources

| Source | Shown when | Required wording (as used) | Terms |
|---|---|---|---|
| **IMS** (`ims.gov.il`, `api.ims.gov.il`) | Any IMS information is in what is shown. That includes station observations (the live correction), city forecasts, INCA, and the fallback's city | Shown first and in the ink colour: "מקור חלק מהמידע: השירות המטאורולוגי (…). השירות המטאורולוגי אינו נושא באחריות כלשהי למידע ולשימוש בו, ואינו צד לפרסומו." | [Terms of use](https://ims.gov.il/he/termOfuse). The Hebrew text is current; the English page is older. They ask for a prominent, visible credit, no misleading use, and both disclaimers. The credit may be dropped only for processing that cannot be undone without considerable effort; we credit anyway. API use is also under a signed letter of undertaking, whose text is not online. |
| **Open-Meteo** forecast | The forecast is from Open-Meteo | "Weather data by Open-Meteo.com", linked, plus CC BY 4.0 | [Licence](https://open-meteo.com/en/licence). The free API is **non-commercial only** ([terms](https://open-meteo.com/en/terms)). |
| ↳ **DWD ICON** | Same | "Datenbasis: Deutscher Wetterdienst", with a note that the data were changed (we blend and correct them) | [DWD source note templates](https://www.dwd.de/DE/service/rechtliche_hinweise/vorlagen_quellenangabe.html) |
| ↳ **ECMWF IFS** | Same, and in the fallback (MET Norway runs ECMWF) | "© [year] European Centre for Medium-Range Weather Forecasts (ECMWF)", the source link, CC BY 4.0, and that ECMWF accepts no liability for errors or omissions | [ECMWF licence](https://apps.ecmwf.int/datasets/licences/general/) |
| **MET Norway** | Fallback forecast | "Data from MET Norway", linked, CC BY 4.0 | [Licence](https://api.met.no/doc/License) (NLOD 2.0 / CC BY 4.0) and [terms of service](https://api.met.no/doc/TermsOfService): an identifying User-Agent, and respecting `Expires`. |
| **CAMS**, through Open-Meteo air quality | There is air data | "Generated using Copernicus Atmosphere Monitoring Service information [year] (CAMS European air quality forecasts, ENSEMBLE)", plus Open-Meteo | [Open-Meteo air quality API](https://open-meteo.com/en/docs/air-quality-api). See also the Copernicus licence below. |
| **ERA5 (C3S)**, through Open-Meteo archive | The normals are shown | "Generated using Copernicus Climate Change Service information [year] (ERA5)" | [Open-Meteo historical weather API](https://open-meteo.com/en/docs/historical-weather-api) |
| **Copernicus disclaimer** | Any Copernicus source is in use | "הנציבות האירופית ו־ECMWF אינם אחראים לכל שימוש שייעשה במידע של Copernicus או בנתונים שבו." | Copernicus licence §5.1.3. CDS/ADS data has been CC BY 4.0 since July 2025, and ECMWF's "how to acknowledge" page still asks for the line and the disclaimer. |
| **EUMETSAT** Meteosat (cloud mask, cloud-top height) | The satellite's picture shaped the sky; the rain map | "Contains modified EUMETSAT Meteosat product [year]" (CC BY 4.0) | [EUMETSAT data policy](https://www.eumetsat.int/) Art. 6.3, as amended Nov 2025 |
| **Sentinel-2** (Earth Search) | The land's colours come from a Sentinel scene | "Contains modified Copernicus Sentinel data [year of the scene]" | Sentinel data legal notice |
| **ESA WorldCover 2021** | The land cover is in use | "© ESA WorldCover project 2021 / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium" (CC BY 4.0) | [ESA WorldCover data access](https://esa-worldcover.org/en/data-access) |
| **NASA GIBS** | The far land comes from GIBS | The acknowledgement of imagery from NASA's GIBS (ESDIS); NASA asks for this rather than requiring it | [GIBS API docs](https://nasa-gibs.github.io/gibs-api-docs/) |
| **Terrain Tiles** (AWS) | The horizon and the land's heights | "SRTM and GMTED2010 terrain data courtesy of the U.S. Geological Survey; ETOPO1: NOAA" (the sources that cover Israel) | [Tilezen attribution](https://github.com/tilezen/joerd/blob/master/docs/attribution.md) |
| **GeoNames**, through Open-Meteo geocoding | The place came from the search | "Location data based on GeoNames", linked, CC BY 4.0 | [Open-Meteo geocoding API](https://open-meteo.com/en/docs/geocoding-api) |
| **OpenStreetMap** (Nominatim, Overpass, buildings) | A place from Nominatim, landmarks, building footprints | "© OpenStreetMap contributors", linked to /copyright (ODbL) | [OSM attribution guidelines](https://osmfoundation.org/wiki/Licence/Attribution_Guidelines). ODbL is **share-alike** for derived databases. Nominatim also asks for a real User-Agent, at most 1 request a second, and caching. |
| **Overture / Microsoft** building footprints | Footprints are drawn | "Overture Maps Foundation" and "Global ML Building Footprints, Licensed by Microsoft under the Open Database License" | [Overture attribution](https://docs.overturemaps.org/attribution/). Microsoft's own repository now says CDLA Permissive 2.0; Overture's ODbL credit is followed. |
| **COBS** and **NASA/JPL** | A comet line is shown | "COBS Comet Observation Database" (CC BY-NC-SA 4.0, linked) and "NASA/JPL Solar System Dynamics" | [COBS data policy](https://cobs.si/help/data_policy/). It is **non-commercial and share-alike**. |
| **RainViewer** | Rain map | "Weather data by RainViewer", linked | [RainViewer API](https://www.rainviewer.com/api.html). The free tier is **for personal and educational use only**. |
| **OpenFreeMap / OpenMapTiles / OSM** | Rain map's base map | "OpenFreeMap © OpenMapTiles Data from OpenStreetMap", linked | [openfreemap.org](https://openfreemap.org/) |
| **wheretheiss.at** | ISS passes | None stated | [Developer page](https://wheretheiss.at/w/developer) |

## Limits worth knowing

- **Non-commercial only:** Open-Meteo's free API, RainViewer's free tier and COBS. An app with ads, purchases or a store listing would need other terms for all three.
- **Share-alike:** COBS (CC BY-NC-SA) and OSM (ODbL).

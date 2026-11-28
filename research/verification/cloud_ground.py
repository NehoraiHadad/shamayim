"""Cloud blend against IMS observers (visual total cloud, staffed stations), by lead and day/night.

    python3 research/verification/cloud_ground.py            # fetch what is missing (cached), then score
    python3 research/verification/cloud_ground.py --no-fetch

Why: against the MSG mask (cloud_weight.py) IFS alone looked best at night, but the night mask misses low cloud and
fog more often than observers do. This checks the same choice against people looking at the sky.
Observations: IMS hourly archive on data.gov.il (public open data, resource c02e5c7d-...), cld_ttl_cvr in eighths at the
staffed stations Bet Dagan (2520), Zefat Har Kenaan (4640) and Sede Eliyyahu (9375), 2024-01 to the archive's end.
Code 9 (sky obscured) and blanks are dropped; eighths are converted to percent. Times are taken as UTC.
Forecasts: Open-Meteo Previous Runs at the stations' coordinates, cloud_cover at leads 0/1/2/4/6 days.
Night = 15:00-03:00 UTC. Writes results/cloud_ground.json and .md.
"""
from __future__ import annotations

import argparse
import gzip
import json
from datetime import date, timedelta
from pathlib import Path
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import urlopen

import numpy as np
import pandas as pd

HERE = Path(__file__).parent
DATA = HERE / "data" / "cloud_ground"
OUT = HERE / "results"
RESOURCE = "c02e5c7d-0adb-4e04-a941-06e281180294"
STATIONS = {2520: ("Bet Dagan", 32.0073, 34.8138), 4640: ("Zefat Har Kenaan", 32.98, 35.507),
            9375: ("Sede Eliyyahu", 32.439, 35.5106)}
LEADS = {"l0": "cloud_cover", "l1": "cloud_cover_previous_day1", "l2": "cloud_cover_previous_day2",
         "l4": "cloud_cover_previous_day4", "l6": "cloud_cover_previous_day6"}
MODELS = ("icon_seamless", "ecmwf_ifs025")
START = date(2024, 1, 1)
W = np.round(np.arange(0, 1.01, 0.1), 1)


def get(url, tries=8):
    for attempt in range(tries):
        try:
            return urlopen(url, timeout=180).read()
        except HTTPError as e:
            reason = e.read()[:200]
            if e.code == 429:
                wait = 3600 if b"aily" in reason else 300 if b"ourly" in reason else 65  # respect the limit
                print(f"  429 ({reason!r}); waiting {wait} s")
                sleep(wait)
                continue
            raise
        except (URLError, TimeoutError, ConnectionError) as e:
            wait = 30 * 2 ** attempt
            print(f"  network error ({e}); retrying in {wait} s")
            sleep(wait)
    raise RuntimeError("kept refusing")


def fetch_obs():
    DATA.mkdir(parents=True, exist_ok=True)
    for sid in STATIONS:
        for year in range(START.year, date.today().year + 1):
            path = DATA / f"obs_{sid}_{year}.json.gz"
            if path.exists() and year < date.today().year:
                continue
            q = {"resource_id": RESOURCE, "limit": 150000, "fields": "stn_num,time_obs,cld_ttl_cvr,cld_low_cvr",
                 "filters": json.dumps({"stn_num": [str(sid)], "year": [str(year)]})}
            body = get("https://data.gov.il/api/3/action/datastore_search?" + urlencode(q))
            path.write_bytes(gzip.compress(body))
            print(f"  observations {sid} {year}: {len(json.loads(body)['result']['records'])} rows")
            sleep(1)


def fetch_forecasts(end):
    m = date(START.year, START.month, 1)
    while m <= end:
        nxt = (m.replace(day=28) + timedelta(days=4)).replace(day=1)
        stop = min(end, nxt - timedelta(days=1))
        path = DATA / f"fc_{m:%Y-%m}.json.gz"
        if not path.exists():
            q = {"latitude": ",".join(str(v[1]) for v in STATIONS.values()),
                 "longitude": ",".join(str(v[2]) for v in STATIONS.values()),
                 "timezone": "GMT", "start_date": str(m), "end_date": str(stop), "models": ",".join(MODELS),
                 "hourly": ",".join(LEADS.values())}
            path.write_bytes(gzip.compress(get("https://previous-runs-api.open-meteo.com/v1/forecast?" + urlencode(q))))
            print(f"  forecasts {m:%Y-%m}")
            sleep(2)
        m = nxt


def load():
    obs = []
    for f in sorted(DATA.glob("obs_*.json.gz")):
        for r in json.loads(gzip.decompress(f.read_bytes()))["result"]["records"]:
            c = r["cld_ttl_cvr"]
            if c == "" or c is None:
                continue
            c = int(c)
            if 0 <= c <= 8:
                obs.append((r["stn_num"], pd.Timestamp(r["time_obs"]), c * 12.5))
    obs = pd.DataFrame(obs, columns=["sid", "time", "observed"])
    rows = []
    for f in sorted(DATA.glob("fc_*.json.gz")):
        for sid, res in zip(STATIONS, json.loads(gzip.decompress(f.read_bytes()))):
            h = res["hourly"]
            d = pd.DataFrame({"time": pd.to_datetime(h["time"]), "sid": sid})
            for k, v in h.items():
                if k != "time":
                    d[k] = pd.array(v, dtype="Float64").astype(float)
            rows.append(d)
    return obs.merge(pd.concat(rows), on=["sid", "time"])


def score(df):
    out = {}
    night = (df.time.dt.hour >= 15) | (df.time.dt.hour < 3)
    periods = {"2024-2025": df.time < "2026-01-01", "2026": df.time >= "2026-01-01"}
    for lead, col in LEADS.items():
        i, e = df[f"{col}_icon_seamless"], df[f"{col}_ecmwf_ifs025"]
        base = i.notna() & e.notna()
        out[lead] = {}
        for pname, psel in periods.items():
            for part, sel in (("day", ~night), ("night", night)):
                m = (base & psel & sel).to_numpy()
                o, ii, ee = df.observed.to_numpy()[m], i.to_numpy()[m], e.to_numpy()[m]
                maes = {float(w): round(float(np.abs(w * ii + (1 - w) * ee - o).mean()), 2) for w in W}
                out[lead][f"{pname} {part}"] = {"n": int(m.sum()), "mae_by_icon_weight": maes,
                                                "best": min(maes, key=maes.get)}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-fetch", action="store_true")
    ap.add_argument("--through", type=date.fromisoformat, default=date(2026, 11, 20))
    args = ap.parse_args()
    if not args.no_fetch:
        fetch_obs()
        fetch_forecasts(args.through)
    df = load()
    res = score(df)
    json.dump(res, open(OUT / "cloud_ground.json", "w"), indent=1)
    L = ["# Cloud blend against IMS observers", "",
         "Mean absolute error of total cover (pp) against the observers' eighths at Bet Dagan, Zefat Har Kenaan and "
         "Sede Eliyyahu. Columns: ICON weight in the blend (0 = IFS alone; the app uses 0.4). Night = 15-03 UTC.", "",
         "| lead | sample | n | 0 (IFS) | 0.2 | 0.4 (app) | 0.6 | 1 (ICON) | best |", "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
    for lead, r in res.items():
        for k, s in r.items():
            m = s["mae_by_icon_weight"]
            L.append(f"| {lead} | {k} | {s['n']:,} | {m[0.0]} | {m[0.2]} | {m[0.4]} | {m[0.6]} | {m[1.0]} | {s['best']} |")
    (OUT / "cloud_ground.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()

"""Monthly scorecard on the Worker's forecast log: what the app showed, hour by hour, against IMS stations.

    python3 research/verification/scorecard_log.py                  # every month in the log
    python3 research/verification/scorecard_log.py --month 2026-12  # one month

Inputs (none are committed here; the monthly job in the private shamayim-data repo gathers them):
  data/forecast_log/log_<UTC hour>.json.gz   the Worker's log, copied by fetch_forecast_log.sh
  data/processed/ims_hourly.parquet          IMS station hours (ims_fetch.py + ims_hourly.py), or with --obs the
                                             folder of per-station tables a subset run of ims_hourly.py writes
  --list-stations prints the stations the log can be scored at, for that subset run.

Unlike scorecard.py, which rebuilds the forecasts from Open-Meteo's archive, this scores the forecasts exactly as they
were issued, at every lead the app shows (today, tomorrow, the day after), including the hourly chance of rain that
Open-Meteo keeps no history of. The app's numbers are computed by the app's own code (scorecard_log_app.ts).
Also scored, as candidates for the blend: the IMS city forecasts (6-hourly, written by a forecaster for the first days)
and IMS INCA (hourly, 72 h), where a logged point stands within --km of a station.

Each month's numbers are compared with the held-out scorecard (results/scorecard.json, same lead and season): a
variable whose error grew by more than --alarm is flagged. Writes results/log/<YYYY-MM>.json and .md.
"""
from __future__ import annotations

import argparse
import gzip
import json
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

from build_correction_region import MOUNTAINS, TOWN

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
LOG = HERE / "data" / "forecast_log"
OBS = HERE / "data" / "processed" / "ims_hourly.parquet"
OUT = HERE / "results" / "log"
TZ = "Asia/Jerusalem"
KMH = 3.6
SEASON_OF_MONTH = {12: "winter", 1: "winter", 2: "winter", 3: "spring", 4: "spring", 5: "spring",
                   6: "summer", 7: "summer", 8: "summer", 9: "autumn", 10: "autumn", 11: "autumn"}
LEADS = {0: "today", 1: "tomorrow", 2: "day after"}
MIN_ALARM_DAYS = 14
VARS = {  # name: (observed column, scale, scorecard.json key)
    "temperature": ("td", 1.0, "temperature"),
    "humidity": ("rh", 1.0, "humidity"),
    "wind": ("ws_at_hour", KMH, "wind"),
    "gust": ("ws_gust", KMH, "gust"),
}


def km(lat1, lon1, lat2, lon2):
    dy = (lat2 - lat1) * 111.2
    dx = (lon2 - lon1) * 111.2 * np.cos(np.radians((lat1 + lat2) / 2))
    return np.hypot(dx, dy)


def elevations(st):
    """Ground height of each station from the terrain tiles terrain_features.py uses (~130 m pixels; fetched once)."""
    import terrain_features as tf
    dem, tx0, ty0 = tf.mosaic()
    z = []
    for r in st.itertuples():
        x, y = tf.tile_xy(r.lat, r.lon, tf.Z)
        z.append(float(dem[int((y - ty0) * 256), int((x - tx0) * 256)]))
    return st.assign(z=z)


def stations():
    import scorecard as sc
    st = pd.read_csv(HERE / "stations.csv")
    st = elevations(st[st.active])
    st["region"] = [sc.region(r.lat, r.lon, r.z) for r in st.itertuples()]
    return st


def match(points, st, max_km):
    """Logged point id -> (station id, region) for points within max_km of an active station."""
    out = {}
    for pid, (lat, lon) in points.items():
        d = km(lat, lon, st.lat.to_numpy(), st.lon.to_numpy())
        i = int(np.argmin(d))
        if d[i] <= max_km:
            out[pid] = (int(st.stationId.iloc[i]), st.region.iloc[i])
    return out


def read_log(files):
    for f in files:
        try:
            yield json.loads(gzip.decompress(f.read_bytes()))
        except (OSError, ValueError) as e:
            print(f"  skipped {f.name}: {e}")


def model_rows(entry, matched):
    """One row per logged point and hour of the scored days, both models' values. Today's hours before the issue are kept:
    the IMS blend reads the app's own curve between two city steps (load() drops them after it)."""
    at = pd.Timestamp(entry["at"]).tz_convert("UTC")
    local_at = at.tz_convert(TZ)
    off = int(local_at.utcoffset().total_seconds())
    rows = []
    for pid, om in (entry.get("openMeteo") or {}).items():
        if pid not in matched or not om or not om.get("time0"):
            continue
        sid, reg = matched[pid]
        n = len(om.get("temperature_2m_icon_seamless") or om.get("temperature_2m_ecmwf_ifs025") or [])
        times = pd.date_range(pd.Timestamp(om["time0"], tz="UTC"), periods=n, freq="h")
        get = lambda var, model: om.get(f"{var}_{model}") or [None] * n  # noqa: E731
        cols = {k: (get(v, "icon_seamless"), get(v, "ecmwf_ifs025")) for k, v in
                {"t": "temperature_2m", "rh": "relative_humidity_2m", "ws": "wind_speed_10m", "gust": "wind_gusts_10m",
                 "pop": "precipitation_probability", "rain": "precipitation"}.items()}
        for j, t in enumerate(times):
            lt = t.tz_convert(TZ)
            day = (lt.date() - local_at.date()).days
            if day not in LEADS:
                continue
            rows.append({"issued": at, "time": t, "station_id": sid, "region": reg, "point": pid, "day": day,
                         "local": lt.strftime("%Y-%m-%dT%H:%M"), "now": local_at.strftime("%Y-%m-%dT%H:%M"), "off": off,
                         **{f"{k}_{m}": v[mi][j] for k, v in cols.items() for mi, m in enumerate(("icon", "ecmwf"))}})
    return rows


def ims_rows(entry, matched):
    """IMS city forecasts (local times) and INCA (UTC) at matched points. The city rows also carry the file's rain
    amount (rain6, mm; the step's 6 hours) and IMS weather code."""
    at = pd.Timestamp(entry["at"]).tz_convert("UTC")
    local_at = at.tz_convert(TZ)
    rows = []
    for src, part in (("IMS city forecast", entry.get("cities")), ("IMS INCA", entry.get("inca"))):
        for p in (part or {}).get("points", []):
            if p["id"] not in matched:
                continue
            sid, reg = matched[p["id"]]
            for s in p["steps"]:
                try:
                    if src == "IMS INCA":
                        t = pd.to_datetime(s[0].replace(" UTC", ""), format="%d/%m/%Y %H:%M").tz_localize("UTC")
                        wind = None if s[3] is None else s[3] * KMH  # INCA wind in m/s
                    else:
                        t = pd.Timestamp(s[0]).tz_localize(TZ).tz_convert("UTC")
                        wind = s[3]  # km/h in the city file
                    extra = {"rain6": s[4], "code": s[5]} if src == "IMS city forecast" and len(s) > 5 else {}
                except (ValueError, TypeError):
                    continue
                day = (t.tz_convert(TZ).date() - local_at.date()).days
                if t <= at or day not in LEADS:
                    continue
                rows.append({"source": src, "issued": at, "time": t, "station_id": sid, "region": reg, "day": day,
                             "temperature": s[1], "humidity": s[2], "wind": wind, **extra})
    return rows


def extra_rows(entry, matched):
    """The two sources logged since 1 Dec 2026 (worker/src/logExtras.ts) at matched IMS city points:
      - "IMS city hourly": the IMS site's hourly city forecast (`imsCity`, Israel local hours, 06/18 UTC issues), with
        the chance of rain (%), gust and wind (km/h), rain (mm) and the IMS code, each read at its own stamp, as the
        fallback (worker/src/metnoAdapter.ts) shows them;
      - "MET Norway" (`metno`, UTC, 00/12 UTC issues). Its rain is MET's next_1_hours, the hour *starting* at the step,
        so it is moved to the hour ending an hour later, like Open-Meteo's, the app's and the stations' rain."""
    at = pd.Timestamp(entry["at"]).tz_convert("UTC")
    local_at = at.tz_convert(TZ)
    rows = []

    def keep(src, pid, t, values):
        day = (t.tz_convert(TZ).date() - local_at.date()).days
        if pid in matched and t > at and day in LEADS:
            sid, reg = matched[pid]
            rows.append({"source": src, "issued": at, "time": t, "station_id": sid, "region": reg, "day": day, **values})

    for pid, steps in (entry.get("imsCity") or {}).items():
        for s in steps or []:
            try:
                t = pd.Timestamp(s[0]).tz_localize(TZ).tz_convert("UTC")
            except (ValueError, TypeError):
                continue
            keep("IMS city hourly", pid, t, {"chance": s[1], "gust": s[2], "temperature": s[3], "humidity": s[4],
                                             "wind": s[5], "rain": s[6], "code": s[7]})
    for pid, m in (entry.get("metno") or {}).items():
        if not m or not m.get("time0"):
            continue
        n = len(m.get("temperature") or [])
        times = pd.date_range(pd.Timestamp(m["time0"]).tz_convert("UTC"), periods=n, freq="h")
        col = lambda k: (m.get(k) or [None] * n) + [None]  # noqa: E731
        rain = [None] + col("precipitation")[:n]  # the hour starting at step j ends at step j + 1
        for j, t in enumerate(list(times) + [times[-1] + pd.Timedelta(hours=1)] if n else []):
            keep("MET Norway", pid, t, {"temperature": col("temperature")[j], "humidity": col("humidity")[j],
                                        "wind": col("wind")[j], "rain": rain[j], "cloud": col("cloud")[j]})
    return rows


def app_values(df):
    """The app's shown numbers, from scorecard_log_app.ts."""
    pair = lambda r, k: [None if pd.isna(r[f"{k}_icon"]) else float(r[f"{k}_icon"]),  # noqa: E731
                         None if pd.isna(r[f"{k}_ecmwf"]) else float(r[f"{k}_ecmwf"])]
    rows = [{"time": r["local"], "now": r["now"], "off": int(r["off"]), "day": int(r["day"]),
             "mountainTown": bool(r["station_id"] in TOWN and r["region"] == MOUNTAINS),
             **{k: pair(r, k) for k in ("t", "rh", "ws", "gust", "pop", "rain")}} for _, r in df.iterrows()]
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(rows, f)
    out = subprocess.check_output([str(ROOT / "node_modules" / ".bin" / "tsx"), str(HERE / "scorecard_log_app.ts"), f.name],
                                  cwd=ROOT)
    v = np.array([[np.nan if x is None else x for x in row] for row in json.loads(out)], dtype=float).reshape(-1, 7)
    for i, k in enumerate(["app_t", "app_rh", "app_ws", "app_gust", "app_chance", "app_pop", "app_rain"]):
        df[k] = v[:, i]
    return df


IMS_NEAR_KM = 12  # worker/src/imsForecast.ts NEAR_KM


def ims_points(entry, near_of):
    """The IMS points of one entry as the Worker's /v1/ims gives them (UTC epoch ms steps, wind km/h), for each logged
    point in near_of (point id -> (lat, lon)): {point id: [ImsPoint within IMS_NEAR_KM, nearest first]}."""
    pts = []
    for src, part in (("city", entry.get("cities")), ("inca", entry.get("inca"))):
        for p in (part or {}).get("points", []):
            labels = [s[0] for s in p["steps"]]
            if src == "inca":
                t = pd.to_datetime([x.replace(" UTC", "") for x in labels], format="%d/%m/%Y %H:%M", errors="coerce")
                t = t.tz_localize("UTC")
            else:
                t = pd.to_datetime(labels, errors="coerce").tz_localize(TZ, ambiguous="NaT", nonexistent="NaT")
            steps = []
            for ti, s in zip(t, p["steps"]):
                if pd.isna(ti):
                    continue
                wind = s[3] if src == "city" or s[3] is None else round(s[3] * KMH, 1)
                steps.append([int(ti.value // 1_000_000), s[1], s[2], wind])
            pts.append((src, p["id"], p["lat"], p["lon"], steps))
    out = {}
    for pid, (lat, lon) in near_of.items():
        near = []
        for src, qid, qlat, qlon, steps in pts:
            d = float(km(lat, lon, qlat, qlon))
            if d <= IMS_NEAR_KM and steps:
                near.append({"source": src, "km": round(d, 2), "height": IMS_HEIGHT.get(qid), "steps": steps})
        out[pid] = sorted(near, key=lambda q: q["km"])
    return out


IMS_HEIGHT: dict = {}


def ims_heights(entry):
    """Ground height of the entry's IMS points, from the same terrain tiles as worker/src/imsHeights.ts."""
    new = [{"id": p["id"], "lat": p["lat"], "lon": p["lon"]} for part in ("cities", "inca")
           for p in (entry.get(part) or {}).get("points", []) if p["id"] not in IMS_HEIGHT]
    if new:
        z = elevations(pd.DataFrame(new))
        IMS_HEIGHT.update({r.id: round(float(r.z)) for r in z.itertuples()})


def ims_blend_values(df, near):
    """The app's temperature, humidity, wind and gust with the IMS blend as shipped (scorecard_log_ims.ts).
    near: {(issued, point id): [ImsPoint]}."""
    groups = []
    for (issued, pid), g in df.groupby(["issued", "point"]):
        pts = near.get((issued, pid)) or []
        if not pts:
            continue
        num = lambda v: None if pd.isna(v) else float(v)  # noqa: E731
        groups.append({"now": g.now.iat[0], "off": int(g.off.iat[0]), "elevation": IMS_HEIGHT.get(pid), "points": pts,
                       "hours": [[int(i), r.local, num(r.app_t), num(r.app_rh), num(r.app_ws), num(r.app_gust)]
                                 for i, r in zip(g.index, g.itertuples())]})
    cols = ["ims_t", "ims_rh", "ims_ws", "ims_gust"]
    for k in cols:
        df[k] = df[k.replace("ims_", "app_")]
    if not groups:
        return df
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(groups, f)
    out = json.loads(subprocess.check_output([str(ROOT / "node_modules" / ".bin" / "tsx"), str(HERE / "scorecard_log_ims.ts"),
                                              f.name], cwd=ROOT))
    v = pd.DataFrame(out, columns=["row", *cols]).set_index("row").astype(float)
    df.loc[v.index, cols] = v.to_numpy()
    return df


def cont(f, o):
    m = ~np.isnan(f) & ~np.isnan(o)
    if not m.any():
        return {"n": 0, "mae": None, "bias": None}
    e = f[m] - o[m]
    return {"n": int(m.sum()), "mae": round(float(np.abs(e).mean()), 3), "bias": round(float(e.mean()), 3)}


def brier(p, y):
    m = ~np.isnan(p) & ~np.isnan(y)
    if m.sum() == 0:
        return {"n": 0}
    pp, yy = p[m] / 100, y[m]
    clim = yy.mean()
    b = float(((pp - yy) ** 2).mean())
    bins = []
    for lo in range(0, 100, 20):
        s = (p[m] >= lo) & (p[m] < lo + 20 if lo < 80 else p[m] <= 100)
        if s.sum() >= 20:
            bins.append([f"{lo}-{lo + 20}%", int(s.sum()), round(float(p[m][s].mean()), 1), round(float(yy[s].mean() * 100), 1)])
    return {"n": int(m.sum()), "rained_pct": round(float(clim * 100), 2), "brier": round(b, 5),
            "skill": None if clim in (0, 1) else round(1 - b / (clim * (1 - clim)), 3), "bins": bins}


def cat(f, o):
    m = ~np.isnan(f) & ~np.isnan(o)
    fy, oy = f[m] >= 0.2, o[m] >= 0.2
    hits, fa, miss = int((fy & oy).sum()), int((fy & ~oy).sum()), int((~fy & oy).sum())
    return {"n": int(m.sum()), "hits": hits, "false_alarms": fa, "misses": miss,
            "frequency_bias": None if hits + miss == 0 else round((hits + fa) / (hits + miss), 2)}


def reference(ref, key, lead, season):
    try:
        row = ref[key][f"l{lead}"]["season"][season]
        return (row.get("app") or row["plain blend"])["mae"]  # wind: the app shows the plain blend
    except (KeyError, TypeError):
        return None


def score_month(df, ims, ref, alarm):
    res = {"info": {"hours": int(len(df)), "stations": int(df.station_id.nunique()),
                    "issues": int(df.issued.nunique()), "first": str(df.time.min()), "last": str(df.time.max())},
           "app": {}, "by_region": {}, "rain_chance": {}, "rain": {}, "ims": {}, "alarms": []}
    season = df.season.mode().iat[0]
    days = int(df.issued.dt.tz_convert(TZ).dt.date.nunique())
    res["info"]["issue_days"] = days
    # One dry or stormy week can move any number; alarms wait for half a month of issues.
    res["info"]["preliminary"] = days < MIN_ALARM_DAYS
    for day, lead in LEADS.items():
        d = df[df.day == day]
        if d.empty:
            continue
        res["app"][lead] = {}
        for var, (col, scale, key) in VARS.items():
            o = d[col].to_numpy(float) * scale
            short = {"temperature": "t", "humidity": "rh", "wind": "ws", "gust": "gust"}[var]
            s = {"app": cont(d[f"app_{short}"].to_numpy(float), o),
                 **({"app + IMS blend": cont(d[f"ims_{short}"].to_numpy(float), o)} if f"ims_{short}" in d else {}),
                 "ICON alone": cont(d[f"{short}_icon"].to_numpy(float), o),
                 "ECMWF alone": cont(d[f"{short}_ecmwf"].to_numpy(float), o)}
            r = reference(ref, key, day, season)
            s["held-out reference (scorecard.json)"] = r
            if r and not res["info"]["preliminary"] and s["app"]["n"] >= 500 and s["app"]["mae"] > r * (1 + alarm):
                res["alarms"].append(f"{var}, {lead}: error {s['app']['mae']} against {r} in the held-out scorecard")
            res["app"][lead][var] = s
        res["by_region"][lead] = {reg: {var: cont(g[f"app_{s}"].to_numpy(float), g[col].to_numpy(float) * sc)
                                        for var, (col, sc, _), s in zip(VARS, VARS.values(), ("t", "rh", "ws", "gust"))}
                                  for reg, g in d.groupby("region")}
        y = (d.rain.to_numpy(float) >= 0.1).astype(float)
        y[np.isnan(d.rain.to_numpy(float))] = np.nan
        res["rain_chance"][lead] = {"shown (calibrated)": brier(d.app_chance.to_numpy(float), y),
                                    "raw blend": brier(d.app_pop.to_numpy(float), y)}
        res["rain"][lead] = cat(d.app_rain.to_numpy(float), d.rain.to_numpy(float))
        for src, g in ims[ims.day == day].groupby("source") if len(ims) else []:
            res["ims"].setdefault(lead, {})[src] = {}
            for var, (col, scale, _) in VARS.items():
                if var in g and g[var].notna().any():
                    same = d.merge(g[["issued", "time", "station_id", var]].dropna(), on=["issued", "time", "station_id"])
                    o = same[col].to_numpy(float) * scale
                    short = {"temperature": "t", "humidity": "rh", "wind": "ws", "gust": "gust"}[var]
                    res["ims"][lead][src][var] = {"IMS": cont(same[var].to_numpy(float), o),
                                                  "app at the same hours": cont(same[f"app_{short}"].to_numpy(float), o)}
            if "chance" in g and g.chance.notna().any():
                # The IMS hourly chance against the app's on the same hours (the rows it was logged for).
                same = d.merge(g[["issued", "time", "station_id", "chance"]].dropna(), on=["issued", "time", "station_id"])
                ys = (same.rain.to_numpy(float) >= 0.1).astype(float)
                ys[np.isnan(same.rain.to_numpy(float))] = np.nan
                res["rain_chance"][lead][f"{src} (its hours)"] = brier(same.chance.to_numpy(float), ys)
                res["rain_chance"][lead]["shown (calibrated), same hours"] = brier(same.app_chance.to_numpy(float), ys)
    return res


def fmt(s):
    return "–" if not s or not s.get("n") else f"{s['mae']:.2f} ({s['bias']:+.2f})"


def markdown(month, res):
    L = [f"# Forecast log scorecard, {month}", "",
         f"{res['info']['issues']} logged issues, {res['info']['hours']:,} forecast hours at {res['info']['stations']} IMS "
         f"stations, {res['info']['first'][:16]} to {res['info']['last'][:16]} UTC. Generated by "
         "`research/verification/scorecard_log.py`.", ""]
    if res["info"]["preliminary"]:
        L += ["## Alarms", "", f"Preliminary: {res['info']['issue_days']} days of issues, fewer than {MIN_ALARM_DAYS}, so no "
              "alarm is raised; the numbers are early and can move a lot.", ""]
    else:
        L += ["## Alarms", ""] + ([f"- {a}" for a in res["alarms"]] or ["None: no error grew past the alarm threshold."]) + [""]
    L += ["## What the app showed", "", "Mean absolute error (bias); wind and gusts in km/h. Reference: the same lead and "
          "season in the held-out scorecard. \"+ IMS\": the app with the IMS blend as shipped "
          "(src/domain/correction/imsBlend.ts); these stations stand within 3 km of an IMS point, where its share is full.",
          "", "| lead | variable | n | app | + IMS | ICON alone | ECMWF alone | reference |",
          "|---|---|---:|---:|---:|---:|---:|---:|"]
    for lead, vs in res["app"].items():
        for var, s in vs.items():
            r = s["held-out reference (scorecard.json)"]
            L.append(f"| {lead} | {var} | {s['app']['n']:,} | {fmt(s['app'])} | {fmt(s.get('app + IMS blend'))} | {fmt(s['ICON alone'])} | "
                     f"{fmt(s['ECMWF alone'])} | {'–' if r is None else r} |")
    L += ["", "## Chance of rain in the hour (> 0.1 mm)", "", "| lead | shown | n | rained | Brier | skill |",
          "|---|---|---:|---:|---:|---:|"]
    for lead, v in res["rain_chance"].items():
        for k, s in v.items():
            if s.get("n"):
                L.append(f"| {lead} | {k} | {s['n']:,} | {s['rained_pct']} % | {s['brier']} | {s['skill']} |")
    L += ["", "Reliability of the shown chance (shown → rained):", "", "| lead | shown | n | mean shown | rained |",
          "|---|---|---:|---:|---:|"]
    for lead, v in res["rain_chance"].items():
        L += [f"| {lead} | {b[0]} | {b[1]:,} | {b[2]} % | {b[3]} % |" for b in v["shown (calibrated)"].get("bins", [])]
    L += ["", "## Rain in the hour, yes/no (≥ 0.2 mm)", "", "| lead | n | hits | false alarms | misses | frequency bias |",
          "|---|---:|---:|---:|---:|---:|"]
    L += [f"| {lead} | {s['n']:,} | {s['hits']} | {s['false_alarms']} | {s['misses']} | {s['frequency_bias']} |"
          for lead, s in res["rain"].items()]
    if res["ims"]:
        L += ["", "## IMS forecasts at the same hours", "", "| lead | source | variable | n | IMS | app |", "|---|---|---|---:|---:|---:|"]
        for lead, srcs in res["ims"].items():
            for src, vs in srcs.items():
                for var, s in vs.items():
                    L.append(f"| {lead} | {src} | {var} | {s['IMS']['n']:,} | {fmt(s['IMS'])} | {fmt(s['app at the same hours'])} |")
    L += ["", "## Temperature by region", "", "| lead | region | n | app |", "|---|---|---:|---:|"]
    for lead, regs in res["by_region"].items():
        L += [f"| {lead} | {reg} | {v['temperature']['n']:,} | {fmt(v['temperature'])} |" for reg, v in sorted(regs.items())]
    return "\n".join(L) + "\n"


def load(files, st, obs_path, max_km=3.0):
    """The log's forecast hours at stations within max_km of a logged point, joined to the IMS hours, with the app's
    numbers (app_*) and the app with the IMS blend (ims_*); and the IMS forecasts' rows at the same stations."""
    model, ims, near = [], [], {}
    for e in read_log(files):
        pts = {p["id"]: (p["lat"], p["lon"]) for part in ("cities", "inca") for p in (e.get(part) or {}).get("points", [])}
        m = match(pts, st, max_km)
        model += model_rows(e, m)
        ims += ims_rows(e, m) + extra_rows(e, m)
        ims_heights(e)
        issued = pd.Timestamp(e["at"]).tz_convert("UTC")
        near.update({(issued, pid): v for pid, v in ims_points(e, {pid: pts[pid] for pid in m}).items()})
    # Two logged points (a city and an INCA station) can share a station: score each issue, hour and station once.
    df = pd.DataFrame(model).drop_duplicates(["issued", "time", "station_id"])
    cols = ["time", "station_id", "td", "rh", "ws_at_hour", "ws_gust", "rain"]
    parts = sorted(obs_path.glob("*.parquet")) if obs_path.is_dir() else [obs_path]
    obs = pd.concat([pd.read_parquet(f, columns=cols) for f in parts], ignore_index=True)
    obs["time"] = pd.to_datetime(obs.time, utc=True)
    df = ims_blend_values(app_values(df.reset_index(drop=True)), near)
    df = df[df.time > df.issued].merge(obs, on=["time", "station_id"], how="inner")
    if df.empty:
        raise SystemExit("no logged hour has an IMS observation yet: fetch the month's station data first")
    lt = df.time.dt.tz_convert(TZ)
    df["month"] = lt.dt.strftime("%Y-%m")
    df["season"] = lt.dt.month.map(SEASON_OF_MONTH)
    ims = pd.DataFrame(ims)
    if len(ims):
        ims = ims.drop_duplicates(["source", "issued", "time", "station_id"])
        ims["month"] = ims.time.dt.tz_convert(TZ).dt.strftime("%Y-%m")
    return df, ims


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--log", type=Path, default=LOG)
    ap.add_argument("--obs", type=Path, default=OBS)
    ap.add_argument("--out", type=Path, default=OUT)
    ap.add_argument("--month", help="YYYY-MM (default: every month in the log)")
    ap.add_argument("--km", type=float, default=3.0, help="largest distance from a logged point to its station")
    ap.add_argument("--list-stations", action="store_true", help="print the matched station ids and stop")
    ap.add_argument("--alarm", type=float, default=0.15, help="flag an error this much above the held-out reference")
    args = ap.parse_args()
    files = sorted(args.log.glob("log_*.json.gz"))
    if args.month:
        # Hours valid in the month were also issued in the last days of the month before.
        prev = (pd.Period(args.month, "M") - 1).strftime("%Y-%m")
        files = [f for f in files if f.name[4:11] in (prev, args.month)]
    if not files:
        raise SystemExit(f"no log entries in {args.log}")
    st = stations()
    if args.list_stations:
        ids = set()
        for e in read_log(files):
            pts = {p["id"]: (p["lat"], p["lon"]) for part in ("cities", "inca") for p in (e.get(part) or {}).get("points", [])}
            ids |= {sid for sid, _ in match(pts, st, args.km).values()}
        print(" ".join(str(i) for i in sorted(ids)))
        return
    df, ims = load(files, st, args.obs, args.km)
    print(f"{len(files)} entries, {len(df):,} scored forecast hours at {df.station_id.nunique()} stations")
    ref = json.load(open(HERE / "results" / "scorecard.json"))
    args.out.mkdir(parents=True, exist_ok=True)
    for month, d in df.groupby("month"):
        if args.month and month != args.month:
            continue
        res = score_month(d, ims[ims.month == month] if len(ims) else ims, ref, args.alarm)
        json.dump(res, open(args.out / f"{month}.json", "w"), indent=1, ensure_ascii=False, default=str)
        (args.out / f"{month}.md").write_text(markdown(month, res))
        print(f"{month}: {res['info']['hours']:,} hours; alarms: {res['alarms'] or 'none'}")


if __name__ == "__main__":
    main()

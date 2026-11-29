"""The open choices of the IMS blend (docs/plans/ims-blend.md, step 1), measured on the forecast log.

    python3 research/verification/ims_blend_choices.py [log dir] [--obs data/processed/ims_hourly]

1. Distance and height tapers. The app's forecast at a logged point (scored at the IMS station within 3 km of it) is
   blended with the IMS forecast of every IMS point up to 30 km from that station, at the starting weights. The gain
   (app error minus blend error) by distance and by height difference shows where the weight should fall to 0.
2. INCA against the city forecast at stations near both: each alone, and their mean, at the city file's hours.
3. Blend before or after the live correction, for temperature in the first 18 hours. The live anomaly is stood in for
   by the app's own error at the station in the first logged hour (a stronger, own-station proxy for /v1/live),
   faded with the app's liveDecay table.
Writes results/ims_blend_choices.{md,json} (aggregates only; the raw IMS data stays in shamayim-data).
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import pandas as pd

import scorecard_log as s

WEIGHTS = {"temperature": 0.3, "wind": 0.4, "humidity": 0.2}  # the plan's starting weights
VARS = {"temperature": ("app_t", "td", 1.0), "humidity": ("app_rh", "rh", 1.0), "wind": ("app_ws", "ws_at_hour", s.KMH)}
DIST_BINS = [0, 3, 7, 12, 18, 25, 30]
DZ_BINS = [0, 50, 100, 150, 250, 400, 2000]
DECAY_H = [0, 1, 2, 3, 6, 12, 18]  # src/domain/correction/live.ts
DECAY = [0.87, 0.782, 0.641, 0.521, 0.306, 0.151, 0]


def dem_heights(pts: pd.DataFrame) -> pd.DataFrame:
    return s.elevations(pts)


def load(files, obs_dir):
    st = s.stations()
    model, ims, pts = [], [], {}
    for e in s.read_log(files):
        for src, part in (("IMS city forecast", e.get("cities")), ("IMS INCA", e.get("inca"))):
            for p in (part or {}).get("points", []):
                pts[(src, p["id"])] = (p["lat"], p["lon"])
        allp = {pid: ll for (_, pid), ll in pts.items()}
        m = s.match(allp, st, 3.0)
        model += s.model_rows(e, m)
        # every IMS point, keyed by its own id (station_id holds the point id here)
        ims += s.ims_rows(e, {pid: (pid, None) for pid in allp})
    df = pd.DataFrame(model).drop_duplicates(["issued", "time", "station_id"]).rename(columns={"point": "model_point"})
    obs = pd.concat([pd.read_parquet(f, columns=["time", "station_id", "td", "rh", "ws_at_hour"])
                     for f in sorted(obs_dir.glob("*.parquet"))])
    obs["time"] = pd.to_datetime(obs.time, utc=True)
    df = s.app_values(df.merge(obs, on=["time", "station_id"]))
    ims = pd.DataFrame(ims).rename(columns={"station_id": "point"}).drop_duplicates(["source", "issued", "time", "point"])
    p = pd.DataFrame([{"source": k[0], "point": k[1], "lat": v[0], "lon": v[1]} for k, v in pts.items()])
    p = dem_heights(p)
    return st, df, ims, p


def pairs(st, df, p, max_km=30.0):
    """(station, IMS point) pairs within max_km, with distance and height difference."""
    rows = []
    for r in st[st.stationId.isin(df.station_id.unique())].itertuples():
        d = s.km(r.lat, r.lon, p.lat.to_numpy(), p.lon.to_numpy())
        for i in np.flatnonzero(d <= max_km):
            q = p.iloc[i]
            rows.append({"station_id": int(r.stationId), "source": q.source, "point": q.point, "km": float(d[i]),
                         "dz": float(abs(r.z - q.z))})
    return pd.DataFrame(rows)


def gain_table(x, var, by, bins):
    a, o, k = VARS[var]
    w = WEIGHTS[var]
    x = x.dropna(subset=[a, o, var])
    ob = x[o].to_numpy(float) * k
    app = np.abs(x[a].to_numpy(float) - ob)
    blend = np.abs((1 - w) * x[a].to_numpy(float) + w * x[var].to_numpy(float) - ob)
    g = pd.DataFrame({"bin": pd.cut(x[by], bins, right=False), "app": app, "blend": blend,
                      "station": x.station_id.to_numpy()})
    out = []
    for b, d in g.groupby("bin", observed=True):
        out.append({"bin": f"{b.left:g}-{b.right:g}", "n": len(d), "stations": int(d.station.nunique()),
                    "app": round(float(d.app.mean()), 3), "blend": round(float(d.blend.mean()), 3),
                    "gain": round(float(d.app.mean() - d.blend.mean()), 3)})
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("log", nargs="?", type=Path, default=s.LOG)
    ap.add_argument("--obs", type=Path, default=s.HERE / "data" / "processed" / "ims_hourly")
    ap.add_argument("--out", type=Path, default=s.HERE / "results")
    args = ap.parse_args()
    files = sorted(args.log.glob("log_*.json.gz"))
    st, df, ims, p = load(files, args.obs)
    pr = pairs(st, df, p)
    keys = ["issued", "time", "station_id"]
    res = {"info": {"entries": len(files), "first": str(df.issued.min()), "last": str(df.issued.max()),
                    "stations": int(df.station_id.nunique()), "weights": WEIGHTS}, "distance": {}, "height": {}}

    # 1. tapers
    for src in ("IMS INCA", "IMS city forecast"):
        x = (df.merge(pr[pr.source == src], on="station_id")
               .merge(ims[ims.source == src].drop(columns=["source", "region"]), on=["issued", "time", "point", "day"],
                      suffixes=("", "_ims")))
        for var in VARS:
            res["distance"][f"{src} / {var}"] = gain_table(x, var, "km", DIST_BINS)
            near = x[x.km < 12]  # height, among points near enough to count
            res["height"][f"{src} / {var}"] = gain_table(near, var, "dz", DZ_BINS)

    # 2. INCA against the city forecast, at stations within 3 km of one of each, at the city's hours
    near = pr[pr.km <= 3].sort_values("km").drop_duplicates(["station_id", "source"])
    both = {}
    for src, tag in (("IMS INCA", "inca"), ("IMS city forecast", "city")):
        q = near[near.source == src][["station_id", "point"]]
        v = ims[ims.source == src].merge(q, on="point")[["issued", "time", "station_id", "day", *VARS]]
        both[tag] = v.rename(columns={k: f"{k}_{tag}" for k in VARS})
    x = df.merge(both["inca"], on=keys + ["day"]).merge(both["city"], on=keys + ["day"])
    res["inca_vs_city"] = {"stations": int(x.station_id.nunique()), "rows": len(x)}
    for var, (a, o, k) in VARS.items():
        y = x.dropna(subset=[a, o, f"{var}_inca", f"{var}_city"])
        ob = y[o].to_numpy(float) * k
        e = lambda f: round(float(np.abs(f - ob).mean()), 3)  # noqa: E731
        ai, ac, ap_ = (y[f"{var}_inca"].to_numpy(float), y[f"{var}_city"].to_numpy(float), y[a].to_numpy(float))
        w = WEIGHTS[var]
        res["inca_vs_city"][var] = {
            "n": len(y), "app": e(ap_), "inca": e(ai), "city": e(ac), "mean of both": e((ai + ac) / 2),
            "app+inca": e((1 - w) * ap_ + w * ai), "app+city": e((1 - w) * ap_ + w * ac),
            "app+mean": e((1 - w) * ap_ + w * (ai + ac) / 2)}

    # 3. before or after the live correction (temperature, first 18 hours)
    a, o, _ = VARS["temperature"]
    d = df.dropna(subset=[a, o]).copy()
    d["lead"] = (d.time - d.issued).dt.total_seconds() / 3600
    first = d.sort_values("lead").drop_duplicates(["issued", "station_id"])
    first = first[first.lead <= 1.5].assign(anom=lambda f: f[a] - f[o])[["issued", "station_id", "anom", "lead"]]
    d = d.merge(first.rename(columns={"lead": "lead0"}), on=["issued", "station_id"])
    d = d[d.lead <= 18]
    d["shift"] = -np.interp(d.lead - d.lead0, DECAY_H, DECAY) * d.anom
    q = near[near.source == "IMS INCA"][["station_id", "point"]]
    v = ims[ims.source == "IMS INCA"].merge(q, on="point")[["issued", "time", "station_id", "temperature"]]
    y = d.merge(v, on=keys).dropna(subset=["temperature"])
    ob, ap_, im, sh, w = y[o].to_numpy(float), y[a].to_numpy(float), y.temperature.to_numpy(float), y["shift"].to_numpy(float), WEIGHTS["temperature"]
    e = lambda f: round(float(np.abs(f - ob).mean()), 3)  # noqa: E731
    res["live_order"] = {"n": len(y), "stations": int(y.station_id.nunique()), "app": e(ap_), "app+live": e(ap_ + sh),
                         "blend after live": e((1 - w) * (ap_ + sh) + w * im),
                         "blend before live": e((1 - w) * ap_ + w * im + sh), "blend, no live": e((1 - w) * ap_ + w * im)}

    args.out.mkdir(parents=True, exist_ok=True)
    json.dump(res, open(args.out / "ims_blend_choices.json", "w"), indent=1, ensure_ascii=False)
    (args.out / "ims_blend_choices.md").write_text(markdown(res))
    print((args.out / "ims_blend_choices.md").read_text())


def markdown(res):
    i = res["info"]
    L = ["# IMS blend: the open choices, on the forecast log", "",
         f"Made by `ims_blend_choices.py`. {i['entries']} log entries ({i['first'][:16]} to {i['last'][:16]} UTC), "
         f"{i['stations']} stations. Starting weights: " + ", ".join(f"{k} {v}" for k, v in i["weights"].items()) + ".",
         "Gain = app error − blend error (mean absolute; °C, %, km/h). Positive means the blend helps.", ""]
    for title, key, unit in (("Gain by distance from the station to the IMS point", "distance", "km"),
                             ("Gain by height difference (points under 12 km)", "height", "m")):
        L += [f"## {title}", ""]
        for name, rows in res[key].items():
            L += [f"**{name}**", "", f"| {unit} | n | stations | app | blend | gain |", "|---|---:|---:|---:|---:|---:|"]
            L += [f"| {r['bin']} | {r['n']:,} | {r['stations']} | {r['app']} | {r['blend']} | {r['gain']:+} |" for r in rows]
            L.append("")
    v = res["inca_vs_city"]
    L += ["## INCA against the city forecast", "", f"{v['stations']} stations within 3 km of both, at the city file's hours.", "",
          "| variable | n | app | INCA | city | mean of both | app+INCA | app+city | app+mean |", "|---|---:|---:|---:|---:|---:|---:|---:|---:|"]
    for var in VARS:
        r = v[var]
        L.append(f"| {var} | {r['n']:,} | {r['app']} | {r['inca']} | {r['city']} | {r['mean of both']} | {r['app+inca']} | {r['app+city']} | {r['app+mean']} |")
    r = res["live_order"]
    L += ["", "## Before or after the live correction (temperature, first 18 h, INCA within 3 km)", "",
          f"n = {r['n']:,} at {r['stations']} stations. The live anomaly is an own-station proxy, so it is stronger than the real one.", "",
          "| app | app + live | blend after live | blend before live | blend, no live |", "|---:|---:|---:|---:|---:|",
          f"| {r['app']} | {r['app+live']} | {r['blend after live']} | {r['blend before live']} | {r['blend, no live']} |", ""]
    return "\n".join(L)


if __name__ == "__main__":
    main()

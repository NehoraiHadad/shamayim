"""Does the hourly rain calibration need to know the day's weather? A held-out check of regime-aware tables.

    python3 research/verification/rain_regime_check.py [--split 2025-11-01] [--log data/forecast_log --obs DIR]

The shipped hourly table (rain_calibration.py, correction/rainTables.ts) maps the blended hourly probability to the
chance of > 0.1 mm in the hour, by season only. In the wet December of 2026 it under-forecast (forecast log: shown
20–40 % → 44–49 % rained). One explanation is a regime the table cannot see: on a day both models call wet, an hour's
modest probability means more than the same number on a dry day. The candidates below add that regime, each as a few
tables the app could read:

  season                   the shipped form, refitted (isotonic per season)
  season x day max         the same, per class of the day's blended maximum probability (< 30, 30–70, >= 70 %)
  season x day amount      per class of the day's blended precipitation sum (< 1, 1–5, >= 5 mm)
  logistic (reference)     hour probability, day maximum, log day amount, season

Scored twice: (1) the archive, later year (from --split) at stations each fit did not see; (2) the forecast log (the
app's real issues, today and tomorrow), with every candidate fitted on the whole archive. A tweak is worth shipping only
if it wins both. Day values follow Open-Meteo's daily ones: the hourly stamps 00:00–23:00 local. Writes
results/rain_regime_check.json and .md.
"""
from __future__ import annotations

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression

import scorecard as sc
from rain_daily_calibration import bootstrap_diff, hourly, local_date, summary

FOLDS = 5
GRID = np.arange(101)
TZ = "Asia/Jerusalem"
MAX_CUTS = [30, 70]
MM_CUTS = [1.0, 5.0]


def features(d):
    """Hour rows with `app` (blended hour probability), `dmax`, `dmm` (the local day's), season and doy."""
    w = sc.icon_weight(0)
    d["app"] = sc.blend_number(d.pi.astype(float), d.pe.astype(float), w)
    lt = d.time.dt.tz_localize("UTC").dt.tz_convert(TZ).dt.tz_localize(None)
    d["day"] = lt.dt.normalize()
    g = d.groupby(["s", "day"])
    pim, pem = g.pi.transform("max").astype(float), g.pe.transform("max").astype(float)
    d["dmax"] = sc.blend_number(pim, pem, w)
    d["dmm"] = sc.blend_number(g.ri.transform("sum").astype(float), g.re.transform("sum").astype(float), w).fillna(0)
    d["season"] = lt.dt.month.map(sc.SEASON_OF_MONTH).astype(int)
    d["doy"] = lt.dt.dayofyear
    return d


def cls(v, cuts):
    return np.searchsorted(cuts, np.asarray(v, float), side="right")


def iso_table(p, y):
    if len(y) < 200:
        return None
    return IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(p, y).predict(GRID) * 100


def season_read(tables, p, doy):
    sw = sc.season_weights(np.asarray(doy))
    vals = np.stack([np.interp(p, GRID, t) for t in tables], axis=1)
    return (vals * sw).sum(1)


def season_tables(tr):
    return [iso_table(tr.app[tr.season == s], tr.y[tr.season == s]) for s in range(4)]


def split_tables(tr, key, cuts):
    base = season_tables(tr)
    c = cls(tr[key], cuts)
    out = []
    for k in range(len(cuts) + 1):
        tabs = season_tables(tr[c == k])
        out.append([t if t is not None else b for t, b in zip(tabs, base)])
    return out


def split_read(tabs, te, key, cuts):
    c = cls(te[key], cuts)
    p, doy = te.app.to_numpy(float), te.doy.to_numpy()
    out = np.zeros(len(te))
    for k, t in enumerate(tabs):
        m = c == k
        if m.any():
            out[m] = season_read(t, p[m], doy[m])
    return out


def lr_x(d):
    season = np.eye(4)[d.season.to_numpy()][:, 1:]
    return np.column_stack([d.app / 100, d.dmax / 100, np.log1p(d.dmm), (d.app / 100) * (d.dmax / 100), season])


class Fit:
    def __init__(self, tr):
        self.season = season_tables(tr)
        self.by_max = split_tables(tr, "dmax", MAX_CUTS)
        self.by_mm = split_tables(tr, "dmm", MM_CUTS)
        sub = tr.sample(min(len(tr), 600_000), random_state=0)
        self.lr = LogisticRegression(max_iter=1000).fit(lr_x(sub), sub.y)

    def predict(self, te):
        return {"season": season_read(self.season, te.app.to_numpy(float), te.doy.to_numpy()),
                "season x day max": split_read(self.by_max, te, "dmax", MAX_CUTS),
                "season x day amount": split_read(self.by_mm, te, "dmm", MM_CUTS),
                "logistic (reference)": self.lr.predict_proba(lr_x(te))[:, 1] * 100}


def shipped(te):
    text = (sc.SRC / "rainTables.ts").read_text()
    body = text[text.index("= [") + 3: text.rindex("]")]
    tabs = [np.array(json.loads("[" + r.strip().rstrip(",").strip("[]") + "]")) for r in body.strip().splitlines()]
    return season_read(tabs, te.app.to_numpy(float), te.doy.to_numpy())


def archive(split):
    fc, obs = hourly()
    d = fc.merge(obs, on=["s", "time"], how="inner").dropna(subset=["pi", "pe", "rain"])
    d = features(d.reset_index(drop=True))
    d["y"] = (d.rain >= 0.1).astype(int)
    d["test"] = d.day >= split
    d["fold"] = (d.s * 7919 % 101) % FOLDS
    return d


def log_rows(log_dir, obs_dir, max_km=3.0):
    """The forecast log's Open-Meteo hours at stations within max_km, today and tomorrow, with the day features."""
    st = pd.read_csv(sc.HERE / "stations.csv")
    st = st[st.active]
    rows = []
    for f in sorted(Path(log_dir).glob("log_*.json.gz")):
        e = json.loads(gzip.decompress(f.read_bytes()))
        at = pd.Timestamp(e["at"]).tz_convert("UTC")
        local_day = at.tz_convert(TZ).normalize().tz_localize(None)
        pts = {p["id"]: (p["lat"], p["lon"]) for part in ("cities", "inca") for p in (e.get(part) or {}).get("points", [])}
        for pid, om in (e.get("openMeteo") or {}).items():
            if pid not in pts or not om or not om.get("time0"):
                continue
            lat, lon = pts[pid]
            dist = np.hypot((st.lat - lat) * 111.2, (st.lon - lon) * 111.2 * np.cos(np.radians(lat)))
            i = int(np.argmin(dist.to_numpy()))
            if dist.iloc[i] > max_km:
                continue
            sid = int(st.stationId.iloc[i])
            n = len(om.get("precipitation_probability_icon_seamless") or [])
            if not n:
                continue
            get = lambda k: [np.nan if v is None else v for v in (om.get(k) or [None] * n)]  # noqa: E731
            df = pd.DataFrame({"time": pd.date_range(pd.Timestamp(om["time0"]), periods=n, freq="h"), "s": sid,
                               "pi": get("precipitation_probability_icon_seamless"),
                               "pe": get("precipitation_probability_ecmwf_ifs025"),
                               "ri": get("precipitation_icon_seamless"), "re": get("precipitation_ecmwf_ifs025")})
            df["issued"] = at
            df["lead"] = (local_date(df.time) - local_day).dt.days
            df["key"] = f"{f.name}:{pid}"
            rows.append(df)
    d = pd.concat(rows, ignore_index=True)
    d = d.groupby("key", group_keys=False).apply(features)  # day values from each issue's own hours
    d = d[(d.time > d.issued.dt.tz_localize(None)) & d.lead.isin([0, 1])]
    d = d.drop_duplicates(["issued", "time", "s"])
    parts = sorted(Path(obs_dir).glob("*.parquet")) if Path(obs_dir).is_dir() else [Path(obs_dir)]
    obs = pd.concat([pd.read_parquet(p, columns=["time", "station_id", "rain"]) for p in parts], ignore_index=True)
    obs = obs.rename(columns={"station_id": "s"})
    obs["time"] = pd.to_datetime(obs.time, utc=True).dt.tz_localize(None)
    obs = obs.drop_duplicates(["s", "time"])
    d = d.merge(obs, on=["s", "time"], how="inner").dropna(subset=["rain", "pi", "pe"])
    d["y"] = (d.rain >= 0.1).astype(int)
    return d.reset_index(drop=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    ap.add_argument("--log", default=str(sc.HERE / "data" / "forecast_log"))
    ap.add_argument("--obs", default=str(sc.HERE / "data" / "processed" / "ims_hourly"))
    args = ap.parse_args()
    d = archive(pd.Timestamp(args.split))
    tr_all, te = d[~d.test], d[d.test].copy()
    names = ["season", "season x day max", "season x day amount", "logistic (reference)"]
    preds = {k: np.full(len(te), np.nan) for k in names}
    for f in range(FOLDS):
        m = (te.fold == f).to_numpy()
        for k, v in Fit(tr_all[tr_all.fold != f]).predict(te[m]).items():
            preds[k][m] = v
        print("fold", f, flush=True)
    y = te.y.to_numpy()
    res = {"info": {"split": args.split, "train_hours": int(len(tr_all)), "test_hours": int(len(te))}, "archive": {}, "log": {}}
    cands = {"raw": te.app.to_numpy(float), "shipped table": shipped(te), **preds}
    base = cands["season"]
    wet = te.day.dt.month.isin([11, 12, 1, 2, 3]).to_numpy()
    for k, p in cands.items():
        res["archive"][k] = {"all": summary(p, y), "wet season": summary(p[wet], y[wet])}
        if k not in ("season",):
            res["archive"][k]["brier_minus_season_95ci"] = bootstrap_diff(base, p, y, te.day.to_numpy())
    # The log, with every candidate fitted on the whole archive.
    fit = Fit(d)
    lg = log_rows(args.log, args.obs)
    lg_c = {"raw": lg.app.to_numpy(float), "shipped table": shipped(lg), **fit.predict(lg)}
    for lead, name in ((0, "today"), (1, "tomorrow")):
        m = (lg.lead == lead).to_numpy()
        yy = lg.y.to_numpy()[m]
        res["log"][name] = {k: summary(p[m], yy) for k, p in lg_c.items()}
        for k, p in lg_c.items():
            if k != "season":
                res["log"][name][k]["brier_minus_season_95ci"] = bootstrap_diff(
                    lg_c["season"][m], p[m], yy, lg.time.dt.normalize().to_numpy()[m])
    res["info"]["log_hours"] = int(len(lg))
    res["info"]["log_from"], res["info"]["log_to"] = str(lg.time.min()), str(lg.time.max())
    json.dump(res, open(sc.OUT / "rain_regime_check.json", "w"), indent=1, ensure_ascii=False)

    L = ["# Does the hourly rain calibration need the day's weather?", "",
         f"Generated by `research/verification/rain_regime_check.py`. Archive: fitted before {args.split} "
         f"({res['info']['train_hours']:,} station-hours), scored on {res['info']['test_hours']:,} later station-hours at "
         "stations each fit did not see. Log: the Worker's forecast log "
         f"({res['info']['log_from']} to {res['info']['log_to']} UTC, {res['info']['log_hours']:,} hours, today and "
         "tomorrow), every candidate fitted on the whole archive. Event: > 0.1 mm in the hour. "
         "Brier − season: the candidate's Brier minus the refitted seasonal table's, 95 % interval, days resampled "
         "(negative is better).", "",
         "## Archive, later year", "",
         "| candidate | Brier | skill | wet-season Brier | wet-season skill | mean shown | rained | Brier − season |",
         "|---|---:|---:|---:|---:|---:|---:|---|"]
    for k, r in res["archive"].items():
        a, w = r["all"], r["wet season"]
        ci = r.get("brier_minus_season_95ci")
        L.append(f"| {k} | {a['brier']} | {a['skill']} | {w['brier']} | {w['skill']} | {a['mean_shown']} % | {a['rained']} % | "
                 f"{'' if ci is None else f'{ci[0]:+.5f} … {ci[1]:+.5f}'} |")
    for name, r in res["log"].items():
        L += ["", f"## Forecast log, {name}", "", "| candidate | n | Brier | skill | mean shown | rained | Brier − season |",
              "|---|---:|---:|---:|---:|---:|---|"]
        for k, s in r.items():
            ci = s.get("brier_minus_season_95ci")
            L.append(f"| {k} | {s['n']:,} | {s['brier']} | {s['skill']} | {s['mean_shown']} % | {s['rained']} % | "
                     f"{'' if ci is None else f'{ci[0]:+.5f} … {ci[1]:+.5f}'} |")
        for k in ("shipped table", "season x day max"):
            L += ["", f"Reliability, {name}, {k}:", "", "| shown | n | mean shown | rained |", "|---|---:|---:|---:|"]
            L += [f"| {b[0]} | {b[1]:,} | {b[2]} % | {b[3]} % |" for b in r[k]["bins"]]
    (sc.OUT / "rain_regime_check.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()

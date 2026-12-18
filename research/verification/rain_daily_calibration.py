"""Calibrating the daily chance of rain the week rows show, against IMS rain gauges.

    python3 research/verification/rain_daily_calibration.py [--split 2025-11-01] [--write]

The week row shows `precipProbMax`: the 0.6/0.4 blend of icon_seamless's and ecmwf_ifs025's daily
precipitation_probability_max (data/openMeteo/mapDays.ts), uncalibrated, while every hour beside it is calibrated
(rain_calibration.py, correction/rainTables.ts). This fits P(rain on the day | the shown daily number) the same way and
keeps it only if it beats the raw number on later days at stations it was not fitted on.

Event: >= 0.1 mm at the station in the local (Asia/Jerusalem) day, from the IMS hourly rows that end 01:00 .. 24:00
(each row is the hour that ends at its stamp, as Open-Meteo's are); days with fewer than 22 of the 24 hours are left out.
Forecast: Open-Meteo's daily values are the max (probability) and sum (precipitation) of the hourly values stamped
00:00 .. 23:00 local (checked against the live API on 18 Dec 2026), rebuilt here from the archive's hourly columns:
om-archive/pass4 precipitation_probability and pass3 precipitation, the latest run only (Open-Meteo keeps no older runs
of the probability, so like the hourly table this is fitted on "today" and read at every lead).

Candidates (each deployable as a table):
  raw              the app today
  isotonic         one monotone 0..100 table
  isotonic/season  one per season, read smoothly between season centres (like the hourly table)
  isotonic/season x amount   the same, split by the day's blended precipitation sum (< 1 mm, >= 1 mm)
  logistic         reference: both models' maxima and sums and the season
Every candidate is fitted five times, each without one fifth of the stations, and scored on the stations it did not
see, on days from --split. Writes results/rain_daily_calibration.json and .md, and with --write the shipped table
src/domain/correction/rainDayTables.ts.
"""
from __future__ import annotations

import argparse
import gzip
import json

import numpy as np
import pandas as pd
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression

import scorecard as sc

FOLDS = 5
GRID = np.arange(101)
TZ = "Asia/Jerusalem"
AMOUNT_MM = 1.0


def hourly():
    """Station hours (UTC, hour-ending) with both models' probability and precipitation, and the gauge."""
    frames = []
    for f in sorted((sc.ARCH / "pass4").glob("*.json.gz")):
        sid = int(f.name.split("_")[0])
        part = None
        for pas, cols in (("pass4", {"pi": "precipitation_probability_icon_seamless", "pe": "precipitation_probability_ecmwf_ifs025"}),
                          ("pass3", {"ri": "precipitation_icon_seamless", "re": "precipitation_ecmwf_ifs025"})):
            path = sc.ARCH / pas / f.name
            if not path.exists():
                continue
            h = json.loads(gzip.open(path).read())["hourly"]
            n = len(h["time"])
            df = pd.DataFrame({"time": pd.to_datetime(h["time"]), "s": sid,
                               **{k: pd.array(h.get(c, [None] * n), dtype="Float64").astype("float32") for k, c in cols.items()}})
            part = df if part is None else part.merge(df, on=["time", "s"], how="left")
        frames.append(part)
    fc = pd.concat(frames, ignore_index=True)
    obs = pd.read_parquet(sc.OBS, columns=["time", "station_id", "rain"]).rename(columns={"station_id": "s"})
    obs["time"] = pd.to_datetime(obs["time"], utc=True).dt.tz_localize(None)
    return fc, obs


def local_date(utc):
    return utc.dt.tz_localize("UTC").dt.tz_convert(TZ).dt.tz_localize(None).dt.normalize()


def daily(split):
    fc, obs = hourly()
    # Open-Meteo's day: the hourly stamps 00:00 .. 23:00 local.
    fc["day"] = local_date(fc.time)
    g = fc.groupby(["s", "day"])
    fd = g.agg(pi=("pi", "max"), pe=("pe", "max"), ri=("ri", "sum"), re=("re", "sum"), n=("pi", "count"),
               nr=("ri", "count"))
    fd = fd[fd.n == 24].reset_index()
    # The gauge's day: the hours that begin in it (rows stamped 01:00 .. 24:00).
    obs["day"] = local_date(obs.time - pd.Timedelta(hours=1))
    od = obs.groupby(["s", "day"]).agg(obs=("rain", "sum"), m=("rain", "count")).reset_index()
    od = od[od.m >= 22]
    d = fd.merge(od, on=["s", "day"], how="inner")
    d["ri"] = d.ri.where(d.nr > 0)
    d["re"] = d.re.where(d.nr > 0)
    d = d.dropna(subset=["pi", "pe"]).reset_index(drop=True)
    w = sc.icon_weight(0)
    d["app"] = sc.blend_number(d.pi.astype(float), d.pe.astype(float), w)
    d["amount"] = sc.blend_number(d.ri.astype(float), d.re.astype(float), w).fillna(0)
    d["y"] = (d.obs >= 0.1).astype(int)
    d["season"] = d.day.dt.month.map(sc.SEASON_OF_MONTH).astype(int)
    d["doy"] = d.day.dt.dayofyear
    d["test"] = d.day >= split
    d["fold"] = (d.s * 7919 % 101) % FOLDS
    meta = {s["id"]: s for s in json.load(open(sc.HERE / "om_stations.json"))}
    d["region"] = [sc.region(meta[s]["lat"], meta[s]["lon"], 0) if s in meta else "?" for s in d.s]
    return d


def iso_table(p, y):
    if len(y) == 0:
        return np.full(101, np.nan)
    iso = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(p, y)
    return iso.predict(GRID) * 100


def season_read(tables, d):
    sw = sc.season_weights(d.doy.to_numpy())
    p = d.app.to_numpy()
    vals = np.stack([np.interp(p, GRID, t) for t in tables], axis=1)
    return (vals * sw).sum(1)


def season_tables(train):
    return [iso_table(train.app[train.season == s], train.y[train.season == s]) for s in range(4)]


def logistic_features(d):
    season = np.eye(4)[d.season.to_numpy()][:, 1:]
    return np.column_stack([d.pi / 100, d.pe / 100, np.log1p(d.ri.fillna(0)), np.log1p(d.re.fillna(0)),
                            d.amount >= AMOUNT_MM, season])


def fit_predict(train, test):
    out = {"isotonic": np.interp(test.app, GRID, iso_table(train.app, train.y)),
           "isotonic/season": season_read(season_tables(train), test)}
    wet_tr, wet_te = train.amount >= AMOUNT_MM, (test.amount >= AMOUNT_MM).to_numpy()
    dry_tabs, wet_tabs = season_tables(train[~wet_tr]), season_tables(train[wet_tr])
    # A season with too few wet days keeps its all-days table.
    all_tabs = season_tables(train)
    wet_tabs = [w if np.isfinite(w).all() else a for w, a in zip(wet_tabs, all_tabs)]
    out["isotonic/season x amount"] = np.where(wet_te, season_read(wet_tabs, test), season_read(dry_tabs, test))
    lr = LogisticRegression(max_iter=1000).fit(logistic_features(train), train.y)
    out["logistic (reference)"] = lr.predict_proba(logistic_features(test))[:, 1] * 100
    return out


def brier(p, y):
    return float(((p / 100 - y) ** 2).mean())


def summary(p, y):
    clim = y.mean()
    ref = clim * (1 - clim)
    b = brier(p, y)
    bins = []
    for lo in range(0, 100, 10):
        m = (p >= lo) & ((p < lo + 10) if lo < 90 else (p <= 100))
        if m.sum() >= 30:
            bins.append([f"{lo}-{lo + 10}%", int(m.sum()), round(float(p[m].mean()), 1), round(float(y[m].mean() * 100), 1)])
    return {"n": int(len(y)), "brier": round(b, 5), "skill": round(1 - b / ref, 3) if ref > 0 else None,
            "mean_shown": round(float(p.mean()), 2), "rained": round(float(clim * 100), 2), "bins": bins}


def bootstrap_diff(p, q, y, days, reps=1000, seed=1):
    """95 % interval of Brier(q) - Brier(p), resampling whole dates (stations share a day's weather)."""
    rng = np.random.default_rng(seed)
    codes, uniq = pd.factorize(days)
    sp = np.bincount(codes, (p / 100 - y) ** 2)
    sq = np.bincount(codes, (q / 100 - y) ** 2)
    n = np.bincount(codes)
    diffs = []
    for _ in range(reps):
        k = rng.integers(0, len(uniq), len(uniq))
        diffs.append((sq[k].sum() - sp[k].sum()) / n[k].sum())
    return [round(float(np.percentile(diffs, 2.5)), 5), round(float(np.percentile(diffs, 97.5)), 5)]


TS_OUT = sc.SRC / "rainDayTables.ts"


def write_ts(res, split):
    rows = "".join("  [" + ", ".join(f"{x:.1f}" for x in t) + "],\n" for t in res["tables"]["isotonic_season"])
    a = res["all"]
    TS_OUT.write_text(f"""// Generated by research/verification/rain_daily_calibration.py — do not edit by hand.
// Chance of rain on the day (>= 0.1 mm at an IMS gauge in the local day), by season (winter, spring, summer, autumn),
// indexed by the app's blended daily precipitation_probability_max 0..100. Fitted on {res['info']['train_days']:,}
// station-days before {split}; held-out Brier skill {a['raw (the app today)']['skill']} -> {a['isotonic/season']['skill']}
// (results/rain_daily_calibration.md).
export const RAIN_DAY_CHANCE: readonly (readonly number[])[] = [
{rows}]
""")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    ap.add_argument("--write", action="store_true", help="write the shipped table (only if it clearly improves)")
    args = ap.parse_args()
    split = pd.Timestamp(args.split)
    d = daily(split)
    tr_all, te = d[~d.test], d[d.test].copy()
    names = ["isotonic", "isotonic/season", "isotonic/season x amount", "logistic (reference)"]
    preds = {k: np.full(len(te), np.nan) for k in names}
    for f in range(FOLDS):
        tr = tr_all[tr_all.fold != f]
        m = (te.fold == f).to_numpy()
        for k, v in fit_predict(tr, te[m]).items():
            preds[k][m] = v
    y = te.y.to_numpy()
    raw = te.app.to_numpy()
    cands = {"raw (the app today)": raw, **preds}
    res = {"info": {"split": args.split, "train_days": int(len(tr_all)), "test_days": int(len(te)),
                    "stations": int(d.s.nunique()), "test_from": str(te.day.min().date()), "test_to": str(te.day.max().date())},
           "all": {}, "season": {}, "region": {}, "wet_season": {}}
    for k, p in cands.items():
        res["all"][k] = summary(p, y)
        if k != "raw (the app today)":
            res["all"][k]["brier_minus_raw_95ci"] = bootstrap_diff(raw, p, y, te.day.to_numpy())
    for key in ("season", "region"):
        for g in sorted(te[key].unique()):
            m = (te[key] == g).to_numpy()
            res[key][sc.SEASONS[g] if key == "season" else g] = {k: summary(p[m], y[m]) for k, p in cands.items()}
    wet = te.day.dt.month.isin([11, 12, 1, 2, 3]).to_numpy()
    res["wet_season"] = {k: summary(p[wet], y[wet]) for k, p in cands.items()}
    res["tables"] = {"isotonic_season": [[round(float(x), 2) for x in t] for t in season_tables(tr_all)]}
    sc.OUT.mkdir(exist_ok=True)
    json.dump(res, open(sc.OUT / "rain_daily_calibration.json", "w"), indent=1, ensure_ascii=False)
    if args.write:
        write_ts(res, args.split)

    L = ["# Calibrating the daily chance of rain", "",
         f"Generated by `research/verification/rain_daily_calibration.py`. Fitted on station-days before {args.split} "
         f"({res['info']['train_days']:,}), scored on {res['info']['test_days']:,} later station-days "
         f"({res['info']['test_from']} to {res['info']['test_to']}) at {res['info']['stations']} IMS stations, each by a fit "
         "that did not see it. Event: >= 0.1 mm in the local day. The shown number: the 0.6/0.4 blend of each model's "
         "daily maximum probability, as the week row. Latest run only (\"today\").", "",
         "| forecast | Brier | skill vs climatology | mean shown | rained | Brier − raw, 95 % (dates resampled) |",
         "|---|---:|---:|---:|---:|---|"]
    for k, s in res["all"].items():
        ci = s.get("brier_minus_raw_95ci")
        L.append(f"| {k} | {s['brier']} | {s['skill']} | {s['mean_shown']} % | {s['rained']} % | "
                 f"{'' if ci is None else f'{ci[0]:+.5f} … {ci[1]:+.5f}'} |")
    L += ["", "Wet season (Nov–Mar) only:", "", "| forecast | n | Brier | skill | mean shown | rained |", "|---|---:|---:|---:|---:|---:|"]
    L += [f"| {k} | {s['n']:,} | {s['brier']} | {s['skill']} | {s['mean_shown']} % | {s['rained']} % |"
          for k, s in res["wet_season"].items()]
    L += ["", "Skill by season and region (vs that group's own rain frequency):", "",
          "| group | n | rained | " + " | ".join(cands) + " |", "|---|---:|---:|" + "---:|" * len(cands)]
    for key in ("season", "region"):
        for g, r in res[key].items():
            first = next(iter(r.values()))
            L.append(f"| {g} | {first['n']:,} | {first['rained']} % | " + " | ".join(f"{r[k]['skill']}" for k in cands) + " |")
    for k in cands:
        L += ["", f"Reliability, {k} (shown → rained):", "", "| shown | n | mean shown | rained |", "|---|---:|---:|---:|"]
        L += [f"| {b[0]} | {b[1]:,} | {b[2]} % | {b[3]} % |" for b in res["all"][k]["bins"]]
    (sc.OUT / "rain_daily_calibration.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()

"""Calibrating the hourly chance of rain the app shows, against IMS rain gauges.

    python3 research/verification/rain_calibration.py

The scorecard (scorecard.py) found the hourly probability overconfident: "50-60 %" rained 30 % of the time. This tests
candidate calibrations of the app's hourly number (plain blend of icon_seamless and ecmwf_ifs025
precipitation_probability, ICON 0.6), each kept only if it beats the raw number on hours and stations it was not fitted on.

Event: > 0.1 mm measured in the hour at the station (Open-Meteo's definition of precipitation probability).
Data: om-archive/pass4 (precipitation_probability, latest run only: Open-Meteo keeps no older runs of it, so this is
"today" only), pass3 (hourly precipitation, latest run), IMS hourly rain.
Fit: hours before --split; every candidate is fitted five times, each time without one fifth of the stations, and
scores only the stations it did not see. Test: hours from --split.

Candidates (all deployable in the app as a table or a few coefficients):
  raw              the app today
  ICON alone       the scorecard found it better than the blend hourly
  isotonic         monotone map of the app's number to the observed frequency (one 0..100 table)
  isotonic/season  the same per season (four tables, read smoothly between season centres like the other tables)
  logistic         logistic regression on both models' probabilities and precipitation amounts and the season
A gradient-boosted model is fitted as a reference for what more features could give; it is not a candidate.

Writes results/rain_calibration.json and .md.
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.isotonic import IsotonicRegression
from sklearn.linear_model import LogisticRegression

import scorecard as sc

FOLDS = 5
GRID = np.arange(101)


def frame(split):
    df, _ = sc.load(split)
    d = pd.DataFrame({
        "s": df.station_id, "day": df.day, "time": df.time, "test": df.test, "season": df.season, "hour": df.hour,
        "region": df.region, "doy": df.doy,
        "pi": df.pop_icon_l0.astype(float), "pe": df.pop_ecmwf_l0.astype(float),
        "ri": df.rain_icon_l0.astype(float), "re": df.rain_ecmwf_l0.astype(float), "obs": df.rain.astype(float),
    })
    d = d.dropna(subset=["pi", "pe", "obs"]).reset_index(drop=True)
    d["ri"] = d.ri.fillna(0)
    d["re"] = d.re.fillna(0)
    d["app"] = sc.blend_number(d.pi, d.pe, sc.icon_weight(0))
    d["y"] = (d.obs >= 0.1).astype(int)
    d["fold"] = (d.s * 7919 % 101) % FOLDS
    return d


def logistic_features(d):
    season = np.eye(4)[d.season.to_numpy()][:, 1:]
    return np.column_stack([d.pi / 100, d.pe / 100, np.log1p(d.ri), np.log1p(d.re), (d.ri >= 0.1), (d.re >= 0.1), season])


def gbm_features(d):
    return np.column_stack([d.pi, d.pe, d.ri, d.re, d.season, d.hour, d.doy])


def iso_table(p, y):
    iso = IsotonicRegression(y_min=0, y_max=1, out_of_bounds="clip").fit(p, y)
    return iso.predict(GRID) * 100


def season_read(tables, d):
    sw = sc.season_weights(d.doy.to_numpy())
    p = d.app.to_numpy()
    vals = np.stack([np.interp(p, GRID, t) for t in tables], axis=1)  # (n, 4)
    return (vals * sw).sum(1)


def fit_predict(train, test):
    out = {}
    out["isotonic"] = np.interp(test.app, GRID, iso_table(train.app, train.y))
    tabs = [iso_table(train.app[train.season == s], train.y[train.season == s]) for s in range(4)]
    out["isotonic/season"] = season_read(tabs, test)
    lr = LogisticRegression(C=1.0, max_iter=500).fit(logistic_features(train), train.y)
    out["logistic"] = lr.predict_proba(logistic_features(test))[:, 1] * 100
    sub = train.sample(min(len(train), 400_000), random_state=0)
    gbm = HistGradientBoostingClassifier(max_iter=200, learning_rate=0.1, max_leaf_nodes=31, random_state=0)
    gbm.fit(gbm_features(sub), sub.y)
    out["gradient boosting (reference)"] = gbm.predict_proba(gbm_features(test))[:, 1] * 100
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
        if m.sum() >= 50:
            bins.append([f"{lo}-{lo + 10}%", int(m.sum()), round(float(p[m].mean()), 1), round(float(y[m].mean() * 100), 1)])
    return {"n": int(len(y)), "brier": round(b, 5), "skill": round(1 - b / ref, 3), "mean_shown": round(float(p.mean()), 2),
            "rained": round(float(clim * 100), 2), "bins": bins}


def bootstrap_diff(p, q, y, days, reps=500, seed=1):
    """95 % interval of Brier(q) - Brier(p), resampling whole days (hours of one day share the weather)."""
    rng = np.random.default_rng(seed)
    codes, uniq = pd.factorize(days)
    se_p = (p / 100 - y) ** 2
    se_q = (q / 100 - y) ** 2
    sp = np.bincount(codes, se_p)
    sq = np.bincount(codes, se_q)
    n = np.bincount(codes)
    diffs = []
    for _ in range(reps):
        k = rng.integers(0, len(uniq), len(uniq))
        diffs.append((sq[k].sum() - sp[k].sum()) / n[k].sum())
    return [round(float(np.percentile(diffs, 2.5)), 5), round(float(np.percentile(diffs, 97.5)), 5)]


TS_OUT = sc.SRC / "rainTables.ts"


def write_ts(res, split):
    """The shipped table: isotonic per season, fitted on every station and the hours before the split."""
    rows = "".join("  [" + ", ".join(f"{x:.1f}" for x in t) + "],\n" for t in res["tables"]["isotonic_season"])
    TS_OUT.write_text(f"""// Generated by research/verification/rain_calibration.py — do not edit by hand.
// Chance of rain in the hour (> 0.1 mm at an IMS gauge), by season (winter, spring, summer, autumn), indexed by the
// app's blended hourly precipitation_probability 0..100. Fitted on {res['info']['train_hours']:,} station-hours before {split};
// held-out Brier skill {res['all']['raw (the app today)']['skill']} -> {res['all']['isotonic/season']['skill']} (results/rain_calibration.md).
export const RAIN_CHANCE: readonly (readonly number[])[] = [
{rows}]
""")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    args = ap.parse_args()
    d = frame(pd.Timestamp(args.split))
    tr_all, te = d[~d.test], d[d.test].copy()
    preds = {k: np.full(len(te), np.nan) for k in ["isotonic", "isotonic/season", "logistic", "gradient boosting (reference)"]}
    for f in range(FOLDS):
        tr = tr_all[tr_all.fold != f]
        m = (te.fold == f).to_numpy()
        for k, v in fit_predict(tr, te[m]).items():
            preds[k][m] = v
        print("fold", f, "done")
    y = te.y.to_numpy()
    cands = {"raw (the app today)": te.app.to_numpy(), "ICON alone": te.pi.to_numpy(), **preds}
    res = {"info": {"split": args.split, "train_hours": int(len(tr_all)), "test_hours": int(len(te)),
                    "stations": int(d.s.nunique())}, "all": {}, "season": {}, "region": {}, "day_max": {}}
    for k, p in cands.items():
        res["all"][k] = summary(p, y)
        if k != "raw (the app today)":
            res["all"][k]["brier_minus_raw_95ci"] = bootstrap_diff(cands["raw (the app today)"], p, y, te.day.to_numpy())
    for key in ("season", "region"):
        for g in sorted(te[key].unique()):
            m = (te[key] == g).to_numpy()
            name = sc.SEASONS[g] if key == "season" else g
            res[key][name] = {k: summary(p[m], y[m]) for k, p in cands.items()}
    # The app's daily number is Open-Meteo's own daily maximum, not built from the hours, so it is unaffected; this
    # checks that the calibrated hours would not contradict it (max over the day of the calibrated hourly value).
    g = te.assign(**{f"c{i}": v for i, v in enumerate(cands.values())}).groupby(["s", "day"])
    day = g.agg(y=("y", "max"), n=("y", "count"), **{f"c{i}": (f"c{i}", "max") for i in range(len(cands))})
    day = day[day.n >= 22]
    res["day_max"] = {k: summary(day[f"c{i}"].to_numpy(), day.y.to_numpy()) for i, k in enumerate(cands)}
    # Shipped candidate tables, refitted on all training hours and stations
    res["tables"] = {"isotonic": [round(float(x), 2) for x in iso_table(tr_all.app, tr_all.y)],
                     "isotonic_season": [[round(float(x), 2) for x in iso_table(tr_all.app[tr_all.season == s],
                                                                                tr_all.y[tr_all.season == s])]
                                         for s in range(4)]}
    json.dump(res, open(sc.OUT / "rain_calibration.json", "w"), indent=1, ensure_ascii=False)
    write_ts(res, args.split)

    L = ["# Calibrating the hourly chance of rain", "",
         f"Generated by `research/verification/rain_calibration.py`. Fitted on hours before {args.split} "
         f"({res['info']['train_hours']:,} station-hours), scored on {res['info']['test_hours']:,} later station-hours "
         f"at {res['info']['stations']} IMS stations, each scored by a fit that did not see it. Event: > 0.1 mm in the hour. "
         "Latest run only (\"today\"): Open-Meteo keeps no older runs of the probability.", "",
         "| forecast | Brier | skill vs climatology | mean shown | rained | Brier − raw, 95 % (days resampled) |",
         "|---|---:|---:|---:|---:|---|"]
    for k, s in res["all"].items():
        ci = s.get("brier_minus_raw_95ci")
        L.append(f"| {k} | {s['brier']} | {s['skill']} | {s['mean_shown']} % | {s['rained']} % | "
                 f"{'' if ci is None else f'{ci[0]:+.5f} … {ci[1]:+.5f}'} |")
    L += ["", "Skill by season and region (Brier skill vs that group's own rain frequency):", "",
          "| group | n | rained | " + " | ".join(cands) + " |", "|---|---:|---:|" + "---:|" * len(cands)]
    for key in ("season", "region"):
        for g, r in res[key].items():
            first = next(iter(r.values()))
            L.append(f"| {g} | {first['n']:,} | {first['rained']} % | " + " | ".join(f"{r[k]['skill']}" for k in cands) + " |")
    for k in ("raw (the app today)", "isotonic", "isotonic/season", "logistic"):
        L += ["", f"Reliability, {k} (shown → rained):", "", "| shown | n | mean shown | rained |", "|---|---:|---:|---:|"]
        L += [f"| {b[0]} | {b[1]:,} | {b[2]} % | {b[3]} % |" for b in res["all"][k]["bins"]]
    L += ["", "Day maximum of the hourly values (the app's daily number is Open-Meteo's own and is unaffected):", "",
          "| forecast | Brier | skill |", "|---|---:|---:|"]
    L += [f"| {k} | {s['brier']} | {s['skill']} |" for k, s in res["day_max"].items()]
    (sc.OUT / "rain_calibration.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()

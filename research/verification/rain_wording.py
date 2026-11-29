"""Do the text's rain phrases mean what they say? Checked against IMS gauges on 12-hour windows.

    python3 research/verification/rain_wording.py

The summary text (text/hazard.ts, text/compose.ts) reads the highest hourly chance in a window (text/facts.ts rainProb):
  < 30 %  nothing          30-54 %  "ייתכן גשם מקומי"      >= 55 %  "צפוי גשם"
  >= 80 % and a forecast >= 7 mm   "גשם משמעותי"   (config/thresholds.ts rain: possible, likely, heavy, heavyMm)
Today the chance it reads is the raw blend; the hourly strip and "rain within three hours" read the chance calibrated
against IMS gauges (domain/correction/rain.ts). Which should the text read, and at which thresholds?

Windows: 06-18 and 18-06 Israel standard time at each station, with at least 10 hours of both forecast and gauge.
Event: rain somewhere in the window (> 0.1 mm in an hour); "significant": 10 mm or more in the window (the gauge amount
the 7 mm forecast threshold was matched to). Forecast: latest run only (Open-Meteo keeps no older runs of the chance),
i.e. what the text says for today and tonight. The calibrated chance for a station comes from a fit without it
(rain_calibration.py's five folds). Thresholds are chosen on windows before --split and scored on windows after it.
Writes results/rain_wording.json and .md.
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd

import rain_calibration as rc
import scorecard as sc

PHRASES = ["nothing", "ייתכן גשם מקומי", "צפוי גשם"]


def windows(split):
    d = rc.frame(split)
    d["amount"] = sc.blend_number(d.ri, d.re, sc.icon_weight(0))
    chance = np.full(len(d), np.nan)
    for f in range(rc.FOLDS):
        tr = d[~d.test & (d.fold != f)]
        tabs = [rc.iso_table(tr.app[tr.season == s], tr.y[tr.season == s]) for s in range(4)]
        m = (d.fold == f).to_numpy()
        chance[m] = rc.season_read(tabs, d[m])
    d["chance"] = chance
    std = d.time + pd.Timedelta(hours=2)
    d["window"] = (std - pd.Timedelta(hours=6)).dt.floor("12h")
    g = d.groupby(["s", "window"]).agg(raw=("app", "max"), chance=("chance", "max"), amount=("amount", "sum"),
                                       rained=("y", "max"), mm=("obs", "sum"), n=("y", "count"), test=("test", "first"),
                                       season=("season", "first"), region=("region", "first")).reset_index()
    return g[g.n >= 10]


def phrase(p, possible, likely):
    return np.where(p >= likely, 2, np.where(p >= possible, 1, 0))


def table(w, p, possible, likely):
    ph = phrase(p, possible, likely)
    rows = {}
    for i, name in enumerate(PHRASES):
        m = ph == i
        rows[name] = {"windows": int(m.sum()), "rained_pct": round(float(w.rained[m].mean() * 100), 1) if m.any() else None,
                      "mean_chance": round(float(p[m].mean()), 1) if m.any() else None}
    said = ph >= 1
    o = w.rained.to_numpy().astype(bool)
    h, fa, mi = int((said & o).sum()), int((said & ~o).sum()), int((~said & o).sum())
    n = len(o)
    rand = (h + fa) * (h + mi) / n
    rows["any phrase"] = {"hits": h, "false_alarms": fa, "misses": mi,
                          "ets": round((h - rand) / (h + fa + mi - rand), 3) if h + fa + mi - rand else 0.0}
    return rows


def heavy(w, p, prob, mm):
    said = (p >= prob) & (w.amount >= mm)
    o = (w.mm >= 10).to_numpy()
    h, fa, mi = int((said & o).sum()), int((said & ~o).sum()), int((~said & o).sum())
    return {"said": int(said.sum()), "came_true_pct": round(100 * h / max(h + fa, 1), 1), "hits": h, "false_alarms": fa,
            "misses": mi, "caught_pct": round(100 * h / max(h + mi, 1), 1)}


def meaning_error(rows, target_possible=(30, 55), target_likely=55):
    """How far the phrases are from what they say: "ייתכן" should rain in 30-55 % of its windows, "צפוי" in >= 55 %,
    "nothing" in under 30 %. Sum of the misses, in percentage points."""
    err = 0.0
    r0, r1, r2 = (rows[p]["rained_pct"] for p in PHRASES)
    if r0 is not None:
        err += max(0, r0 - 30)
    if r1 is not None:
        err += max(0, target_possible[0] - r1) + max(0, r1 - target_possible[1])
    if r2 is not None:
        err += max(0, target_likely - r2)
    return round(err, 1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    args = ap.parse_args()
    w = windows(pd.Timestamp(args.split))
    tr, te = w[~w.test], w[w.test]
    res = {"split": args.split, "windows": {"training": int(len(tr)), "test": int(len(te))},
           "rained_pct": {"training": round(float(tr.rained.mean() * 100), 1), "test": round(float(te.rained.mean() * 100), 1)}}
    # Candidates: the chance the text reads, and its two thresholds, chosen on the training windows to make the phrases
    # mean what they say, ties broken by the ETS of "any phrase".
    grid = [(a, b) for a in range(10, 60, 5) for b in range(a + 10, 95, 5)]
    best = {}
    for src in ("raw", "chance"):
        scored = [(meaning_error(table(tr, tr[src].to_numpy(), a, b)), -table(tr, tr[src].to_numpy(), a, b)["any phrase"]["ets"], a, b)
                  for a, b in grid]
        e, nets, a, b = min(scored)
        best[src] = (a, b)
    cands = {"raw chance, 30 / 55 (the text today)": ("raw", 30, 55),
             "calibrated chance, 30 / 55": ("chance", 30, 55),
             f"raw chance, {best['raw'][0]} / {best['raw'][1]} (chosen)": ("raw", *best["raw"]),
             f"calibrated chance, {best['chance'][0]} / {best['chance'][1]} (chosen)": ("chance", *best["chance"])}
    res["candidates"] = {}
    for k, (src, a, b) in cands.items():
        res["candidates"][k] = {part: {**table(x, x[src].to_numpy(), a, b), "meaning_error": meaning_error(table(x, x[src].to_numpy(), a, b))}
                                for part, x in (("training", tr), ("test", te))}
    res["by_season_test"] = {sc.SEASONS[s]: {k: table(te[te.season == s], te[te.season == s][src].to_numpy(), a, b)
                                             for k, (src, a, b) in cands.items()} for s in sorted(te.season.unique())}
    res["significant"] = {part: {f"{src} >= {p} % and forecast >= {mm} mm": heavy(x, x[src].to_numpy(), p, mm)
                                 for src in ("raw", "chance") for p in (60, 70, 80) for mm in (5, 7, 10)}
                          for part, x in (("training", tr), ("test", te))}
    json.dump(res, open(sc.OUT / "rain_wording.json", "w"), indent=1, ensure_ascii=False)

    L = ["# Do the rain phrases mean what they say?", "", f"Generated by `research/verification/rain_wording.py`. "
         f"{res['windows']['training']:,} station windows of 12 hours before {args.split}, {res['windows']['test']:,} after; "
         f"rain fell in {res['rained_pct']['test']} % of the test windows. Today and tonight only (latest run).", "",
         "Rained = share of the windows given that phrase in which the gauge measured rain (> 0.1 mm in an hour). "
         "\"ייתכן\" should rain in about 30-55 % of its windows, \"צפוי\" in 55 % or more, and the windows with nothing "
         "said in under 30 %. Meaning error: percentage points outside those ranges, summed.", "",
         "| rule | sample | nothing: windows, rained | ייתכן: windows, rained | צפוי: windows, rained | meaning error | ETS of any phrase |",
         "|---|---|---:|---:|---:|---:|---:|"]
    for k, parts in res["candidates"].items():
        for part, r in parts.items():
            cell = lambda p: f"{r[p]['windows']:,}, {r[p]['rained_pct']} %"  # noqa: E731
            L.append(f"| {k} | {part} | {cell('nothing')} | {cell('ייתכן גשם מקומי')} | {cell('צפוי גשם')} | "
                     f"{r['meaning_error']} | {r['any phrase']['ets']} |")
    L += ["", "Test windows by season (rained % for ייתכן / צפוי):", "", "| season | " + " | ".join(cands) + " |",
          "|---|" + "---:|" * len(cands)]
    for s, rows in res["by_season_test"].items():
        L.append(f"| {s} | " + " | ".join(f"{rows[k]['ייתכן גשם מקומי']['rained_pct']} / {rows[k]['צפוי גשם']['rained_pct']}" for k in cands) + " |")
    L += ["", "\"גשם משמעותי\" (10 mm or more measured in the window):", "",
          "| rule | sample | said | came true | caught |", "|---|---|---:|---:|---:|"]
    for part, rules in res["significant"].items():
        L += [f"| {k} | {part} | {v['said']:,} | {v['came_true_pct']} % | {v['caught_pct']} % |" for k, v in rules.items()]
    (sc.OUT / "rain_wording.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()

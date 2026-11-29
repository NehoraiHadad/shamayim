"""Mean wind speed: does a national correction beat the plain blend the app shows?

    python3 research/verification/wind_correction.py

The scorecard found the blend about 1.1-1.4 km/h too low at every lead (10-minute mean at the hour, IMS). Candidates,
fitted on hours before --split and without the scored station (leave-one-station-out):
  plain blend       the app today
  additive table    + national lead x season x hour bias (as the gust correction)
  scale             x national lead x season x hour ratio of observed to forecast sums
  scale, capped     the scale limited to 0.8..1.5
Writes results/wind_correction.json and .md.
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd

import scorecard as sc

LEADS = ["l0", "l1", "l2"]


def loso_ratio(df, f, o, train):
    """Smoothed season x hour table of sum(o)/sum(f) without each station: function station -> table."""
    d = pd.DataFrame({"s": df.station_id, "season": df.season, "hour": df.hour, "f": f, "o": o})[train & f.notna() & o.notna()]
    sums = d.groupby(["s", "season", "hour"])[["f", "o"]].sum()
    tot = sums.groupby(level=[1, 2]).sum()

    def grid(t):
        return (t.o / t.f).unstack().reindex(index=range(4), columns=range(24)).to_numpy(dtype=float)
    full = grid(tot)
    have = set(sums.index.get_level_values(0))
    cache = {}

    def without(s):
        if s not in have:
            return full
        if s not in cache:
            cache[s] = grid(tot.sub(sums.loc[s], fill_value=0))
        return cache[s]
    return without


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    args = ap.parse_args()
    df, _ = sc.load(pd.Timestamp(args.split))
    obs = df.ws_at_hour.astype(float) * sc.KMH
    train, test = (~df.test).to_numpy(), df.test.to_numpy()
    res, tables = {}, {}
    for lead in LEADS:
        day = sc.LEAD_DAYS[lead]
        f = sc.blend_number(df[f"wind_icon_{lead}"].astype(float), df[f"wind_ecmwf_{lead}"].astype(float), sc.icon_weight(day))
        add_for, full_add = sc.loso_table(df, f - obs, train)
        add = sc.apply_loso(df, test, add_for)
        ratio = sc.apply_loso(df, test, loso_ratio(df, f, obs, train), sign=1.0)
        fv = f.to_numpy()
        v = {"plain blend (the app)": fv, "additive table": np.maximum(0, fv + add), "scale": fv * ratio,
             "scale, capped": fv * np.clip(ratio, 0.8, 1.5)}
        res[lead] = sc.score_continuous(df[test], obs[test], {k: x[test] for k, x in v.items()}, ["season", "region"])
        # strong wind matters most to people: error where 30 km/h or more was measured
        strong = test & (obs.to_numpy() >= 30)
        okm = strong & ~np.isnan(fv) & ~np.isnan(add)
        res[lead]["measured >= 30 km/h"] = {k: sc.cont_stats(x[okm], obs.to_numpy()[okm]) for k, x in v.items()}
        tables[lead] = (-full_add).round(2).tolist()
        print(lead, {k: (s["mae"], s["bias"]) for k, s in res[lead]["all"].items()})
    res["shipped_additive_table"] = tables
    json.dump(res, open(sc.OUT / "wind_correction.json", "w"), indent=1, ensure_ascii=False)
    names = list(res["l1"]["all"])
    L = ["# Mean wind speed correction", "", "Mean absolute error, km/h (bias), held-out year and stations.", "",
         "| lead | n | " + " | ".join(names) + " |", "|---|---:|" + "---:|" * len(names)]
    for lead in LEADS:
        a = res[lead]["all"]
        L.append(f"| {lead} | {a[names[0]]['n']:,} | " + " | ".join(f"{a[k]['mae']:.2f} ({a[k]['bias']:+.2f})" for k in names) + " |")
    L += ["", "Where 30 km/h or more was measured:", "", "| lead | n | " + " | ".join(names) + " |", "|---|---:|" + "---:|" * len(names)]
    for lead in LEADS:
        a = res[lead]["measured >= 30 km/h"]
        L.append(f"| {lead} | {a[names[0]]['n']:,} | " + " | ".join(f"{a[k]['mae']:.2f} ({a[k]['bias']:+.2f})" for k in names) + " |")
    for key in ("season", "region"):
        L += ["", f"l1 by {key}:", "", f"| {key} | " + " | ".join(names) + " |", "|---|" + "---:|" * len(names)]
        for g, row in sorted(res["l1"][key].items()):
            L.append(f"| {g} | " + " | ".join(f"{row[k]['mae']:.2f}" for k in names) + " |")
    (sc.OUT / "wind_correction.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()

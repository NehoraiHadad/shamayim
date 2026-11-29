"""Regional temperature correction: does a per-region ICON weight and/or bias table beat the national one?

    python3 research/verification/temp_regional.py

The scorecard found the national correction hurting in two regions at a day ahead (Dead Sea: the 0.8 ICON weight;
Golan: the hourly table). Candidates, each fitted on hours before --split and without the scored station:
  national          the app today: temperatureIconWeight + national lead x season x hour table
  regional weight   ICON weight chosen per region (0.2..1.0), national table refitted on that blend
  regional table    national weight, table per region
  regional both     weight and table per region
  shrunk both       regional weight and table, the table pulled towards the national one in regions with few stations
Regions: verify_temp.region() from the station's position and the elevation Open-Meteo answers for it (the app has
both for any place). Writes results/temp_regional.json and .md.
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd

import scorecard as sc

WEIGHTS = np.round(np.arange(0.2, 1.01, 0.1), 1)
LEADS = ["l0", "l1", "l2", "l4", "l6"]
SHRINK_STATIONS = 4  # a region with n stations keeps n / (n + 4) of its own table


def cell_sums(df, err, mask):
    """(station, season, hour) -> sum, count of err over mask."""
    d = pd.DataFrame({"s": df.station_id[mask], "k": df.season[mask] * 24 + df.hour[mask], "e": err[mask]}).dropna()
    return d.groupby(["s", "k"]).e.agg(["sum", "count"])


def table_without(sums, stations, exclude):
    """Mean error per (season*24+hour) over `stations` minus `exclude`, as a length-96 array (NaN where empty)."""
    sub = sums[sums.index.get_level_values(0).isin([s for s in stations if s != exclude])]
    t = sub.groupby(level=1).sum()
    out = np.full(96, np.nan)
    out[t.index.to_numpy()] = (t["sum"] / t["count"]).to_numpy()
    return out


def smooth(tab96, doy, hour):
    tab = tab96.reshape(4, 24)
    tab = np.where(np.isnan(tab), np.nanmean(tab, axis=0, keepdims=True), tab)
    tab = np.nan_to_num(tab)
    return sc.smooth_read(tab, sc.season_weights(doy), hour)


def run_lead(df, meta, lead):
    day = sc.LEAD_DAYS[lead]
    i, e, o = (df[f"t_icon_{lead}"].astype(float).to_numpy(), df[f"t_ecmwf_{lead}"].astype(float).to_numpy(),
               df.td.astype(float).to_numpy())
    ok = ~np.isnan(i) & ~np.isnan(e) & ~np.isnan(o)
    train = ok & ~df.test.to_numpy()
    test = ok & df.test.to_numpy()
    region = df.region.to_numpy()
    sid = df.station_id.to_numpy()
    stations_of = meta.groupby("region").station_id.apply(lambda s: sorted(set(s) & set(np.unique(sid[train])))).to_dict()
    all_st = sorted(set(np.unique(sid[train])))
    w_nat = sc.temperature_icon_weight(day)
    # sums per weight: error of the blend at each weight
    sums = {w: cell_sums(df, w * i + (1 - w) * e - o, train) for w in WEIGHTS}
    if w_nat not in sums:
        sums[w_nat] = cell_sums(df, w_nat * i + (1 - w_nat) * e - o, train)
    # per-station train MAE after removing its region table (used to choose the regional weight, LOSO)
    preds = {k: np.full(len(df), np.nan) for k in ["national", "regional weight", "regional table", "regional both", "shrunk both"]}
    chosen = {}
    test_idx = np.flatnonzero(test)
    for s in np.unique(sid[test]):
        rows = test_idx[sid[test_idx] == s]
        r = region[rows[0]]
        peers = stations_of.get(r, [])
        doy, hour = df.doy.to_numpy()[rows], df.hour.to_numpy()[rows]
        nat_tab = smooth(table_without(sums[w_nat], all_st, s), doy, hour)
        preds["national"][rows] = w_nat * i[rows] + (1 - w_nat) * e[rows] - nat_tab
        # choose the region's weight without station s: MAE of the bias-removed blend on the region's other stations
        tr_rows = np.flatnonzero(train & (region == r) & (sid != s))
        best_w, best = w_nat, np.inf
        if len(tr_rows) > 5000:
            k = df.season.to_numpy()[tr_rows] * 24 + df.hour.to_numpy()[tr_rows]
            for w in WEIGHTS:
                err = w * i[tr_rows] + (1 - w) * e[tr_rows] - o[tr_rows]
                tab = table_without(sums[w], peers, s)
                mae = np.nanmean(np.abs(err - np.nan_to_num(tab[k])))
                if mae < best:
                    best_w, best = w, mae
        chosen.setdefault(r, []).append(float(best_w))
        reg_nat_w = smooth(table_without(sums[w_nat], peers, s), doy, hour) if len(peers) > 1 else nat_tab
        nat_w2 = smooth(table_without(sums[best_w], all_st, s), doy, hour)
        reg_w2 = smooth(table_without(sums[best_w], peers, s), doy, hour) if len(peers) > 1 else nat_w2
        n = len([p for p in peers if p != s])
        f = n / (n + SHRINK_STATIONS)
        b_i, b_e = best_w * i[rows], (1 - best_w) * e[rows]
        preds["regional weight"][rows] = b_i + b_e - nat_w2
        preds["regional table"][rows] = w_nat * i[rows] + (1 - w_nat) * e[rows] - reg_nat_w
        preds["regional both"][rows] = b_i + b_e - reg_w2
        preds["shrunk both"][rows] = b_i + b_e - (f * reg_w2 + (1 - f) * nat_w2)
    plain = sc.icon_weight(day) * i + (1 - sc.icon_weight(day)) * e
    variants = {"plain blend": plain, **preds}
    out = {"all": {}, "region": {}, "chosen_weight": {r: [min(v), max(v)] for r, v in chosen.items()}}
    m = test & ~np.isnan(preds["national"])
    for k, v in variants.items():
        out["all"][k] = sc.cont_stats(v[m], o[m])
    for r in sorted(set(region[m])):
        mr = m & (region == r)
        out["region"][r] = {"stations": int(len(np.unique(sid[mr]))), **{k: sc.cont_stats(v[mr], o[mr]) for k, v in variants.items()}}
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    args = ap.parse_args()
    df, meta = sc.load(pd.Timestamp(args.split))
    res = {}
    for lead in LEADS:
        res[lead] = run_lead(df, meta, lead)
        print(lead, {k: v["mae"] for k, v in res[lead]["all"].items()})
    json.dump(res, open(sc.OUT / "temp_regional.json", "w"), indent=1, ensure_ascii=False)
    names = list(res["l1"]["all"])
    L = ["# Regional temperature correction", "", "Mean absolute error, °C, held-out year and stations.", "",
         "| lead | " + " | ".join(names) + " |", "|---|" + "---:|" * len(names)]
    for lead in LEADS:
        L.append(f"| {lead} | " + " | ".join(f"{res[lead]['all'][k]['mae']:.3f}" for k in names) + " |")
    for lead in ("l1", "l4"):
        L += ["", f"### {lead} by region", "", "| region | stations | " + " | ".join(names) + " | weight chosen |",
              "|---|---:|" + "---:|" * len(names) + "---|"]
        for r, row in res[lead]["region"].items():
            cw = res[lead]["chosen_weight"].get(r, ["", ""])
            L.append(f"| {r} | {row['stations']} | " + " | ".join(f"{row[k]['mae']:.2f}" for k in names) + f" | {cw[0]}–{cw[1]} |")
    (sc.OUT / "temp_regional.md").write_text("\n".join(L) + "\n")
    print("\n".join(L))


if __name__ == "__main__":
    main()

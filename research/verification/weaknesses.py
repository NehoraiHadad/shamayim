"""Targeted fixes for the weaknesses the scorecard found, each kept only if it wins on hours and stations it never saw.

    python3 research/verification/weaknesses.py

Fitted on hours before --split, scored on the hours from it; every choice for a station is made without that station.
  1. "Rain within three hours" (ui/overhead/timing.ts): an hour counts as rainy at a blended amount >= 0.1 mm or a raw
     chance >= 50 %. The raw chance is overconfident (rain_calibration.md). Candidates: rules on the amount and on the
     calibrated chance the app now shows, chosen by equitable threat score (ETS) on the training hours. Event: > 0.1 mm
     measured in the hour. Today only (Open-Meteo keeps no older runs of the chance).
  2. Temperature, and 3. humidity, where the national correction hurts (Dead Sea, Golan; Negev): per region, keep each
     correction step only where the region's other stations, on the training hours, were better with it.
  4. Strong wind: the app says "רוחות חזקות" from 35 km/h (config/thresholds.ts) and the blend rarely reaches it.
     Candidate: stretch the blend above a knee, f + k * max(0, f - T), T and k chosen by ETS of the 35 km/h event on
     the training hours (5 station folds); the overall error must not grow.
Writes results/weaknesses.json and .md.
"""
from __future__ import annotations

import argparse
import json

import numpy as np
import pandas as pd

import rain_calibration as rc
import scorecard as sc

STRONG = 35.0  # km/h, config/thresholds.ts wind.strong


def contingency(f, o):
    f, o = np.asarray(f, bool), np.asarray(o, bool)
    h, fa, m = int((f & o).sum()), int((f & ~o).sum()), int((~f & o).sum())
    n = len(f)
    rand = (h + fa) * (h + m) / n if n else 0
    ets = (h - rand) / (h + fa + m - rand) if h + fa + m - rand else 0.0
    return {"n": n, "hits": h, "false_alarms": fa, "misses": m, "frequency_bias": round((h + fa) / max(h + m, 1), 2),
            "pod": round(h / max(h + m, 1), 3), "false_alarm_ratio": round(fa / max(h + fa, 1), 3), "ets": round(ets, 3)}


# ------------------------------------------------------------------------------------------------------- 1. rain soon


def rain_soon(split):
    d = rc.frame(split)
    d["amount"] = sc.blend_number(d.ri, d.re, sc.icon_weight(0))
    tr_all, te = d[~d.test], d[d.test].copy()
    chance = np.full(len(te), np.nan)  # calibrated chance, from a fit that did not see the station
    tr_chance = np.full(len(tr_all), np.nan)
    for f in range(rc.FOLDS):
        tr = tr_all[tr_all.fold != f]
        tabs = [rc.iso_table(tr.app[tr.season == s], tr.y[tr.season == s]) for s in range(4)]
        m = (te.fold == f).to_numpy()
        chance[m] = rc.season_read(tabs, te[m])
        mt = (tr_all.fold == f).to_numpy()
        tr_chance[mt] = rc.season_read(tabs, tr_all[mt])
    rules = {"amount >= 0.1 mm or raw chance >= 50 % (the app today)": lambda x, c: (x.amount >= 0.1) | (x.app >= 50)}
    for a in (0.1, 0.2, 0.3, 0.5):
        rules[f"amount >= {a} mm"] = (lambda a: lambda x, c: x.amount >= a)(a)
    for p in (30, 40, 50, 60):
        rules[f"shown chance >= {p} %"] = (lambda p: lambda x, c: c >= p)(p)
        for a in (0.2, 0.3, 0.5):
            rules[f"amount >= {a} mm or shown chance >= {p} %"] = (lambda a, p: lambda x, c: (x.amount >= a) | (c >= p))(a, p)
            rules[f"amount >= {a} mm and shown chance >= {p} %"] = (lambda a, p: lambda x, c: (x.amount >= a) & (c >= p))(a, p)
    train = {k: contingency(r(tr_all, tr_chance), tr_all.y) for k, r in rules.items()}
    best = max((k for k in rules if "app today" not in k), key=lambda k: train[k]["ets"])
    today = next(iter(rules))
    test = {k: contingency(rules[k](te, chance), te.y) for k in (today, best)}
    by = {}
    for key in ("season", "region"):
        for g in sorted(te[key].unique()):
            m = (te[key] == g).to_numpy()
            name = sc.SEASONS[g] if key == "season" else g
            by[name] = {k: contingency(rules[k](te[m], chance[m]), te.y[m])["ets"] for k in (today, best)}
    return {"chosen_on_training": best, "training": {k: train[k] for k in (today, best)}, "test": test, "test_by_group": by,
            "all_training_ets": {k: v["ets"] for k, v in sorted(train.items(), key=lambda kv: -kv[1]["ets"])[:12]}}


# ------------------------------------------------------------------------------ 2-3. regional switch of correction steps


def regional_switch(df, variants, obs, train, test):
    """Per station: the variant with the lowest training MAE over the other stations of its region."""
    o = obs.to_numpy(float)
    sid, reg = df.station_id.to_numpy(), df.region.to_numpy()
    names = list(variants)
    sums = {}
    for k in names:
        e = np.abs(variants[k] - o)
        ok = train & ~np.isnan(e)
        sums[k] = pd.DataFrame({"s": sid[ok], "e": e[ok]}).groupby("s").e.agg(["sum", "count"])
    region_of = dict(zip(sid, reg))
    pred = np.full(len(df), np.nan)
    chosen = {}
    for s in np.unique(sid[test]):
        peers = [p for p, r in region_of.items() if r == region_of[s] and p != s]
        mae = {}
        for k in names:
            t = sums[k][sums[k].index.isin(peers)]
            mae[k] = t["sum"].sum() / max(t["count"].sum(), 1)
        pick = min(mae, key=mae.get) if peers else names[0]
        chosen.setdefault(region_of[s], {}).setdefault(pick, 0)
        chosen[region_of[s]][pick] += 1
        rows = test & (sid == s)
        pred[rows] = variants[pick][rows]
    return pred, chosen


def temperature_humidity(df):
    out = {}
    train, test = (~df.test).to_numpy(), df.test.to_numpy()
    plans = {"temperature": ("t", df.td.astype(float), sc.temperature_icon_weight, ["l0", "l1", "l2", "l4", "l6"]),
             "humidity": ("rh", df.rh.astype(float), sc.humidity_icon_weight, ["l0", "l1"])}
    for var, (col, obs, weight_of, leads) in plans.items():
        out[var] = {}
        for lead in leads:
            day = sc.LEAD_DAYS[lead]
            i, e = df[f"{col}_icon_{lead}"].astype(float), df[f"{col}_ecmwf_{lead}"].astype(float)
            plain = sc.blend_number(i, e, sc.icon_weight(day)).to_numpy()
            tw = sc.blend_number(i, e, weight_of(day)).to_numpy()
            table_tw, _ = sc.loso_table(df, pd.Series(tw) - obs, train)
            table_plain, _ = sc.loso_table(df, pd.Series(plain) - obs, train)
            every = np.ones(len(df), bool)
            v = {"app": tw + sc.apply_loso(df, every, table_tw),
                 "without the ICON-weight change": plain + sc.apply_loso(df, every, table_plain),
                 "without the table": tw, "plain blend": plain}
            if var == "humidity":
                v = {k: np.clip(x, 0, 100) for k, x in v.items()}
            pred, chosen = regional_switch(df, v, obs, train, test)
            o = obs.to_numpy(float)
            m = test & ~np.isnan(pred) & ~np.isnan(v["app"]) & ~np.isnan(o)
            res = {"all": {k: sc.cont_stats(x[m], o[m]) for k, x in {"app": v["app"], "regional switch": pred,
                                                                       "plain blend": plain}.items()},
                   "region": {}, "chosen": chosen}
            for r in sorted(set(df.region[m])):
                mr = m & (df.region.to_numpy() == r)
                res["region"][r] = {k: sc.cont_stats(x[mr], o[mr]) for k, x in {"app": v["app"], "regional switch": pred}.items()}
            out[var][lead] = res
            print(var, lead, {k: s["mae"] for k, s in res["all"].items()})
    return out


# -------------------------------------------------------------------------------------------------------- 4. strong wind


def strong_wind(df):
    out = {}
    obs = df.ws_at_hour.astype(float).to_numpy() * sc.KMH
    test = df.test.to_numpy()
    fold = (df.station_id.to_numpy() * 7919 % 101) % 5
    grid = [(T, k) for T in (15, 20, 25, 30) for k in (0.1, 0.2, 0.3, 0.4, 0.5, 0.7)]
    for lead in ("l0", "l1", "l2"):
        f = sc.blend_number(df[f"wind_icon_{lead}"].astype(float), df[f"wind_ecmwf_{lead}"].astype(float),
                            sc.icon_weight(sc.LEAD_DAYS[lead])).to_numpy()
        ok = ~np.isnan(f) & ~np.isnan(obs)
        stretch = lambda T, k: f + k * np.maximum(0, f - T)  # noqa: E731
        pred = np.full(len(df), np.nan)
        picks = []
        for fo in range(5):
            tr = ok & ~test & (fold != fo)
            def score(Tk):
                p = stretch(*Tk)
                c = contingency(p[tr] >= STRONG, obs[tr] >= STRONG)
                mae_ok = np.abs(p[tr] - obs[tr]).mean() <= np.abs(f[tr] - obs[tr]).mean() * 1.01
                return c["ets"] if mae_ok else -1
            best = max(grid, key=score)
            picks.append(best)
            m = test & (fold == fo)
            pred[m] = stretch(*best)[m]
        m = ok & test
        T, k = max(set(picks), key=picks.count)
        out[lead] = {"knee_and_slope_per_fold": picks, "shipped_if_kept": {"knee_kmh": T, "slope": k},
                     "mae": {"plain blend (the app)": sc.cont_stats(f[m], obs[m]), "stretched": sc.cont_stats(pred[m], obs[m])},
                     "strong_wind": {"plain blend (the app)": contingency(f[m] >= STRONG, obs[m] >= STRONG),
                                     "stretched": contingency(pred[m] >= STRONG, obs[m] >= STRONG)},
                     "region_mae": {r: {"plain": sc.cont_stats(f[m & (df.region.to_numpy() == r)], obs[m & (df.region.to_numpy() == r)])["mae"],
                                        "stretched": sc.cont_stats(pred[m & (df.region.to_numpy() == r)], obs[m & (df.region.to_numpy() == r)])["mae"]}
                                    for r in sorted(set(df.region[m]))}}
        # The app's phrase reads the strongest hour of a part of the day (text/facts.ts peakWind): check the thresholds
        # that the stretch amounts to on that unit too (6-hour blocks of Israel standard time).
        blk = pd.DataFrame({"s": df.station_id, "b": (df.time + pd.Timedelta(hours=2)).dt.floor("6h"), "f": f, "o": obs,
                            "test": test})[ok].groupby(["s", "b"]).agg(f=("f", "max"), o=("o", "max"), n=("o", "count"),
                                                                       test=("test", "first"))
        blk = blk[blk.n >= 5]
        out[lead]["day_part_peak"] = {}
        for part, sel in (("training", ~blk.test), ("test", blk.test)):
            b = blk[sel]
            out[lead]["day_part_peak"][part] = {f"forecast peak >= {t} km/h": contingency(b.f >= t, b.o >= STRONG)
                                                for t in (25, 28, 30, 32, 35)}
        print("wind", lead, out[lead]["strong_wind"]["plain blend (the app)"]["ets"], "->", out[lead]["strong_wind"]["stretched"]["ets"],
              {k: v["ets"] for k, v in out[lead]["day_part_peak"]["test"].items()})
    return out


# ----------------------------------------------------------------------------------------------------------- report


def md(res):
    L = ["# Fixes for the scorecard's weaknesses", "", "Generated by `research/verification/weaknesses.py`. Fitted before "
         f"{res['split']}, scored after it; every choice for a station was made without that station.", ""]
    r = res["rain_soon"]
    L += ["## 1. Rain within three hours", "", f"Chosen on the training hours: **{r['chosen_on_training']}**.", "",
          "| rule | sample | hits | false alarms | misses | frequency bias | POD | false-alarm ratio | ETS |",
          "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
    for part in ("training", "test"):
        for k, c in r[part].items():
            L.append(f"| {k} | {part} | {c['hits']:,} | {c['false_alarms']:,} | {c['misses']:,} | {c['frequency_bias']} | "
                     f"{c['pod']} | {c['false_alarm_ratio']} | {c['ets']} |")
    keys = list(next(iter(r["test_by_group"].values())))
    L += ["", "ETS on the test hours by season and region:", "", "| group | " + " | ".join(keys) + " |",
          "|---|" + "---:|" * len(keys)]
    L += [f"| {g} | " + " | ".join(str(v[k]) for k in keys) + " |" for g, v in r["test_by_group"].items()]
    for var, unit in (("temperature", "°C"), ("humidity", "%")):
        L += ["", f"## {'2' if var == 'temperature' else '3'}. {var.capitalize()}: regional switch of the correction steps", "",
              f"Mean absolute error, {unit} (bias).", "", "| lead | app | regional switch | plain blend |", "|---|---:|---:|---:|"]
        for lead, s in res[var].items():
            a = s["all"]
            L.append(f"| {lead} | " + " | ".join(f"{a[k]['mae']:.3f} ({a[k]['bias']:+.2f})" for k in ("app", "regional switch", "plain blend")) + " |")
        lead = "l1"
        L += ["", f"{lead} by region (stations' choices in brackets):", "", "| region | app | regional switch | chosen |",
              "|---|---:|---:|---|"]
        for reg, s in res[var][lead]["region"].items():
            ch = ", ".join(f"{k} ×{n}" for k, n in res[var][lead]["chosen"].get(reg, {}).items())
            L.append(f"| {reg} | {s['app']['mae']:.2f} | {s['regional switch']['mae']:.2f} | {ch} |")
    L += ["", "## 4. Strong wind (≥ 35 km/h, the app's \"רוחות חזקות\")", "",
          "| lead | forecast | MAE (bias) | hits | false alarms | misses | POD | ETS |", "|---|---|---:|---:|---:|---:|---:|---:|"]
    for lead, s in res["wind"].items():
        for k in ("plain blend (the app)", "stretched"):
            c, e = s["strong_wind"][k], s["mae"][k]
            L.append(f"| {lead} | {k} | {e['mae']:.2f} ({e['bias']:+.2f}) | {c['hits']:,} | {c['false_alarms']:,} | {c['misses']:,} | {c['pod']} | {c['ets']} |")
        L.append(f"| {lead} | knee, slope per fold | {s['knee_and_slope_per_fold']} | | | | | |")
    L += ["", "The same on the strongest hour of each 6-hour part of the day (what the phrase reads), measured peak ≥ 35 km/h:", "",
          "| lead | sample | forecast peak | hits | false alarms | misses | POD | ETS |", "|---|---|---|---:|---:|---:|---:|---:|"]
    for lead, s in res["wind"].items():
        for part, rules in s["day_part_peak"].items():
            for k, c in rules.items():
                L.append(f"| {lead} | {part} | {k} | {c['hits']:,} | {c['false_alarms']:,} | {c['misses']:,} | {c['pod']} | {c['ets']} |")
    return "\n".join(L) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    res = {}
    ap.add_argument("--only", choices=["wind"], help="rerun one part, keeping the others from results/weaknesses.json")
    args = ap.parse_args()
    split = pd.Timestamp(args.split)
    res["split"] = args.split
    if args.only:
        res = json.load(open(sc.OUT / "weaknesses.json"))
    else:
        res["rain_soon"] = rain_soon(split)
        print("rain soon:", res["rain_soon"]["chosen_on_training"], res["rain_soon"]["test"])
    df, _ = sc.load(split)
    if not args.only:
        res.update(temperature_humidity(df))
    res["wind"] = strong_wind(df)
    json.dump(res, open(sc.OUT / "weaknesses.json", "w"), indent=1, ensure_ascii=False, default=str)
    (sc.OUT / "weaknesses.md").write_text(md(res))
    print(md(res))


if __name__ == "__main__":
    main()

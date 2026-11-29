"""Scoring the "rain now" rules (drizzle codes need their own cloud; the drizzle floor needs a deck) against IMS gauges.

    python3 research/verification/rain_rules_score.py ../shamayim-data            # the data repository's path
    python3 research/verification/rain_rules_score.py ../shamayim-data --check    # also compare with the app's code

The rules under test (docs/plans/sky-now.md §D):
  1. domain/blend.ts supportedCode: a model's steady wet code (51-79) gives way to its dry sky code when its own cover
     is under THIN_SKY_COVER (50 %) and its own rate under LIGHT_DRIZZLE_MM_H (0.3 mm/h). Days: cappedDayCode.
  2. world/airParts.ts rainRate: the 0.2 mm/h drizzle floor only under a deck (thickCloud >= RAIN_DECK, 50); a dry
     code's trace under LIGHT_DRIZZLE_MM_H under a thin sky is not drawn.
  3. world/airParts.ts rainRate, the drawing (section "Drawing"): rain is drawn under a rain code only, and under a
     thin sky only from LIGHT_DRIZZLE_MM_H. Candidates (a threshold on the blended rate with exceptions, the code alone,
     both) are chosen on hours before --split by drawn ETS with the same station folds.
  The radar veto (domain/observedRain.ts) cannot be replayed: there is no radar archive.

What the app shows is scored as two yes/no forecasts per station-hour, against the gauge (>= 0.2 mm in the hour, as
scorecard.py; >= 0.1 mm as a second row):
  label  the hour's blended code is rain or drizzle (>= 51): the word on the strip and card
  drawn  the scene draws rain (rainRate > 0)
"before" is the app at 37828c45 (main before the rules), "after" the app with them, "29 Nov" the code rule at the
bounds the app has now with the drawing of rule 2, "app now" the same with the drawing of rule 3.

Data (read in place from the data repository; nothing row by row is written here):
  om-archive/pass3  precipitation, latest run (l0), per model
  om-archive/pass4  precipitation_probability and cloud_cover, latest run only (Open-Meteo keeps no older runs of them)
  ims/ims_hourly.parquet  gauge rain
  cloud/previous_runs     low and mid cloud at the 7 cloud sites (only to check the deck stand-in, see below)
  scorecard_log/*.json    the monthly log scorecard (aggregates, quoted)

Gaps, and what is reconstructed instead:
  * weather_code is not in the archive. ecmwf_ifs025's code is Open-Meteo's own function of its rate: every fixture
    hour in src/test/fixtures with a rate >= 0.1 mm has a steady wet code (51-63), every dry hour a sky code, so it is
    rebuilt exactly (51 under 0.5 mm/h, 53 under 1, 55 under 1.5, 61 under 3, 63 above). icon_seamless's code is the
    DWD's own diagnosis and is not a function of the rate: in the fixtures 0.1-0.2 mm/h hours are mostly dry codes,
    hours from 0.3 mm/h nearly all wet (some showers, 80+). Two versions bound it: "ICON wet from 0.3 mm/h" (the
    fixtures' best fit, main) and "ICON wet from 0.1 mm/h" (every trace a steady wet code: the most the rules can act on).
  * thickCloud (low and mid) is not in the station archive. The deck is stood in for by the blended total cover, which
    is never below it, so rule 2 removes at most what it would with the real deck: its effect is a lower bound. The
    7 cloud sites, which have the layers, say how often the stand-in passes where the real deck would not.
  * The chance of rain and cover exist for the latest run only, so only "today" (l0) is replayable. Tomorrow and later
    have rates but no cover or chance: the rules cannot be replayed there.
  * The forecast log (worker/src/forecastLog.ts) keeps no cover and no code, so the rules cannot be replayed on it
    either; its rain yes/no is the blended rate >= 0.2 mm, which neither rule changes.

Tuning (question c): THIN_SKY_COVER x LIGHT_DRIZZLE_MM_H (RAIN_DECK tied to THIN_SKY_COVER, as in the app) are chosen
on hours before --split by label ETS, five times, each time without one fifth of the stations, and each choice scores
only the stations it did not see, on the hours from --split. The 95 % interval of ETS(chosen) - ETS(merged) resamples
whole days, as rain_calibration.py does.

Writes results/rain_rules.json and results/rain_rules.md.
"""
from __future__ import annotations

import argparse
import gzip
import json
import re
import subprocess
import tempfile
from pathlib import Path

import numpy as np
import pandas as pd

import scorecard as sc

HERE = Path(__file__).parent
ROOT = HERE.parent.parent
FOLDS = 5
ICON_W = 0.6               # domain/blend.ts iconWeight(0)
CLOUD_ICON_W = 0.4         # domain/blend.ts CLOUD_ICON_WEIGHT
MERGED = (50, 0.3)         # THIN_SKY_COVER, LIGHT_DRIZZLE_MM_H as merged on 29 Nov (RAIN_DECK = THIN_SKY_COVER)


def app_constants():
    """THIN_SKY_COVER, LIGHT_DRIZZLE_MM_H and RAIN_DECK as the app has them now."""
    def read(path, name):
        return float(re.search(rf"export const {name} = ([\d.]+)", (ROOT / path).read_text()).group(1))
    return (read("src/domain/blend.ts", "THIN_SKY_COVER"), read("src/domain/blend.ts", "LIGHT_DRIZZLE_MM_H"),
            read("src/world/airParts.ts", "RAIN_DECK"))


APP = app_constants()
COVERS = [20, 30, 40, 50, 60, 70, 80, 90]
RATES = [0.2, 0.3, 0.4, 0.5, 0.6]
ICON_VERSIONS = {  # name: (rate from which ICON's code is wet, that code)
    "ICON wet from 0.3 mm/h": (0.3, 61),
    "ICON wet from 0.1 mm/h": (0.1, 61),
    "ICON wet from 0.3 mm/h, all showers": (0.3, 80),
}
MAIN = "ICON wet from 0.3 mm/h"

# ------------------------------------------------------------------------------------------------------------ data


def load(data: Path, split):
    stations = {s["id"]: s for s in json.load(open(HERE / "om_stations.json"))}
    want = {"pass3": {"ri": "precipitation_icon_seamless", "re": "precipitation_ecmwf_ifs025"},
            "pass4": {"pi": "precipitation_probability_icon_seamless", "pe": "precipitation_probability_ecmwf_ifs025",
                      "ci": "cloud_cover_icon_seamless", "ce": "cloud_cover_ecmwf_ifs025"}}
    parts = []
    for p, cols in want.items():
        frames = []
        for f in sorted((data / "om-archive" / p).glob("*.json.gz")):
            d = json.loads(gzip.open(f).read())
            h = d["hourly"]
            sid = int(f.name.split("_")[0])
            df = pd.DataFrame({"time": pd.to_datetime(h["time"]), "station_id": sid})
            for out, src in cols.items():
                df[out] = pd.array(h.get(src, [None] * len(df)), dtype="Float64").astype(float)
            stations[sid]["grid_elev"] = d.get("elevation")
            frames.append(df)
        parts.append(pd.concat(frames, ignore_index=True))
    fc = parts[0].merge(parts[1], on=["station_id", "time"], how="inner")
    obs = pd.read_parquet(data / "ims" / "ims_hourly.parquet", columns=["time", "station_id", "rain"])
    obs["time"] = pd.to_datetime(obs["time"], utc=True).dt.tz_localize(None)
    df = fc.merge(obs, on=["station_id", "time"], how="inner").dropna().reset_index(drop=True)
    for c in ("ri", "re"):
        df[c] = df[c].round(1)
    meta = pd.DataFrame([s for s in stations.values() if "grid_elev" in s])
    meta["region"] = [sc.region(r.lat, r.lon, r.grid_elev or 0) for r in meta.itertuples()]
    df = df.merge(meta[["id", "region"]].rename(columns={"id": "station_id"}), on="station_id", how="left")
    std = df.time + pd.Timedelta(hours=2)
    df["season"] = std.dt.month.map(sc.SEASON_OF_MONTH).astype("int8")
    df["day"] = std.dt.normalize()
    df["test"] = df.time >= split
    df["fold"] = (df.station_id * 7919 % 101) % FOLDS
    return df

# ------------------------------------------------------------------------------------------------------- app logic


def ecmwf_code(rate, cover):
    """ecmwf_ifs025's weather_code as Open-Meteo derives it from the rate (see the module notes)."""
    wet = np.select([rate < 0.5, rate < 1.0, rate < 1.5, rate < 3.0], [51, 53, 55, 61], 63)
    return np.where(rate >= 0.1, wet, sky(cover))


def icon_code(rate, cover, wet_from, wet_code):
    """icon_seamless's code, bounded: `wet_code` (61 steady, 80 shower) from `wet_from` mm/h, else the sky code."""
    return np.where(rate >= wet_from - 1e-9, wet_code, sky(cover))


def sky(cover):
    return np.select([cover < 20, cover < 30, cover < 80], [0, 1, 2], 3)


def supported(code, cover, rate, thin, light):
    """blend.ts supportedCode."""
    steady = (code >= 51) & (code < 80)
    drop = steady & (cover < thin) & (rate < light - 1e-9)
    return np.where(drop, np.select([cover < 20, cover < 30], [0, 1], 2), code)


def blend_code(ci, ce, pi, pe):
    """blend.ts blendWeatherCode at ICON weight 0.6 (both models present)."""
    iw, ew = (ci >= 51) & (pi >= 40), (ce >= 51) & (pe >= 40)
    return np.where(iw, ci, np.where(ew, ce, ci))


def shown(d, codes, rules, thin=MERGED[0], light=MERGED[1], deck_at=None, draw="floor"):
    """(label, drawn) yes/no per row for the app before ('off') or with the rules (deck bound = cover bound unless given).
    draw: "floor" is rule 2 (29 Nov); "rain code" is rule 3 (the app now), with `light` as its thin-sky bound."""
    ci, ce = codes
    if rules != "off":
        ci, ce = supported(ci, d.ci.to_numpy(), d.ri.to_numpy(), thin, light), supported(ce, d.ce.to_numpy(), d.re.to_numpy(), thin, light)
    code = blend_code(ci, ce, d.pi.to_numpy(), d.pe.to_numpy())
    wet = code >= 51
    p = blended_rate(d)
    if rules in ("off", "code only"):
        drawn = wet | (p > 0)                                   # floor 0.2 for a wet code; any rate drawn
    else:
        deck = (code >= 80) | (d.thick.to_numpy() >= (thin if deck_at is None else deck_at))
        if draw == "floor":
            drawn = np.where(wet, deck | (p > 0), (deck | (p >= light - 1e-9)) & (p > 0))
        else:
            drawn = drawing("rain code, thin sky from T", wet, deck, code >= 80, p, light, light)
    return wet, drawn


def blended_rate(d):
    return ICON_W * d.ri.to_numpy() + (1 - ICON_W) * d.re.to_numpy()


def drawn_rate(drawn, p):
    """What rainRate draws where it draws: the blended rate, the 0.2 mm/h floor under it (only under a deck)."""
    return np.where(drawn, np.where(p < 0.1, 0.2, p), 0.0)


# Rule 3's candidates, on top of the code rule. wet: the hour's code is rain; deck: a deck to rain from or a shower or
# thunder code (as for the floor); conv: a shower or thunder code. Under the floor drawing (rule 2) a wet code draws
# under a deck (the floor) or at any rate, a dry code under a deck or from LIGHT_DRIZZLE_MM_H.
DRAWINGS = {
    "a: under T not drawn, unless shower or deck": lambda w, k, c, p, t: ~((p < t - 1e-9) & ~k),
    "a: under T not drawn, unless shower or rain code under a deck": lambda w, k, c, p, t: ~((p < t - 1e-9) & ~c & ~(w & k)),
    "a: under T not drawn, unless shower": lambda w, k, c, p, t: ~((p < t - 1e-9) & ~c),
    "b: rain code only": lambda w, k, c, p, t: w,
    "rain code, thin sky from T": lambda w, k, c, p, t: w & ~((p < t - 1e-9) & ~k),
    "rain code, under T only showers": lambda w, k, c, p, t: w & ~((p < t - 1e-9) & ~c),
}
TRACES = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6]


def drawing(name, wet, deck, conv, p, trace, light):
    """Rule 3's candidate `name` at threshold `trace`: what the floor drawing (code rule bound `light`) draws, less what
    the candidate takes away."""
    floor = np.where(wet, deck | (p > 0), (deck | (p >= light - 1e-9)) & (p > 0))
    return floor & DRAWINGS[name](wet, deck, conv, p, trace)

# ------------------------------------------------------------------------------------------------------------ scores


def counts(f, o):
    h = int((f & o).sum()); fa = int((f & ~o).sum()); m = int((~f & o).sum()); n = int(len(f))
    return h, fa, m, n


def stats(f, o):
    h, fa, m, n = counts(f, o)
    hr = (h + fa) * (h + m) / n if n else 0
    r = lambda x: None if x != x else round(x, 3)  # noqa: E731
    return {"n": n, "observed": h + m, "hits": h, "false_alarms": fa, "misses": m,
            "pod": r(h / (h + m) if h + m else float("nan")),
            "freq_bias": r((h + fa) / (h + m) if h + m else float("nan")),
            "ets": r((h - hr) / (h + fa + m - hr) if h + fa + m - hr else float("nan"))}


def ets_from(c):
    h, fa, m, n = c
    hr = (h + fa) * (h + m) / n
    return (h - hr) / (h + fa + m - hr)


def day_counts(f, o, days):
    codes, uniq = pd.factorize(days)
    k = len(uniq)
    return np.stack([np.bincount(codes, f & o, k), np.bincount(codes, f & ~o, k), np.bincount(codes, ~f & o, k),
                     np.bincount(codes, minlength=k)], 1).astype(float)


def bootstrap_ets(f0, f1, o, days, reps=1000, seed=1):
    """95 % interval of ETS(f1) - ETS(f0), resampling whole days."""
    rng = np.random.default_rng(seed)
    a, b = day_counts(f0, o, days), day_counts(f1, o, days)
    out = []
    for _ in range(reps):
        k = rng.integers(0, len(a), len(a))
        out.append(ets_from(b[k].sum(0)) - ets_from(a[k].sum(0)))
    return [round(float(np.percentile(out, 2.5)), 4), round(float(np.percentile(out, 97.5)), 4)]


def removed(before, after, rain):
    """What the rules took away: hours shown wet before and dry after, by what the gauge measured."""
    r = before & ~after
    x = rain[r]
    return {"hours": int(r.sum()), "dry (< 0.1 mm)": int((x < 0.1).sum()), "0.1 mm": int(((x >= 0.1) & (x < 0.2)).sum()),
            "0.2-1 mm": int(((x >= 0.2) & (x < 1)).sum()), ">= 1 mm": int((x >= 1).sum()),
            "added": int((~before & after).sum())}

# ------------------------------------------------------------------------------------------------------------ parts


def variants(d, codes):
    out = {}
    out["before"] = shown(d, codes, "off")
    out["after: code rule only"] = shown(d, codes, "code only")
    out["after: both rules"] = shown(d, codes, "both")
    out[PREV] = shown(d, codes, "both", *APP)
    out[NOW] = shown(d, codes, "both", *APP, draw="rain code")
    return out


PREV = f"29 Nov: {APP[0]:g} % / {APP[1]:g} mm/h"
NOW = f"app now: {APP[0]:g} % / {APP[1]:g} mm/h, drawn under a rain code"
DAY_NOW = f"app now: {APP[0]:g} % / {APP[1]:g} mm/h"


def score_test(d, codes):
    te = d[d.test].reset_index(drop=True)
    cs = (codes[0][d.test.to_numpy()], codes[1][d.test.to_numpy()])
    v = variants(te, cs)
    rain = te.rain.to_numpy()
    res = {"label": {}, "drawn": {}, "removed": {}}
    for thr in (0.2, 0.1):
        o = rain >= thr - 1e-9
        for what, idx in (("label", 0), ("drawn", 1)):
            res[what][f">= {thr} mm"] = {"all": {k: stats(x[idx], o) for k, x in v.items()}}
            if thr != 0.2:
                continue
            for key in ("season", "region"):
                res[what][f">= {thr} mm"][key] = {}
                for g in sorted(te[key].unique()):
                    m = (te[key] == g).to_numpy()
                    name = sc.SEASONS[g] if key == "season" else g
                    res[what][f">= {thr} mm"][key][name] = {k: stats(x[idx][m], o[m]) for k, x in v.items()}
    for k in [x for x in v if x not in ("before", "after: code rule only")]:
        res["removed"][k] = {what: removed(v["before"][i], v[k][i], rain) for i, what in ((0, "label"), (1, "drawn"))}
    res["removed_by_drawing"] = removed(v[PREV][1], v[NOW][1], rain)
    res["day"] = day_score(te, cs)
    return res


def day_score(te, codes):
    """The day's code (mapDays: the most severe hourly code; cappedDayCode with the rules) against the day's gauge."""
    ci, ce = codes
    steady = lambda c: (c >= 51) & (c < 80)  # noqa: E731
    cap = lambda c, ceil: np.where(steady(c) & (ceil < 51), ceil, c)  # noqa: E731
    sets = {"before": None, "after (merged)": MERGED} | ({DAY_NOW: APP[:2]} if APP[:2] != MERGED else {})
    frame = {"s": te.station_id, "day": te.day, "ci": ci, "ce": ce, "pi": te.pi, "pe": te.pe, "o": te.rain}
    agg = {"ci": ("ci", "max"), "ce": ("ce", "max"), "pi": ("pi", "max"), "pe": ("pe", "max"), "o": ("o", "sum"), "n": ("o", "count")}
    for j, p in enumerate(v for v in sets.values() if v):
        frame[f"si{j}"] = supported(ci, te.ci.to_numpy(), te.ri.to_numpy(), *p)
        frame[f"se{j}"] = supported(ce, te.ce.to_numpy(), te.re.to_numpy(), *p)
        agg[f"si{j}"], agg[f"se{j}"] = (f"si{j}", "max"), (f"se{j}", "max")
    g = pd.DataFrame(frame).groupby(["s", "day"]).agg(**agg)
    g = g[g.n >= 22]
    wet = {"before": blend_code(g.ci.to_numpy(), g.ce.to_numpy(), g.pi.to_numpy(), g.pe.to_numpy()) >= 51}
    for j, k in enumerate(k for k, v in sets.items() if v):
        wet[k] = blend_code(cap(g.ci.to_numpy(), g[f"si{j}"].to_numpy()), cap(g.ce.to_numpy(), g[f"se{j}"].to_numpy()),
                            g.pi.to_numpy(), g.pe.to_numpy()) >= 51
    o = g.o.to_numpy()
    out = {f">= {t} mm": {k: stats(w, o >= t - 1e-9) for k, w in wet.items()} for t in (0.2, 1.0)}
    out["removed"] = {k: removed(wet["before"], w, o) for k, w in wet.items() if k != "before"}
    return out


def tune(d, codes):
    """Grid on hours before the split, five station folds; each fold's choice scored on its own stations after it."""
    o = d.rain.to_numpy() >= 0.2 - 1e-9
    train, test = (~d.test).to_numpy(), d.test.to_numpy()
    folds = d.fold.to_numpy()
    grid = [(c, r) for c in COVERS for r in RATES]
    shown_grid = {g: shown(d, codes, "both", *g) for g in grid}
    off = shown(d, codes, "off")
    fit_table = {}
    chosen_label, chosen_drawn = np.zeros(len(d), bool), np.zeros(len(d), bool)
    picks = []
    for f in range(FOLDS):
        m = train & (folds != f)
        ets = {g: ets_from(counts(v[0][m], o[m])) for g, v in shown_grid.items()}
        ets["off"] = ets_from(counts(off[0][m], o[m]))
        best = max(ets, key=ets.get)
        picks.append(best)
        src = off if best == "off" else shown_grid[best]
        sel = test & (folds == f)
        chosen_label[sel], chosen_drawn[sel] = src[0][sel], src[1][sel]
    # training-hour table on all stations (for the report)
    for g, v in shown_grid.items():
        fit_table[f"{g[0]} % / {g[1]} mm/h"] = {"label": stats(v[0][train], o[train]), "drawn": stats(v[1][train], o[train])}
    fit_table["rules off"] = {"label": stats(off[0][train], o[train]), "drawn": stats(off[1][train], o[train])}
    ship = shown_grid[MERGED]
    days = d.day.to_numpy()[test]
    ot = o[test]
    res = {"picks": [p if p == "off" else f"{p[0]} % / {p[1]} mm/h" for p in picks], "train": fit_table,
           "held_out": {"merged": {"label": stats(ship[0][test], ot), "drawn": stats(ship[1][test], ot)},
                        "chosen per fold": {"label": stats(chosen_label[test], ot), "drawn": stats(chosen_drawn[test], ot)},
                        "rules off": {"label": stats(off[0][test], ot), "drawn": stats(off[1][test], ot)}},
           "ets_chosen_minus_merged_95ci": {"label": bootstrap_ets(ship[0][test], chosen_label[test], ot, days),
                                             "drawn": bootstrap_ets(ship[1][test], chosen_drawn[test], ot, days)},
           "ets_merged_minus_off_95ci": {"label": bootstrap_ets(off[0][test], ship[0][test], ot, days),
                                          "drawn": bootstrap_ets(off[1][test], ship[1][test], ot, days)}}
    return res


def tune_draw(d, codes):
    """Rule 3: which hours the scene draws. Every candidate sits on the code rule at the app's bounds; each is chosen per
    station fold by drawn ETS (>= 0.2 mm) on the hours before the split and scored on its own stations after it."""
    thin, light, deck_at = APP
    ci = supported(codes[0], d.ci.to_numpy(), d.ri.to_numpy(), thin, light)
    ce = supported(codes[1], d.ce.to_numpy(), d.re.to_numpy(), thin, light)
    code = blend_code(ci, ce, d.pi.to_numpy(), d.pe.to_numpy())
    wet, conv, p = code >= 51, code >= 80, blended_rate(d)
    deck = conv | (d.thick.to_numpy() >= deck_at)
    rain = d.rain.to_numpy()
    o = rain >= 0.2 - 1e-9
    train, test = (~d.test).to_numpy(), d.test.to_numpy()
    folds, days = d.fold.to_numpy(), d.day.to_numpy()[test]
    floor = np.where(wet, deck | (p > 0), (deck | (p >= light - 1e-9)) & (p > 0))
    cands = {("floor drawing (29 Nov)", None): floor}
    for name in DRAWINGS:
        for t in ([None] if name.startswith("b:") else TRACES):
            cands[(name, t)] = drawing(name, wet, deck, conv, p, t or 0, light)
    label = lambda k: k[0] if k[1] is None else f"{k[0]}, T = {k[1]:g} mm/h"  # noqa: E731
    chosen, picks = np.zeros(len(d), bool), []
    for f in range(FOLDS):
        m = train & (folds != f)
        ets = {k: ets_from(counts(v[m], o[m])) for k, v in cands.items()}
        best = max(ets, key=ets.get)
        picks.append(label(best))
        sel = test & (folds == f)
        chosen[sel] = cands[best][sel]
    now = shown(d, codes, "both", *APP, draw="rain code")[1]
    b = cands[("b: rain code only", None)]
    held = {"floor drawing (29 Nov)": floor, "b: rain code only": b, "chosen per fold": chosen, "app now": now}
    for t in (0.3, 0.4):
        held[label(("rain code, thin sky from T", t))] = cands[("rain code, thin sky from T", t)]
    o1 = rain >= 0.1 - 1e-9
    # Where both drawings draw, the rate drawn is the same (rainRate's own rate, the floor under a deck).
    both = floor & now
    same = bool(np.allclose(drawn_rate(floor, p)[both], drawn_rate(now, p)[both]))
    return {
        "picks": picks,
        "train": {label(k): stats(v[train], o[train]) for k, v in cands.items()},
        "held_out": {k: {">= 0.2 mm": stats(v[test], o[test]), ">= 0.1 mm": stats(v[test], o1[test])} for k, v in held.items()},
        "ci": {"b − floor": bootstrap_ets(floor[test], b[test], o[test], days),
               "app now − floor": bootstrap_ets(floor[test], now[test], o[test], days),
               "app now − b": bootstrap_ets(b[test], now[test], o[test], days),
               "chosen − floor": bootstrap_ets(floor[test], chosen[test], o[test], days)},
        "removed": {"b: rain code only": removed(floor[test], b[test], rain[test]),
                    "app now": removed(floor[test], now[test], rain[test])},
        "same_rate_where_both_draw": same,
    }


def deck_check(data: Path):
    """At the 7 cloud sites (latest run): of the hours with some rate and a thin real deck, how often the stand-in
    (blended total cover) says deck."""
    rows = []
    for f in sorted((data / "cloud" / "previous_runs").glob("*.json.gz")):
        for site in json.loads(gzip.open(f).read()):
            h = site["hourly"]
            g = lambda k: np.array([np.nan if x is None else x for x in h[k]], float)  # noqa: E731
            union = lambda a, b: 100 * (1 - (1 - a / 100) * (1 - b / 100))  # noqa: E731
            low = CLOUD_ICON_W * g("cloud_cover_low_icon_seamless") + (1 - CLOUD_ICON_W) * g("cloud_cover_low_ecmwf_ifs025")
            mid = CLOUD_ICON_W * g("cloud_cover_mid_icon_seamless") + (1 - CLOUD_ICON_W) * g("cloud_cover_mid_ecmwf_ifs025")
            tot = CLOUD_ICON_W * g("cloud_cover_icon_seamless") + (1 - CLOUD_ICON_W) * g("cloud_cover_ecmwf_ifs025")
            p = ICON_W * g("precipitation_icon_seamless") + (1 - ICON_W) * g("precipitation_ecmwf_ifs025")
            rows.append(pd.DataFrame({"thick": union(low, mid), "total": tot, "p": p}))
    d = pd.concat(rows).dropna()
    d = d[(d.p > 0) & (d.p < MERGED[1])]
    real = d.thick >= MERGED[0]
    stand = d.total >= MERGED[0]
    return {"trace hours": int(len(d)), "real deck": int(real.sum()), "stand-in deck": int(stand.sum()),
            "stand-in deck, real thin": int((stand & ~real).sum()), "real deck, stand-in thin": int((real & ~stand).sum())}


def log_scorecard(data: Path):
    out = {}
    for f in sorted((data / "scorecard_log").glob("*.json")):
        r = json.load(open(f))
        out[f.stem] = {"issue_days": r["info"].get("issue_days"), "rain": r.get("rain", {})}
    return out


def check_against_app(d, codes, n=3000):
    """The Python replay against the app's own functions (rain_rules_check.ts), on a sample weighted to wet hours."""
    rng = np.random.default_rng(0)
    wetish = np.flatnonzero((d.ri > 0).to_numpy() | (d.re > 0).to_numpy())
    idx = np.concatenate([rng.choice(wetish, n, replace=False), rng.choice(len(d), n // 3, replace=False)])
    s = d.iloc[idx].reset_index(drop=True)
    cs = (codes[0][idx], codes[1][idx])
    rows = [{"code": [int(a), int(b)], "pop": [float(r.pi), float(r.pe)], "cover": [float(r.ci), float(r.ce)],
             "rate": [float(r.ri), float(r.re)], "precipitation": ICON_W * float(r.ri) + (1 - ICON_W) * float(r.re),
             "thick": float(r.thick)} for a, b, r in zip(cs[0], cs[1], s.itertuples())]
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(rows, f)
    out = np.array(json.loads(subprocess.check_output([str(ROOT / "node_modules" / ".bin" / "tsx"),
                                                      str(HERE / "rain_rules_check.ts"), f.name], cwd=ROOT)), float)
    b, a = shown(s, cs, "off"), shown(s, cs, "both", *APP, draw="rain code")
    rate = drawn_rate(a[1], blended_rate(s))
    bad = {"label before": int(((out[:, 0] >= 51) != b[0]).sum()), "label after": int(((out[:, 1] >= 51) != a[0]).sum()),
           "drawn": int(((out[:, 2] > 0) != a[1]).sum()), "drawn rate": int((~np.isclose(out[:, 2], rate)).sum()),
           "drawn through weatherEffects": int((~np.isclose(out[:, 3], out[:, 2])).sum())}
    print("check against the app's code on", len(s), "rows; disagreements:", bad)
    if any(bad.values()):
        raise SystemExit("the replay disagrees with the app")
    return {"rows": len(s), "disagreements": bad}

# ---------------------------------------------------------------------------------------------------------- report


def cat_row(name, s):
    return (f"| {name} | {s['observed']:,} | {s['hits']:,} | {s['false_alarms']:,} | {s['misses']:,} | {s['pod']} | "
            f"{s['freq_bias']} | {s['ets']} |")


HEAD = ["| forecast | rained | hits | false alarms | misses | POD | freq. bias | ETS |", "|---|---:|---:|---:|---:|---:|---:|---:|"]


def markdown(R, args):
    i = R["info"]
    L = ["# Rain codes and the drizzle floor, against IMS gauges", "",
         f"Generated by `research/verification/rain_rules_score.py`. Held-out period from {i['split']} to {i['last'][:10]}, "
         f"{i['stations']} IMS stations, {i['test_hours']:,} station-hours (fit for the tuning: {i['train_hours']:,} hours "
         "before the split). Lead: today only (l0, Open-Meteo's latest run): the archive keeps cover and the chance of "
         "rain for no older run. \"before\" = main at 37828c45; \"after\" = the rules as merged (50 %, 0.3 mm/h, deck 50); "
         "\"29 Nov\" = the code rule at the bounds the app has now (read from its source) with the floor drawing; "
         "\"app now\" = the same with the drawing under a rain code (section \"Drawing\"). "
         "The radar veto is not replayed (no radar archive).", "",
         "**label** = the hour's code is rain or drizzle (the strip and card word); **drawn** = the scene draws rain. "
         "ETS = equitable threat score (0 = no skill, 1 = perfect); frequency bias > 1 = shown more often than it rains.", "",
         "weather_code is not archived: ecmwf_ifs025's is rebuilt exactly from its rate; icon_seamless's is bounded by two "
         "versions (see the script). The deck behind the drizzle floor is stood in for by the total cover, so rule 2's "
         "effect here is a lower bound.", ""]
    for ver, r in R["versions"].items():
        L += [f"## {ver}", ""]
        for what in ("label", "drawn"):
            for thr, block in r[what].items():
                L += [f"### {what}, gauge {thr} in the hour", ""] + HEAD + [cat_row(k, s) for k, s in block["all"].items()] + [""]
        if ver != MAIN:
            continue
        for what in ("label", "drawn"):
            for key in ("season", "region"):
                ks = [k for k in next(iter(r[what][">= 0.2 mm"][key].values())) if k != "after: code rule only"]
                L += [f"### {what} by {key} (≥ 0.2 mm)", "",
                      f"Hits / false alarms / misses (ETS); columns: {', '.join(ks)}.", "",
                      f"| {key} | rained | " + " | ".join(ks) + " | freq. bias |", "|---|---:|" + "---|" * (len(ks) + 1)]
                for g, v in r[what][">= 0.2 mm"][key].items():
                    cells = [f"{v[k]['hits']:,} / {v[k]['false_alarms']:,} / {v[k]['misses']:,} ({v[k]['ets']})" for k in ks]
                    L.append(f"| {g} | {v['before']['observed']:,} | " + " | ".join(cells) + " | "
                             + " → ".join(str(v[k]["freq_bias"]) for k in ks) + " |")
                L.append("")
        L += ["### What the rules took away (hours shown wet before, dry after), by the gauge", "",
              "| rules | shown | hours | dry (< 0.1 mm) | 0.1 mm | 0.2–1 mm | ≥ 1 mm | turned wet |",
              "|---|---|---:|---:|---:|---:|---:|---:|"]
        for k, both in r["removed"].items():
            for what, x in both.items():
                L.append(f"| {k} | {what} | {x['hours']:,} | {x['dry (< 0.1 mm)']:,} | {x['0.1 mm']:,} | {x['0.2-1 mm']:,} | "
                         f"{x['>= 1 mm']:,} | {x['added']:,} |")
        dd = r["day"]
        L += ["", "### The day's code (cappedDayCode), against the day's gauge", "",
              "| event | forecast | rained | hits | false alarms | misses | POD | freq. bias | ETS |",
              "|---|---|---:|---:|---:|---:|---:|---:|---:|"]
        for thr in (">= 0.2 mm", ">= 1.0 mm"):
            L += [f"| {thr} |" + cat_row(k, s)[1:] for k, s in dd[thr].items()]
        L += ["", "Days the rules made dry, by the day's gauge:", "",
              "| rules | days | dry (< 0.1 mm) | 0.1 mm | 0.2–1 mm | ≥ 1 mm |", "|---|---:|---:|---:|---:|---:|"]
        L += [f"| {k} | {x['hours']:,} | {x['dry (< 0.1 mm)']:,} | {x['0.1 mm']:,} | {x['0.2-1 mm']:,} | {x['>= 1 mm']:,} |"
              for k, x in dd["removed"].items()]
        L.append("")
    t = R["tuning"]
    L += ["## Are 50 % and 0.3 mm/h near the best?", "",
          f"Grid {COVERS} % × {RATES} mm/h (deck tied to the cover bound), plus the rules off; chosen by label ETS "
          f"(≥ 0.2 mm) on hours before {i['split']}, once per fifth of the stations left out. Choices: {', '.join(t['picks'])}.", "",
          "Held-out (hours from the split, stations the choice did not see):", "",
          "| | label: hits / FA / misses | label ETS | drawn: hits / FA / misses | drawn ETS |", "|---|---|---:|---|---:|"]
    for k, v in t["held_out"].items():
        a, b = v["label"], v["drawn"]
        L.append(f"| {k} | {a['hits']:,} / {a['false_alarms']:,} / {a['misses']:,} | {a['ets']} | "
                 f"{b['hits']:,} / {b['false_alarms']:,} / {b['misses']:,} | {b['ets']} |")
    c, s = t["ets_chosen_minus_merged_95ci"], t["ets_merged_minus_off_95ci"]
    L += ["", f"ETS chosen − merged, 95 % (days resampled): label {c['label'][0]:+.4f} … {c['label'][1]:+.4f}, "
          f"drawn {c['drawn'][0]:+.4f} … {c['drawn'][1]:+.4f}.",
          f"ETS merged − rules off: label {s['label'][0]:+.4f} … {s['label'][1]:+.4f}, drawn {s['drawn'][0]:+.4f} … {s['drawn'][1]:+.4f}.", "",
          "Training hours, all stations (label ETS / misses, drawn ETS / misses):", "",
          "| cover bound | " + " | ".join(f"{r} mm/h" for r in RATES) + " |", "|---|" + "---|" * len(RATES)]
    for cv in COVERS:
        cells = []
        for r in RATES:
            x = t["train"][f"{cv} % / {r} mm/h"]
            cells.append(f"{x['label']['ets']} / {x['label']['misses']:,}; {x['drawn']['ets']} / {x['drawn']['misses']:,}")
        L.append(f"| {cv} % | " + " | ".join(cells) + " |")
    x = t["train"]["rules off"]
    L += [f"| rules off | {x['label']['ets']} / {x['label']['misses']:,}; {x['drawn']['ets']} / {x['drawn']['misses']:,} |", ""]
    L += ["How the choice depends on icon_seamless's unknown code (held-out label ETS and misses):", "",
          "| ICON code version | choices | merged: ETS / misses | chosen: ETS / misses | ETS chosen − merged, 95 % |",
          "|---|---|---|---|---|"]
    for ver, v in R["tuning_by_version"].items():
        a, b = v["held_out"]["merged"]["label"], v["held_out"]["chosen per fold"]["label"]
        ci = v["ets_chosen_minus_merged_95ci"]["label"]
        L.append(f"| {ver} | {', '.join(sorted(set(v['picks'])))} | {a['ets']} / {a['misses']:,} | "
                 f"{b['ets']} / {b['misses']:,} | {ci[0]:+.4f} … {ci[1]:+.4f} |")
    L.append("")
    L += drawing_markdown(R)
    k = R["deck_check"]
    L += ["## The deck stand-in", "",
          f"At the 7 cloud sites (latest run, all months), {k['trace hours']:,} hours with a blended rate above 0 and under "
          f"0.3 mm/h: the real low-and-mid deck is ≥ 50 % in {k['real deck']:,}, the stand-in (total cover) in "
          f"{k['stand-in deck']:,}. The stand-in says deck where the real one is thin in {k['stand-in deck, real thin']:,} "
          f"of them: there the app draws less than this replay.", ""]
    L += ["## The forecast log", "",
          "The log keeps no cover or code, so neither rule can be replayed on it; its rain yes/no is the blended rate "
          "(≥ 0.2 mm), which the rules do not change. As scored by `scorecard_log.py`:", "",
          "| month | issue days | lead | n | hits | false alarms | misses | freq. bias |", "|---|---:|---|---:|---:|---:|---:|---:|"]
    for mo, v in R["log"].items():
        L += [f"| {mo} | {v['issue_days']} | {lead} | {s['n']:,} | {s['hits']} | {s['false_alarms']} | {s['misses']} | "
              f"{s['frequency_bias']} |" for lead, s in v["rain"].items()]
    if "check" in R:
        L += ["", f"Replay checked against the app's own functions (`rain_rules_check.ts`) on {R['check']['rows']:,} hours: "
              "no disagreement."]
    return "\n".join(L) + "\n"


def drawing_markdown(R):
    g = R["drawing"]
    i = R["info"]
    L = ["## Drawing: rain under a rain word", "",
         "Which hours the scene draws, on top of the code rule at the app's bounds. Before this, every blended rate above "
         "0 was drawn under a deck whatever the code, down to 0.04 mm/h (ECMWF's 0.1 mm at its 0.4 share). Candidates: "
         "a threshold T on the blended rate with exceptions (a), drawing under a rain code only (b), and both (\"rain "
         f"code, ...\"). Chosen by drawn ETS (≥ 0.2 mm) on hours before {i['split']}, once per fifth of the stations left "
         f"out. Choices: {'; '.join(g['picks'])}. The app draws under a rain code, and under a thin sky only from "
         f"{APP[1]:g} mm/h, the code rule's own bound (`LIGHT_DRIZZLE_MM_H`).", "",
         "Held-out (hours from the split, stations the choice did not see):", "",
         "| drawing | gauge | hits | false alarms | misses | POD | freq. bias | ETS |", "|---|---|---:|---:|---:|---:|---:|---:|"]
    for thr in (">= 0.2 mm", ">= 0.1 mm"):
        for k, v in g["held_out"].items():
            x = v[thr]
            L.append(f"| {k} | {thr} | {x['hits']:,} | {x['false_alarms']:,} | {x['misses']:,} | {x['pod']} | "
                     f"{x['freq_bias']} | {x['ets']} |")
    L += ["", "ETS differences (≥ 0.2 mm), 95 % (days resampled): "
          + "; ".join(f"{k} {a:+.4f} … {b:+.4f}" for k, (a, b) in g["ci"].items()) + ".", "",
          "What the new drawing took away from the floor drawing (hours drawn before, not now), by the gauge:", "",
          "| drawing | hours | dry (< 0.1 mm) | 0.1 mm | 0.2–1 mm | ≥ 1 mm | turned wet |", "|---|---:|---:|---:|---:|---:|---:|"]
    for k, x in g["removed"].items():
        L.append(f"| {k} | {x['hours']:,} | {x['dry (< 0.1 mm)']:,} | {x['0.1 mm']:,} | {x['0.2-1 mm']:,} | {x['>= 1 mm']:,} | "
                 f"{x['added']:,} |")
    L += ["", "Where both drawings draw, the rate drawn is " + ("the same" if g["same_rate_where_both_draw"] else "NOT the same")
          + " (the blended rate, the 0.2 mm/h floor under a deck).", "",
          "Training hours, all stations (drawn ETS / false alarms / misses, gauge ≥ 0.2 mm):", "",
          "| candidate | " + " | ".join(f"T = {t:g}" for t in TRACES) + " |", "|---|" + "---|" * len(TRACES)]
    tr = g["train"]
    fmt = lambda x: f"{x['ets']} / {x['false_alarms']:,} / {x['misses']:,}"  # noqa: E731
    for name in DRAWINGS:
        if name.startswith("b:"):
            continue
        L.append(f"| {name} | " + " | ".join(fmt(tr[f"{name}, T = {t:g} mm/h"]) for t in TRACES) + " |")
    L += [f"| b: rain code only | {fmt(tr['b: rain code only'])} |",
          f"| floor drawing (29 Nov) | {fmt(tr['floor drawing (29 Nov)'])} |", "",
          "How the drawing depends on icon_seamless's unknown code (held-out drawn ETS, gauge ≥ 0.2 mm):", "",
          "| ICON code version | choices | floor | b | app now | app now − floor, 95 % | app now − b, 95 % |",
          "|---|---|---:|---:|---:|---|---|"]
    for ver, v in R["drawing_by_version"].items():
        h, c = v["held_out"], v["ci"]
        L.append(f"| {ver} | {'; '.join(sorted(set(v['picks'])))} | {h['floor drawing (29 Nov)']['>= 0.2 mm']['ets']} | "
                 f"{h['b: rain code only']['>= 0.2 mm']['ets']} | {h['app now']['>= 0.2 mm']['ets']} | "
                 f"{c['app now − floor'][0]:+.4f} … {c['app now − floor'][1]:+.4f} | "
                 f"{c['app now − b'][0]:+.4f} … {c['app now − b'][1]:+.4f} |")
    return L + [""]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("data", type=Path, help="path of the shamayim-data repository")
    ap.add_argument("--split", default="2025-11-01")
    ap.add_argument("--check", action="store_true", help="compare the replay with the app's code first")
    args = ap.parse_args()
    split = pd.Timestamp(args.split)
    d = load(args.data, split)
    d["thick"] = CLOUD_ICON_W * d.ci + (1 - CLOUD_ICON_W) * d.ce  # stand-in for the low-and-mid deck
    print(f"{len(d):,} station-hours at {d.station_id.nunique()} stations")
    R = {"info": {"split": args.split, "stations": int(d.station_id.nunique()), "train_hours": int((~d.test).sum()),
                  "test_hours": int(d.test.sum()), "last": str(d.time.max())}, "versions": {}}
    ec = ecmwf_code(d.re.to_numpy(), d.ce.to_numpy())
    R["tuning_by_version"], R["drawing_by_version"] = {}, {}
    for name, (wet_from, wet_code) in ICON_VERSIONS.items():
        codes = (icon_code(d.ri.to_numpy(), d.ci.to_numpy(), wet_from, wet_code), ec)
        if name == MAIN and args.check:
            R["check"] = check_against_app(d, codes)
        t = tune(d, codes)
        if name == MAIN:
            R["tuning"] = t
        R["tuning_by_version"][name] = {k: t[k] for k in ("picks", "held_out", "ets_chosen_minus_merged_95ci")}
        R["versions"][name] = score_test(d, codes)
        dr = tune_draw(d, codes)
        if name == MAIN:
            R["drawing"] = dr
        R["drawing_by_version"][name] = {k: dr[k] for k in ("picks", "held_out", "ci")}
        print(name, "done")
    R["deck_check"] = deck_check(args.data)
    R["log"] = log_scorecard(args.data)
    json.dump(R, open(sc.OUT / "rain_rules.json", "w"), indent=1, ensure_ascii=False, default=str)
    md = markdown(R, args)
    (sc.OUT / "rain_rules.md").write_text(md)
    print(md)


if __name__ == "__main__":
    main()

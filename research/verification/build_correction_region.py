"""Region corrections (src/domain/correction/regionTables.ts): the daily low outside towns, the temperature of mountain
towns, and the Dead Sea's wind.

    python3 research/verification/build_correction_region.py

All are things the national tables cannot do, because the error changes sign with the kind of place:

  Daily minimum. The blend's daily low (min of the hourly values) is warm by ~0.6 °C nationally, but by 1–2 °C in open
    country in some regions (cold air pools on calm clear nights and the models smooth it away; the hours also miss
    the coldest minutes) while inside towns it is right or cold (the town keeps its warmth). So the correction is
    fitted on, and applied to, places that are not towns: region x season x calm night (blended wind over 00–06
    standard time < CALM_WIND km/h and cloud < CALM_CLOUD %), pulled towards the national rural mean by SHRINK days.
    A region gets it only if its rural stations improved on the validation year (fitted on 2024, scored on
    2025-01..10, leave-one-station-out) by at least MIN_GAIN, with the bootstrap interval below zero.
  Dry nights. Within that table's calm nights the low is further below the blend the drier the air (dry air lets the
    ground's heat out). So on a calm night, today to two days ahead, the region gets a slope on the blend's mean humidity
    over the same hours (as the app shows it, with its table), around the region's usual humidity for the season: fitted
    within station x season, so a station's own offset does not enter, and pulled to zero by RH_SHRINK nights of average
    spread. Same rule for a region to get it: a validation interval below zero. Dew-point depression did no better.
  Mountain towns. In towns above 450 m (Jerusalem, Zefat, Ariel, Maale Adummim, the Carmel) the national correction leaves
    the nights ~1 °C cold and the afternoons ~0.4 °C warm: they stand on hilltops, over the cold air, and the models' cell
    is lower and rougher. Their mean remaining error by season and hour (pooled over today..2 days, mean of three hours),
    and a daily low offset per lead x calm night are fitted on these towns alone; each
    town counts once and the mean is pulled to zero by one more (n + TOWN_SHRINK). Other kinds of town are left alone:
    the coast's "town" masts stand on breakwaters, and the Negev's got worse.
  Dead Sea wind. The models put ~6 km/h too little wind on the Dead Sea shore (the evening and night winds down the
    escarpment). Shown = a + b x blend, per lead and hour (pooled with the neighbouring hours), fitted on the region's
    stations below 100 m. Elsewhere the mean wind is left alone: a region table helps exposed hilltop and port stations
    and hurts the towns (Jerusalem's stations by 1–2 km/h), and the terrain features available for a place do not tell
    them apart (results/region_correction.md).

Scored on the held-out year (time >= --split) with tables fitted on the years before, without the scored station
(leave-one-station-out). Intervals: 95 % bootstrap over days. Writes results/region_correction.json and .md, and the
tables, refitted on all years.
"""
from __future__ import annotations

import argparse
import gzip
import json

import numpy as np
import pandas as pd

import scorecard as sc

OUT_TS = sc.SRC / "regionTables.ts"
REGIONS = ["Arava and Eilat", "Coastal plain", "Dead Sea and Judean Desert", "Golan and Hermon", "Jordan Valley",
           "Lowlands, valleys and inland", "Mountains (Jerusalem, Samaria, Galilee)", "Negev"]
DEAD_SEA = "Dead Sea and Judean Desert"
DEAD_SEA_MAX_ELEV = 100
# Stations inside a town or city (by where the mast stands, named before any scoring): Beer Sheva (59, 60, 293, 411),
# Tiberias, Arad, Mizpe Ramon (265, 379), Eilat, Haifa (41, 42, 43), the city ports (46, 124, 178, 208), Zikhron Yaaqov,
# Nazareth, Ariel, Jerusalem (22, 23), Zefat, Maale Adummim.
TOWN = {59, 60, 293, 411, 502, 29, 265, 379, 64, 41, 42, 43, 46, 124, 178, 208, 45, 500, 21, 22, 23, 62, 218}
MIN_LEADS = ["l0", "l1", "l2", "l4", "l6"]
MIN_LEAD_DAYS = [0, 1, 2, 4, 6]
WIND_LEADS = ["l0", "l1", "l2"]
CALM_WIND, CALM_CLOUD = 8.0, 30.0
NIGHT_HOURS = 6  # standard-time hours 0..6 of the day
SHRINK = 300
MIN_GAIN = 0.05
MOUNTAINS = "Mountains (Jerusalem, Samaria, Galilee)"
TOWN_SHRINK = 1
TOWN_POOL = ["l0", "l1", "l2"]
RH_LEADS = ["l0", "l1", "l2"]  # the archive keeps no humidity further ahead
RH_SHRINK = 300
DRY_NIGHT = 50  # %, for the report only


def boot(day, a, b, n=1000, seed=0):
    """MAE of a and b, and the 95 % interval of MAE(b) - MAE(a), resampling whole days."""
    d = pd.DataFrame({"day": day, "a": a, "b": b}).dropna()
    g = d.groupby("day")[["a", "b"]].agg(["sum", "count"])
    sa, sb, c = g[("a", "sum")].to_numpy(), g[("b", "sum")].to_numpy(), g[("a", "count")].to_numpy()
    idx = np.random.default_rng(seed).integers(0, len(c), (n, len(c)))
    delta = sb[idx].sum(1) / c[idx].sum(1) - sa[idx].sum(1) / c[idx].sum(1)
    return {"n": int(c.sum()), "before": round(float(sa.sum() / c.sum()), 3), "after": round(float(sb.sum() / c.sum()), 3),
            "ci": [round(float(np.percentile(delta, 2.5)), 3), round(float(np.percentile(delta, 97.5)), 3)]}


def loso_mean(tr, keys, err, te, prior, k):
    """Per test row: shrunk mean of err over training rows with the same keys, without the row's own station."""
    d = tr[keys].copy()
    d["s"], d["e"] = tr.station_id.to_numpy(), err.to_numpy()
    d = d.dropna(subset=["e"])
    own = d.groupby(["s"] + keys).e.agg(["sum", "count"])
    tot = own.groupby(level=list(range(1, len(keys) + 1))).sum()
    t = te[keys].copy()
    t["s"] = te.station_id.to_numpy()
    t = t.join(tot.rename(columns={"sum": "S", "count": "N"}), on=keys).join(own, on=["s"] + keys)
    S = (t.S.fillna(0) - t["sum"].fillna(0)).to_numpy()
    N = (t.N.fillna(0) - t["count"].fillna(0)).to_numpy()
    return (S + k * prior) / (N + k)


def pass4():
    """Cloud cover (latest run) and the 4-day-ahead wind, which only pass 4 holds."""
    frames = []
    for f in sorted((sc.ARCH / "pass4").glob("*.json.gz")):
        h = json.loads(gzip.open(f).read())["hourly"]
        col = lambda k: pd.array(h.get(k, [None] * len(h["time"])), dtype="Float64").astype("float32")  # noqa: E731
        frames.append(pd.DataFrame({"time": pd.to_datetime(h["time"]), "station_id": int(f.name.split("_")[0]),
                                    "rh_icon_l2": col("relative_humidity_2m_previous_day2_icon_seamless"),
                                    "rh_ecmwf_l2": col("relative_humidity_2m_previous_day2_ecmwf_ifs025"),
                                    "cc_icon": col("cloud_cover_icon_seamless"), "cc_ecmwf": col("cloud_cover_ecmwf_ifs025"),
                                    "wind_icon_l4": col("wind_speed_10m_previous_day4_icon_seamless"),
                                    "wind_ecmwf_l4": col("wind_speed_10m_previous_day4_ecmwf_ifs025")}))
    return pd.concat(frames, ignore_index=True)


def daily_min_frame(df):
    """One row per station, standard-time day and lead: the blend's daily low, the observed low and the night."""
    df["cc"] = sc.blend_number(df.cc_icon.astype(float), df.cc_ecmwf.astype(float), 0.4)  # CLOUD_ICON_WEIGHT
    rows = []
    night = df.hour <= NIGHT_HOURS
    rh_add = sc.read_ts_tables()["HUMIDITY_ADD"]
    sw, hour = sc.season_weights(df.doy[night].to_numpy()), df.hour[night].to_numpy()
    for lead, day in zip(MIN_LEADS, MIN_LEAD_DAYS):
        wl = lead if lead in ("l0", "l1", "l2", "l4") else "l4"  # no 6-day wind kept: the 4-day one stands in
        w = sc.temperature_icon_weight(day)
        ft = sc.blend_number(df[f"t_icon_{lead}"].astype(float), df[f"t_ecmwf_{lead}"].astype(float), w)
        fw = sc.blend_number(df[f"wind_icon_{wl}"].astype(float), df[f"wind_ecmwf_{wl}"].astype(float), sc.icon_weight(day))
        d = pd.DataFrame({"station_id": df.station_id, "day": df.day, "ft": ft, "o": df.td_min, "x": df.td_max, "test": df.test,
                          "region": df.region, "season": df.season})
        a = d.groupby(["station_id", "day"]).agg(fmin=("ft", "min"), nf=("ft", "count"), omin=("o", "min"), no=("o", "count"),
                                                 fmax=("ft", "max"), omax=("x", "max"), nx=("x", "count"),
                                                 test=("test", "first"), region=("region", "first"), season=("season", "first"))
        n = pd.DataFrame({"station_id": df.station_id[night], "day": df.day[night], "w": fw[night], "c": df.cc[night]})
        n["rh"] = np.nan
        if lead in RH_LEADS:  # as the app shows it (correction/windHumidity.ts)
            rh = sc.blend_number(df[f"rh_icon_{lead}"][night].astype(float), df[f"rh_ecmwf_{lead}"][night].astype(float),
                                 sc.humidity_icon_weight(day))
            n["rh"] = (rh + sc.smooth_read(rh_add[min(day, len(rh_add) - 1)], sw, hour)).clip(0, 100)
        a = a.join(n.groupby(["station_id", "day"]).agg(wind=("w", "mean"), cloud=("c", "mean"), rh=("rh", "mean")))
        a = a[(a.nf == 24) & (a.no >= 20)].dropna(subset=["wind", "cloud"]).reset_index()
        a["omax"] = a.omax.where(a.nx >= 20)
        a["lead"] = lead
        rows.append(a)
    D = pd.concat(rows, ignore_index=True)
    D["e"] = D.fmin - D.omin
    D["calm"] = ((D.wind < CALM_WIND) & (D.cloud < CALM_CLOUD)).astype(int)
    D["town"] = D.station_id.isin(TOWN)
    D["one"] = 0
    return D


def score_min(D, fit_mask, test_mask):
    """Rural-fitted LOSO correction, scored per region on rural and town stations."""
    keys = ["region", "season", "calm"]
    tr, te = D[fit_mask & ~D.town], D[test_mask].copy()
    nat = loso_mean(tr, ["one"], tr.e, te, 0.0, 0)
    corr = loso_mean(tr, keys, tr.e, te, nat, SHRINK)
    te["a"], te["b"] = te.e.abs(), (te.e - corr).abs()
    out = {}
    for (r, town), g in te.groupby(["region", "town"]):
        out.setdefault(r, {})["town" if town else "rural"] = {**boot(g.day.to_numpy(), g.a.to_numpy(), g.b.to_numpy()),
                                                             "stations": int(g.station_id.nunique())}
    return te, out


def rh_moments(tr):
    """Per region x station: the sums a slope of the error on humidity needs, within station x season."""
    g = tr.groupby(["station_id", "season"])
    x, e = tr.rh - g.rh.transform("mean"), tr.e - g.e.transform("mean")
    d = pd.DataFrame({"region": tr.region, "station_id": tr.station_id, "xe": x * e, "xx": x * x})
    return d.groupby(["region", "station_id"])[["xe", "xx"]].sum(), RH_SHRINK * float((x * x).mean())


def dry_nights(D, chosen):
    """Slope of the calm-night low's error on the night's humidity, on top of the region x season x calm table."""
    R = D[~D.town & D.region.isin(chosen) & D.lead.isin(RH_LEADS)]
    spans = {"validation": (R.day < "2025-01-01", (R.day >= "2025-01-01") & ~R.test), "test": (~R.test, R.test)}
    res, frames = {}, {}
    for lead in RH_LEADS:
        L = R.lead == lead
        for name, (fit, tst) in spans.items():
            tr, te = R[L & fit], R[L & tst].copy()
            base = loso_mean(tr, ["region", "season", "calm"], tr.e, te, loso_mean(tr, ["one"], tr.e, te, 0.0, 0), SHRINK)
            c = tr[(tr.calm == 1) & tr.rh.notna()]
            own, k = rh_moments(c)
            tot = own.groupby(level=0).sum()
            t = te[["region", "station_id"]].join(tot, on="region").join(own, on=["region", "station_id"], rsuffix="_own").fillna(0)
            slope = (t.xe - t.xe_own) / (t.xx - t.xx_own + k)
            centre = te[["region", "season"]].join(c.groupby(["region", "season"]).rh.mean().rename("m"), on=["region", "season"]).m
            step = (slope * (te.rh - centre)).where(te.calm == 1, 0).fillna(0).to_numpy()
            te["ea"], te["eb"] = te.e - base, te.e - base - step
            frames[lead, name] = te
    v = frames["l1", "validation"]
    get = [r for r in chosen if (lambda g: boot(g.day.to_numpy(), g.ea.abs().to_numpy(), g.eb.abs().to_numpy())["ci"][1] < 0)(
        v[(v.region == r) & (v.calm == 1)])]  # regions chosen on the validation year only
    for (lead, name), te in frames.items():
        te["eb"] = te.eb.where(te.region.isin(get), te.ea)
        calm = te[te.calm == 1]
        for kind, k in (("calm nights", calm), (f"calm nights under {DRY_NIGHT} %", calm[calm.rh < DRY_NIGHT])):
            for r in ["all"] + (get if lead == "l1" else []):
                g = k[k.region.isin(get)] if r == "all" else k[k.region == r]
                x = boot(g.day.to_numpy(), g.ea.abs().to_numpy(), g.eb.abs().to_numpy())
                x["bias"] = [round(float(g.ea.mean()), 2), round(float(g.eb.mean()), 2)]
                x["stations"] = int(g.station_id.nunique())
                res.setdefault(kind, {}).setdefault(r, {}).setdefault(lead, {})[name] = x
    C = R[(R.calm == 1) & R.rh.notna()]
    centre = C[C.lead == "l1"].groupby(["region", "season"]).rh.mean()
    slopes = []
    for lead in RH_LEADS:
        own, k = rh_moments(C[C.lead == lead])
        tot = own.groupby(level=0).sum()
        slopes.append([round(-10 * float(tot.xe[r] / (tot.xx[r] + k)), 2) if r in get else 0.0 for r in REGIONS])
    centres = [[round(float(centre[r, s])) if r in get else 0 for s in range(4)] for r in REGIONS]
    print("dry nights", get, res["calm nights"]["all"]["l1"])
    return res, get, slopes, centres


def daily_min(D):
    res, chosen = {}, None
    valid_fit, valid = D.day < "2025-01-01", (D.day >= "2025-01-01") & ~D.test
    for lead in MIN_LEADS:
        L = D.lead == lead
        _, v = score_min(D, L & valid_fit, L & valid)
        te, t = score_min(D, L & ~D.test, L & D.test)
        if lead == "l1":  # regions chosen on the validation year only
            chosen = [r for r in REGIONS if "rural" in v.get(r, {}) and v[r]["rural"]["ci"][1] < 0
                      and v[r]["rural"]["after"] <= (1 - MIN_GAIN) * v[r]["rural"]["before"]]
        res[lead] = {"validation": v, "test": t, "test_frame": te}
    for lead in MIN_LEADS:
        te = res[lead].pop("test_frame")
        on = (te.region.isin(chosen) & ~te.town).to_numpy()
        a, b = te.a.to_numpy(), np.where(on, te.b.to_numpy(), te.a.to_numpy())
        res[lead]["shipped, all stations"] = boot(te.day.to_numpy(), a, b)
        res[lead]["shipped, where applied"] = boot(te.day.to_numpy()[on], a[on], b[on])
        print("daily min", lead, res[lead]["shipped, all stations"], res[lead]["shipped, where applied"])
    # Shipped: all years, rural stations, chosen regions; [lead][region][season][calm], degrees to ADD.
    tables = []
    R = D[~D.town]
    for lead in MIN_LEADS:
        L = R[R.lead == lead]
        nat = L.e.mean()
        g = L.groupby(["region", "season", "calm"]).e.agg(["sum", "count"])
        t = (g["sum"] + SHRINK * nat) / (g["count"] + SHRINK)
        tables.append([[[round(-float(t.get((r, s, c), nat)), 2) if r in chosen else 0.0 for c in (0, 1)] for s in range(4)]
                       for r in REGIONS])
    return res, chosen, tables


def town_mean(e, by):
    """Shrunk mean of `e` over the stations, each counting once, per `by` (a Series, or None for one number)."""
    s = e.station_id
    if by is None:
        m = e.e.groupby(s).mean()
        return float(m.sum() / (len(m) + TOWN_SHRINK))
    m = e.e.groupby([s, by]).mean()
    return m.groupby(level=1).sum() / (m.groupby(level=1).count() + TOWN_SHRINK)


def mountain_towns(df, D):
    """Hourly table, daily high and daily low of the towns above 450 m, fitted without the scored station."""
    town = df.station_id.isin(TOWN) & (df.region == MOUNTAINS)
    std = {"validation": (df.day < "2025-01-01", (df.day >= "2025-01-01") & ~df.test), "test": (~df.test, df.test)}
    res, hourly_e = {"hourly": {}, "max": {}, "min": {}}, {}
    nat = {}
    for lead, day in zip(MIN_LEADS, MIN_LEAD_DAYS):
        f = sc.blend_number(df[f"t_icon_{lead}"].astype(float), df[f"t_ecmwf_{lead}"].astype(float), sc.temperature_icon_weight(day))
        hourly_e[lead] = f - df.td
    key = df.season.astype(int) * 24 + df.hour

    def national(lead, fit):  # the national table of the fitting years (84 stations: one station moves it little)
        return hourly_e[lead][fit].groupby(key[fit]).mean().reindex(range(96)).to_numpy().reshape(4, 24)

    def table(fit, tabs, without=None):
        """[season][hour]: what the national table leaves in these towns, over the pooled leads."""
        m = town & fit & (df.station_id != without)
        parts = [pd.DataFrame({"station_id": df.station_id[m], "k": key[m],
                               "e": hourly_e[l][m] - tabs[l].reshape(-1)[key[m]]}) for l in TOWN_POOL]
        e = pd.concat(parts).dropna()
        t = town_mean(e, e.k).reindex(range(96)).fillna(0).to_numpy().reshape(4, 24)
        return (np.roll(t, 1, 1) + t + np.roll(t, -1, 1)) / 3

    for name, (fit, tst) in std.items():
        tabs = {l: national(l, fit) for l in MIN_LEADS}
        te = df[town & tst]
        sw, hour = sc.season_weights(te.doy.to_numpy()), te.hour.to_numpy()
        corr = np.zeros(len(te))
        for s in te.station_id.unique():
            m = (te.station_id == s).to_numpy()
            corr[m] = sc.smooth_read(table(fit, tabs, s), sw[m], hour[m])
        for lead in MIN_LEADS:
            a = (hourly_e[lead][te.index] - sc.smooth_read(tabs[lead], sw, hour)).to_numpy(float)
            r = boot(te.day.to_numpy(), np.abs(a), np.abs(a - corr))
            r["bias"] = [round(float(np.nanmean(a)), 2), round(float(np.nanmean(a - corr)), 2)]
            r["stations"] = {str(s): boot(g.day.to_numpy(), np.abs(a[i]), np.abs((a - corr)[i]))
                             for s, g in te.groupby("station_id") for i in [(te.station_id == s).to_numpy()]}
            res["hourly"].setdefault(lead, {})[name] = r
    T = D[D.town & (D.region == MOUNTAINS)]
    offs = sc.read_ts_tables()["DAILY_MAX_ADD"]
    for kind in ("max", "min"):
        for li, lead in enumerate(MIN_LEADS):
            q = T[T.lead == lead].copy()
            if kind == "max":
                q["e"] = q.fmax + offs[li] - q.omax
                q = q.dropna(subset=["e"])
            for name, fit, tst in [("validation", q.day < "2025-01-01", (q.day >= "2025-01-01") & ~q.test), ("test", ~q.test, q.test)]:
                te = q[tst]
                corr = np.zeros(len(te))
                for s in te.station_id.unique():
                    F, m = q[fit & (q.station_id != s)], (te.station_id == s).to_numpy()
                    corr[m] = town_mean(F, None) if kind == "max" else te.calm[m].map(town_mean(F, F.calm))
                a = te.e.to_numpy(float)
                r = boot(te.day.to_numpy(), np.abs(a), np.abs(a - corr))
                r["bias"] = [round(float(a.mean()), 2), round(float((a - corr).mean()), 2)]
                r["stations"] = {str(s): boot(g.day.to_numpy(), np.abs(a[i]), np.abs((a - corr)[i]))
                                 for s, g in te.groupby("station_id") for i in [(te.station_id == s).to_numpy()]}
                res[kind].setdefault(lead, {})[name] = r
            print("mountain towns", kind, lead, {k: v for k, v in r.items() if k != "stations"})
            nat.setdefault(kind, []).append(round(-town_mean(q, None), 2) if kind == "max"
                                            else [round(-float(x), 2) for x in town_mean(q, q.calm).reindex([0, 1])])
    everything = pd.Series(True, index=df.index)
    tab = table(everything, {l: national(l, everything) for l in TOWN_POOL})
    return res, {"hourly": [[round(-float(x), 2) for x in row] for row in tab], "max": nat["max"], "min": nat["min"]}


def dead_sea_wind(df):
    d0 = df[(df.region == DEAD_SEA) & (df.grid_elev < DEAD_SEA_MAX_ELEV)].copy()
    obs = d0.ws_at_hour.astype(float) * sc.KMH
    res, tables = {}, []

    def fit(sub, hour):
        near = sub[((sub.hour - hour) % 24).isin([0, 1, 23])]
        b, a = np.polyfit(near.f, near.o, 1)
        return a, b

    for lead in WIND_LEADS:
        f = sc.blend_number(d0[f"wind_icon_{lead}"].astype(float), d0[f"wind_ecmwf_{lead}"].astype(float),
                            sc.icon_weight(sc.LEAD_DAYS[lead]))
        d = d0.assign(f=f, o=obs).dropna(subset=["f", "o"])
        res[lead] = {}
        for name, fit_m, test_m in [("validation", d.time < "2025-01-01", (d.time >= "2025-01-01") & ~d.test),
                                    ("test", ~d.test, d.test)]:
            tr, te = d[fit_m], d[test_m]
            v = np.full(len(te), np.nan)
            for s in te.station_id.unique():
                sub = tr[tr.station_id != s]
                for h in range(24):
                    a, b = fit(sub, h)
                    m = ((te.station_id == s) & (te.hour == h)).to_numpy()
                    v[m] = np.maximum(0, a + b * te.f.to_numpy()[m])
            o = te.o.to_numpy()
            ae, be = np.abs(te.f.to_numpy() - o), np.abs(v - o)
            strong = o >= 30
            res[lead][name] = {"all": boot(te.day.to_numpy(), ae, be), "measured >= 30 km/h": boot(te.day.to_numpy()[strong], ae[strong], be[strong]),
                               "bias": [round(float(np.mean(te.f.to_numpy() - o)), 2), round(float(np.mean(v - o)), 2)],
                               "stations": {str(s): boot(g.day.to_numpy(), ae[i], be[i]) for s, g in te.groupby("station_id")
                                            for i in [(te.station_id == s).to_numpy()]}}
        print("dead sea wind", lead, res[lead]["test"]["all"], res[lead]["test"]["bias"])
        tables.append([[round(x, 3) for x in fit(d, h)] for h in range(24)])
    return res, tables


def other_wind(df):
    """Why the rest of the country keeps its mean wind: a region x hour-band a + b x blend table, LOSO, a day ahead."""
    obs = df.ws_at_hour.astype(float) * sc.KMH
    f = sc.blend_number(df.wind_icon_l1.astype(float), df.wind_ecmwf_l1.astype(float), sc.icon_weight(1))
    band = pd.cut(df.hour, [-1, 5, 10, 15, 19, 24], labels=[0, 1, 2, 3, 0], ordered=False).astype(int)
    d = df.assign(f=f, o=obs, band=band).dropna(subset=["f", "o"])
    tr, te = d[~d.test], d[d.test]
    v = np.full(len(te), np.nan)
    for (r, bd), g in te.groupby(["region", "band"]):
        base = tr[(tr.region == r) & (tr.band == bd)]
        for s in g.station_id.unique():
            sub = base[base.station_id != s]
            b, a = np.polyfit(sub.f, sub.o, 1)
            m = ((te.region == r) & (te.band == bd) & (te.station_id == s)).to_numpy()
            v[m] = np.maximum(0, a + b * te.f.to_numpy()[m])
    o = te.o.to_numpy()
    te = te.assign(a=np.abs(te.f.to_numpy() - o), b=np.abs(v - o))
    out = {"region": {r: boot(g.day.to_numpy(), g.a.to_numpy(), g.b.to_numpy()) for r, g in te.groupby("region")}}
    st = te.groupby("station_id")[["a", "b"]].mean()
    out["stations worse by > 0.3 km/h"] = int(((st.b - st.a) > 0.3).sum())
    out["stations better by > 0.3 km/h"] = int(((st.b - st.a) < -0.3).sum())
    out["Jerusalem stations (22, 23, 188, 218)"] = {str(s): [round(float(st.a[s]), 2), round(float(st.b[s]), 2)]
                                                     for s in (22, 23, 188, 218) if s in st.index}
    return out


def ts(chosen, min_tables, wind_tables, town_tables, n_rural, dry, rh_slopes, rh_centres):
    def arr(x, ind=""):
        if isinstance(x[0], list):
            return "[\n" + "".join(f"{ind}  {arr(y, ind + '  ')},\n" for y in x) + f"{ind}]"
        return "[" + ", ".join(f"{v:g}" for v in x) + "]"
    regions = ",\n".join(f"  '{r}'" for r in REGIONS)
    return f"""// Generated by research/verification/build_correction_region.py — do not edit by hand.
// From IMS stations against Open-Meteo's past forecasts, 2024 to 2026 (results/region_correction.md).

/** Region names, in the order the tables below index them (domain/correction/region.ts `forecastRegion`). */
export const REGIONS = [
{regions},
] as const

/** Days ahead the daily-low table was measured at; later days use the last. */
export const DAILY_MIN_LEAD_DAYS = [{", ".join(map(str, MIN_LEAD_DAYS))}] as const

/** A night is calm and clear when, over 00–{NIGHT_HOURS:02d} standard time, the blended wind is under this (km/h) and the cloud... */
export const CALM_WIND_KMH = {CALM_WIND:g}
/** ...under this (%). */
export const CALM_CLOUD = {CALM_CLOUD:g}
/** Last standard-time hour of the night read for the calm test. */
export const CALM_LAST_HOUR = {NIGHT_HOURS}

/**
 * Degrees to ADD to the blended daily low outside towns: [lead][region][season][calm night 0/1]. Fitted on {n_rural} rural
 * stations; zero in the regions where it did not help ({", ".join(r for r in REGIONS if r not in chosen)}).
 */
export const DAILY_MIN_ADD: readonly (readonly (readonly (readonly number[])[])[])[] = {arr(min_tables)}

/**
 * On a calm night, today to two days ahead, also this many degrees per 10 points the night's humidity (mean over the
 * same hours) stands above CALM_RH_CENTRE: drier air than usual gives a lower low. [day ahead 0, 1, 2][region]; zero
 * where it did not help ({", ".join(r for r in REGIONS if r not in dry)}).
 */
export const CALM_RH_SLOPE: readonly (readonly number[])[] = {arr(rh_slopes)}

/** The usual humidity (%) of a calm night in the blend, [region][season]. */
export const CALM_RH_CENTRE: readonly (readonly number[])[] = {arr(rh_centres)}

/**
 * Towns in the mountains region (above 450 m): degrees to ADD to the hourly temperature on top of the national table,
 * [season][hour of standard time]; and to the blended daily low, per lead (DAILY_MIN_LEAD_DAYS) and
 * calm night, [lead][0/1]. Fitted on the six stations inside such towns.
 */
export const MOUNTAIN_TOWN_HOURLY_ADD: readonly (readonly number[])[] = {arr(town_tables["hourly"])}
export const MOUNTAIN_TOWN_MIN_ADD: readonly (readonly number[])[] = {arr(town_tables["min"])}

/** Dead Sea shore (below {DEAD_SEA_MAX_ELEV} m): shown wind = a + b × blended wind, km/h; [lead 0, 1, 2][hour of standard time] = [a, b]. */
export const DEAD_SEA_WIND: readonly (readonly (readonly number[])[])[] = {arr(wind_tables)}

/** Highest ground (m) the Dead Sea wind correction applies to. */
export const DEAD_SEA_MAX_ELEVATION = {DEAD_SEA_MAX_ELEV}
"""


def md(res):
    L = ["# Region corrections", "",
         "Held-out year (from 2025-11-01), tables fitted on the years before without the scored station. MAE before → after,",
         "and the 95 % bootstrap interval (over days) of the change. Generated by `build_correction_region.py`.", "",
         "## Daily low outside towns", "",
         f"Regions chosen on the validation year (2025-01..10, fitted on 2024): {', '.join(res['chosen'])}.", "",
         "| lead | where applied: n | before | after | interval | all stations: before | after | interval |",
         "|---|---:|---:|---:|---|---:|---:|---|"]
    for lead in MIN_LEADS:
        a, w = res["daily_min"][lead]["shipped, all stations"], res["daily_min"][lead]["shipped, where applied"]
        L.append(f"| {lead} | {w['n']:,} | {w['before']:.2f} | {w['after']:.2f} | {w['ci'][0]:+.2f} … {w['ci'][1]:+.2f} | "
                 f"{a['before']:.3f} | {a['after']:.3f} | {a['ci'][0]:+.3f} … {a['ci'][1]:+.3f} |")
    L += ["", "A day ahead, by region (the correction fitted on every region, to show why some are left out):", "",
          "| region | kind | stations | validation | test |", "|---|---|---:|---|---|"]
    for r in REGIONS:
        for kind in ("rural", "town"):
            v = res["daily_min"]["l1"]["validation"].get(r, {}).get(kind)
            t = res["daily_min"]["l1"]["test"].get(r, {}).get(kind)
            if not t:
                continue
            f = lambda x: f"{x['before']:.2f} → {x['after']:.2f} ({x['ci'][0]:+.2f} … {x['ci'][1]:+.2f})" if x else "–"  # noqa: E731
            L.append(f"| {r} | {kind} | {t['stations']} | {f(v)} | {f(t)} |")
    L += ["", "## Dry calm nights outside towns", "", f"On top of the table above, by the night's humidity. Regions chosen on the "
          f"validation year: {', '.join(res['dry_regions'])}.", "",
          "| nights | region | stations | lead | validation | test: n | before | after | interval | bias before → after |",
          "|---|---|---:|---|---|---:|---:|---:|---|---|"]
    for kind, regs in res["dry_nights"].items():
        for r, leads in regs.items():
            for lead, x in leads.items():
                v, t = x["validation"], x["test"]
                L.append(f"| {kind} | {r} | {t['stations']} | {lead} | {v['before']:.2f} → {v['after']:.2f} ({v['ci'][0]:+.2f} … {v['ci'][1]:+.2f}) | "
                         f"{t['n']:,} | {t['before']:.2f} | {t['after']:.2f} | {t['ci'][0]:+.2f} … {t['ci'][1]:+.2f} | {t['bias'][0]:+.2f} → {t['bias'][1]:+.2f} |")
    L += ["", "## Mountain towns (°C)", "", f"The {len(res['mountain_towns']['hourly']['l1']['test']['stations'])} stations inside towns above 450 m, "
          "each scored with tables fitted on the others. The daily high is scored here but not shipped: "
          "on the forecast log of December 2026, with the IMS blend on top, it made these towns' high worse (docs/audits/forecast-2026-12-25.md).", "",
          "| value | lead | validation | test: n | before | after | interval | bias before → after |", "|---|---|---|---:|---:|---:|---|---|"]
    for kind, label in (("hourly", "hourly"), ("max", "daily high"), ("min", "daily low")):
        for lead in MIN_LEADS:
            v, x = (res["mountain_towns"][kind][lead][p] for p in ("validation", "test"))
            L.append(f"| {label} | {lead} | {v['before']:.2f} → {v['after']:.2f} ({v['ci'][0]:+.2f} … {v['ci'][1]:+.2f}) | {x['n']:,} | {x['before']:.2f} | "
                     f"{x['after']:.2f} | {x['ci'][0]:+.2f} … {x['ci'][1]:+.2f} | {x['bias'][0]:+.2f} → {x['bias'][1]:+.2f} |")
    L += ["", "By station, a day ahead (test, before → after):", "", "| station | hourly | daily high | daily low |", "|---|---:|---:|---:|"]
    for s in res["mountain_towns"]["hourly"]["l1"]["test"]["stations"]:
        L.append(f"| {s} | " + " | ".join(f"{x['before']:.2f} → {x['after']:.2f}" for k in ("hourly", "max", "min")
                                             for x in [res["mountain_towns"][k]["l1"]["test"]["stations"][s]]) + " |")
    L += ["", "## Dead Sea wind (km/h)", "", "| lead | period | n | before | after | interval | bias before → after | measured ≥ 30: before → after |",
          "|---|---|---:|---:|---:|---|---|---|"]
    for lead in WIND_LEADS:
        for p in ("validation", "test"):
            x = res["dead_sea_wind"][lead][p]
            a, s = x["all"], x["measured >= 30 km/h"]
            L.append(f"| {lead} | {p} | {a['n']:,} | {a['before']:.2f} | {a['after']:.2f} | {a['ci'][0]:+.2f} … {a['ci'][1]:+.2f} | "
                     f"{x['bias'][0]:+.2f} → {x['bias'][1]:+.2f} | {s['before']:.1f} → {s['after']:.1f} |")
    o = res["other_wind"]
    L += ["", "## Mean wind elsewhere: left alone", "",
          "A region × hour-band `a + b × blend` table, a day ahead, held-out year:", "", "| region | before | after | interval |", "|---|---:|---:|---|"]
    for r, x in o["region"].items():
        L.append(f"| {r} | {x['before']:.2f} | {x['after']:.2f} | {x['ci'][0]:+.2f} … {x['ci'][1]:+.2f} |")
    L += ["", f"It helps on average, but {o['stations worse by > 0.3 km/h']} stations get worse by more than 0.3 km/h "
          f"({o['stations better by > 0.3 km/h']} better), among them Jerusalem's (before → after): "
          + ", ".join(f"{k}: {v[0]} → {v[1]}" for k, v in o["Jerusalem stations (22, 23, 188, 218)"].items())
          + ". The gain is at exposed hilltop and port masts; towns are sheltered, and nothing the app knows about a place "
          "(region, height; terrain position was tried too) tells the two apart."]
    return "\n".join(L) + "\n"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--split", default="2025-11-01")
    args = ap.parse_args()
    df, meta = sc.load(pd.Timestamp(args.split))
    df = df.merge(pass4(), on=["time", "station_id"], how="left")
    df = df.merge(meta[["station_id", "grid_elev"]], on="station_id", how="left")
    res = {}
    D = daily_min_frame(df)
    res["daily_min"], chosen, min_tables = daily_min(D)
    res["dry_nights"], res["dry_regions"], rh_slopes, rh_centres = dry_nights(D, chosen)
    res["mountain_towns"], town_tables = mountain_towns(df, D)
    res["chosen"] = chosen
    res["dead_sea_wind"], wind_tables = dead_sea_wind(df)
    res["other_wind"] = other_wind(df)
    json.dump(res, open(sc.OUT / "region_correction.json", "w"), indent=1, ensure_ascii=False)
    (sc.OUT / "region_correction.md").write_text(md(res))
    n_rural = len(set(df.station_id) - TOWN)
    OUT_TS.write_text(ts(chosen, min_tables, wind_tables, town_tables, n_rural,
                         res["dry_regions"], rh_slopes, rh_centres))
    print(md(res))
    print("wrote", OUT_TS)


if __name__ == "__main__":
    main()

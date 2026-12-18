"""Weighting of the Worker's live correction (worker/src/live.ts liveFor): does a height term, or more weight on a
station at the place itself, beat the plain Gaussian (sigma 20 km) mean of the stations' anomalies?

Prompted by the live check of 18 Dec 2026: Jerusalem Givat Ram's own anomaly was +0.32 and Zefat Har Kenaan's +0.28
(forecast warm), but the Gaussian mean around them was -0.63 and -0.89 (lowland and Hula/Kinneret stations within
20 km said "forecast cold"), so the app warmed both mountain places by ~0.6 °C when it should have cooled them.

Same set-up as live_lapse.py (anomaly = day-ahead blend error minus the station's own season x hour table, fitted on
the training years; target = the error after the national table; k_h fitted on the training years, scored on the test
year). Two cases:
  loso  a place WITHOUT a station: the held-out station's own anomaly is never used (live_lapse.py's case)
  own   a place ON a station: its own current anomaly is part of the mean (production at the station places)
Weights: g = exp(-km^2 / 2 sigma^2) times, optionally,
  dz    a height taper on |z_station - z_place|: 1 up to DZ_FULL, linear to FLOOR at DZ_END (imsBlend.placeFactor's
        100-300 m ramp, but with a floor so a lone mountain place still hears its valley neighbours a little)
  near  extra weight (1 + NEAR_BOOST) for a station within NEAR_KM
The place height is the station's terrain height (terrain_features.csv z): the app knows its place's height.
Writes results/live_weighting.json.
"""
import json
import sys

import numpy as np
import pandas as pd

sys.argv = ["x"]
import verify_temp as v

H_AHEAD = [0, 1, 2, 3, 6]
# The app's decay (src/domain/correction/live.ts DECAY), fitted on gauss20 in live_lapse.py: the share applied as is.
APP_K = {0: 0.87, 1: 0.782, 2: 0.641, 3: 0.521, 6: 0.306}


def main():
    terr = pd.read_csv(v.HERE / "data" / "processed" / "terrain_features.csv").set_index("station_id")
    fc, meta = v.load_forecasts()
    obs = pd.read_parquet(v.OBS, columns=["time", "station_id", "td"])
    obs["time"] = pd.to_datetime(obs["time"], utc=True).dt.tz_localize(None)
    df = fc.merge(obs, on=["station_id", "time"]).dropna(subset=["td"])
    df["e"] = v.blend(df, "l1") - df.td
    df = df.dropna(subset=["e"])
    loc = df.time + pd.Timedelta(hours=2)
    df["hour_local"], df["season"] = loc.dt.hour, loc.dt.month.map(v.SEASON)
    st = sorted(set(df.station_id) & set(terr.index))
    df = df[df.station_id.isin(st)]
    tr = df[df.time < v.SPLIT]
    cell = tr.groupby(["station_id", "season", "hour_local"])["e"].agg(["mean", "count"]).reset_index()
    tot = cell.assign(s=cell["mean"] * cell["count"]).groupby(["season", "hour_local"])[["s", "count"]].sum()
    cell = cell.join(tot, on=["season", "hour_local"], rsuffix="_all")
    cell["nat"] = (cell["s"] - cell["mean"] * cell["count"]) / (cell["count_all"] - cell["count"])
    df = df.merge(cell[["station_id", "season", "hour_local", "mean", "nat"]], on=["station_id", "season", "hour_local"], how="left")
    df["anom"] = df.e - df["mean"]
    df["e_nat"] = df.e - df["nat"].fillna(0)

    times = pd.date_range(df.time.min(), df.time.max(), freq="h")
    ti = pd.Index(times)
    S = len(st)
    sid = {s: k for k, s in enumerate(st)}
    A = np.full((len(times), S), np.nan)
    E = np.full((len(times), S), np.nan)
    r, c = ti.get_indexer(df.time), df.station_id.map(sid).to_numpy()
    A[r, c] = df.anom.to_numpy()
    E[r, c] = df.e_nat.to_numpy()

    T = terr.loc[st]
    lat, lon, z = T.lat.to_numpy(), T.lon.to_numpy(), T.z.to_numpy()
    dk = np.hypot((lat[:, None] - lat[None]) * 111, (lon[:, None] - lon[None]) * 94)  # (place i, station j)
    dz = np.abs(z[:, None] - z[None])
    G20 = np.exp(-0.5 * (dk / 20) ** 2)
    G20[G20 < 1e-3] = 0

    def taper(full, end, floor):
        return np.where(dz <= full, 1.0, np.where(dz >= end, floor, floor + (1 - floor) * (end - dz) / (end - full)))

    def near(km, boost):
        return 1 + boost * (dk <= km)

    def gauss_mean(W, a):
        ok = ~np.isnan(a)
        av = np.where(ok, a, 0.0)
        num = av @ W.T
        den = ok.astype(float) @ W.T
        return np.where(den > 0.05, num / np.maximum(den, 1e-9), np.nan)

    LOSO = 1 - np.eye(S)
    schemes = {
        "gauss20": G20,
        "dz100-300 floor0": G20 * taper(100, 300, 0.0),
        "dz100-300 floor0.1": G20 * taper(100, 300, 0.1),
        "dz100-300 floor0.25": G20 * taper(100, 300, 0.25),
        "dz50-250 floor0.1": G20 * taper(50, 250, 0.1),
        "dz150-400 floor0.1": G20 * taper(150, 400, 0.1),
        "dz100-300 floor0.1 near3x4": G20 * taper(100, 300, 0.1) * near(3, 3),
        "near3 x4": G20 * near(3, 3),
        "near3 x10": G20 * near(3, 9),
        "dz100-300 floor0.1 near3x10": G20 * taper(100, 300, 0.1) * near(3, 9),
        "dz50-250 floor0.1 near3x10": G20 * taper(50, 250, 0.1) * near(3, 9),
    }
    is_tr = times < v.SPLIT
    hl = ((times + pd.Timedelta(hours=2)).hour).to_numpy()
    night = np.isin(hl, [22, 23, 0, 1, 2, 3, 4, 5])
    mountain = z >= 450
    res = {"stations": S, "test_from": str(v.SPLIT.date())}
    for case, mask in (("loso", LOSO), ("own", np.ones((S, S)))):
        est = {n: gauss_mean(W * mask, A) for n, W in schemes.items()}
        # The production fallback: where a tapered weight sum is too small, use the plain Gaussian mean.
        out = {}
        for h in H_AHEAD:
            tgt = np.roll(E, -h, axis=0)
            if h:
                tgt[-h:] = np.nan
            row = {}
            # Score every scheme on the same rows: those where the plain Gaussian has an answer.
            common = ~np.isnan(est["gauss20"]) & ~np.isnan(tgt)
            for name, a in est.items():
                a = np.where(np.isnan(a), est["gauss20"], a)
                trm, tem = common & is_tr[:, None], common & ~is_tr[:, None]
                k = float(np.sum(a[trm] * tgt[trm]) / np.sum(a[trm] ** 2))
                base = np.abs(tgt[tem]).mean()
                corr = np.abs(tgt[tem] - k * a[tem]).mean()
                app = np.abs(tgt[tem] - APP_K[h] * a[tem]).mean()
                d = {"k": round(k, 3), "test_mae": round(float(corr), 4), "base": round(float(base), 4),
                     "gain_pct": round(float((1 - corr / base) * 100), 2),
                     "gain_app_k_pct": round(float((1 - app / base) * 100), 2)}
                if h <= 1:
                    for part, m in (("night", night[:, None] & np.ones((1, S), bool)), ("day", ~night[:, None] & np.ones((1, S), bool)),
                                    ("mountain", np.broadcast_to(mountain[None], tem.shape)), ("low", np.broadcast_to(~mountain[None], tem.shape))):
                        sel = tem & m
                        d[f"gain_{part}_pct"] = round(float((1 - np.abs(tgt[sel] - k * a[sel]).mean() / np.abs(tgt[sel]).mean()) * 100), 2)
                row[name] = d
            out[f"h{h}"] = row
            print(case, f"h={h}: " + "  ".join(f"{n} {d['gain_pct']:+.1f}% (app k {d['gain_app_k_pct']:+.1f}%)" for n, d in row.items()))
        res[case] = out
    for case in ("loso", "own"):
        for h in ("h0", "h1"):
            print(case, h)
            for n, d in res[case][h].items():
                print(f"  {n:30s} all {d['gain_pct']:+6.2f}  mountain {d['gain_mountain_pct']:+6.2f}  low {d['gain_low_pct']:+6.2f}"
                      f"  night {d['gain_night_pct']:+6.2f}  day {d['gain_day_pct']:+6.2f}  k {d['k']}")
    json.dump(res, open(v.OUT / "live_weighting.json", "w"), indent=1)


if __name__ == "__main__":
    main()

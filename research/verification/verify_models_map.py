"""Replay the models' own cloud map (plan `docs/plans/sky-now.md`, B2) against later Meteosat cloud masks.

The app's flag `ASK_SKY_AHEAD` (src/data/openMeteo/request.ts) stays off until this shows that the models' map beats
one uniform model cover. Both predictors start from the same cover at the place: the two models' total cover there,
blended as the app blends cloud (0.4 ICON, 0.6 IFS). They differ only away from the place:

  uniform     that cover everywhere (what the scene draws today once the observed map has faded)
  models      that cover plus the ring's departure from the place (src/domain/modelsMap.ts): the 25 points of
              `/v1/sky-ahead` (the place, and 8 directions at 10, 25 and 50 km), bilinear in radius and bearing,
              the 50 km ring held beyond it, times w (the app uses w = 1)
  models:w    the same with w fitted on the development dates (one weight per lead bucket)

Targets: the mask at whole hours 1-24 h after each reference time (the references of verify_sky_map.py, day and
night). The model values come from Open-Meteo's previous-runs API: `cloud_cover` is the latest run before each hour
(a lead of hours, never more than a day), `cloud_cover_previous_day1` the run a day earlier (24-48 h). So "lead" here
is the bucket of the run, not an exact lead: day0 stands for the app's leads of 1-24 h, day1 checks that it holds a day
later. Scores as verify_sky_map.py: sector MAE (8 sectors x 3 rings within 60 km), dome MAE, for development and
holdout dates apart.

Cost: one call per (site, date) asks the 25 points for one day (4 columns, one call a point): 25 Open-Meteo calls.
Seven sites over the ~40 dates are ~7000 calls, so `fetch` is paced, cached under data/models_map, resumable, stops at
`--max-calls`, and stops at the first 429 (the daily quota) without retrying.

Usage (from the repo root; the masks are verify_sky_map.py's cache, fetched here when missing):
  python3 research/verification/verify_models_map.py fetch --max-calls 4000   # ring forecasts + hourly masks
  python3 research/verification/verify_models_map.py score
Options: --groups development holdout, --sites shadmot-mehola haifa ...
Not run yet: the Open-Meteo quota was exhausted from the sandbox on 29 Nov 2026.
"""
import argparse
import json
import math
import time as clock
from datetime import date, datetime, timedelta, timezone
from urllib.error import HTTPError

import numpy as np

from verify_cloud import SITES, download
from verify_sky_map import DATA as MASK_DATA, GROUPS, ISRAEL, Site, cells_of, dome, fetch_all, read_mask, references, stamp

DATA = MASK_DATA.parent / "models_map"
API = "https://previous-runs-api.open-meteo.com/v1/forecast"
MODELS = ("icon_seamless", "ecmwf_ifs025")
ICON_WEIGHT = 0.4  # src/domain/blend.ts CLOUD_ICON_WEIGHT
RING_KM = (10, 25, 50)
DIRECTIONS = 8
BUCKETS = {"day0": "cloud_cover", "day1": "cloud_cover_previous_day1"}
LEAD_HOURS = range(1, 25)
PACE_S = 2.0
KM_PER_DEG = 111.195


class QuotaExhausted(Exception):
    pass


# ---------------------------------------------------------------- the ring (worker/src/skyAhead.ts)


def ring_offsets():
    """(east, north) km of the 25 points: the place, then each ring north first and clockwise."""
    out = [(0.0, 0.0)]
    for km in RING_KM:
        for d in range(DIRECTIONS):
            b = 2 * math.pi * d / DIRECTIONS
            out.append((km * math.sin(b), km * math.cos(b)))
    return out


def ring_points(lat, lon):
    cos = math.cos(math.radians(lat))
    return [(round(lat + n / KM_PER_DEG, 4), round(lon + e / (KM_PER_DEG * cos), 4)) for e, n in ring_offsets()]


def polar_weights(east, north):
    """The app's interpolation (modelsMap.ts polarWeights) at arrays of points: (index, weight) arrays, 4 a point."""
    r = np.hypot(east, north)
    sector = 2 * math.pi / DIRECTIONS
    bearing = np.mod(np.arctan2(east, north), 2 * math.pi)
    d0 = np.floor(bearing / sector).astype(int) % DIRECTIONS
    d1 = (d0 + 1) % DIRECTIONS
    s = bearing / sector - np.floor(bearing / sector)
    at = lambda ring, d: 1 + ring * DIRECTIONS + d  # noqa: E731
    idx = np.zeros(r.shape + (4,), dtype=int)
    w = np.zeros(r.shape + (4,))
    rings = np.array(RING_KM, dtype=float)
    inner = r < rings[0]
    outer = r >= rings[-1]
    k = np.clip(np.searchsorted(rings, r, side="right") - 1, 0, len(rings) - 2)
    t = np.clip((r - rings[k]) / (rings[k + 1] - rings[k]), 0, 1)
    # Between rings k and k+1.
    idx[..., 0], w[..., 0] = at(k, d0), (1 - t) * (1 - s)
    idx[..., 1], w[..., 1] = at(k, d1), (1 - t) * s
    idx[..., 2], w[..., 2] = at(k + 1, d0), t * (1 - s)
    idx[..., 3], w[..., 3] = at(k + 1, d1), t * s
    # Inside the first ring: the centre and the first ring.
    ti = r / rings[0]
    idx[inner, 0], w[inner, 0] = 0, 1 - ti[inner]
    idx[inner, 1], w[inner, 1] = 0, 0
    idx[inner, 2], w[inner, 2] = at(0, d0[inner]), ti[inner] * (1 - s[inner])
    idx[inner, 3], w[inner, 3] = at(0, d1[inner]), ti[inner] * s[inner]
    # Beyond the last ring: held.
    last = len(rings) - 1
    idx[outer, 0], w[outer, 0] = at(last, d0[outer]), 1 - s[outer]
    idx[outer, 1], w[outer, 1] = at(last, d1[outer]), s[outer]
    w[outer, 2:] = 0
    return idx, w


# ---------------------------------------------------------------- download


def ring_path(site, day):
    return DATA / f"{site}_{day}.json"


def fetch_ring(site, lat, lon, day):
    """The 25 points' total cover, both models, both run buckets, one day (local), cached."""
    path = ring_path(site, day)
    if path.exists():
        return False
    points = ring_points(lat, lon)
    query = {
        "latitude": ",".join(str(p[0]) for p in points), "longitude": ",".join(str(p[1]) for p in points),
        "hourly": ",".join(BUCKETS.values()), "models": ",".join(MODELS), "timezone": "GMT",
        "start_date": day, "end_date": (date.fromisoformat(day) + timedelta(days=1)).isoformat(),
    }
    try:
        body, _ = download(API, query)
    except HTTPError as error:
        if error.code == 429:
            raise QuotaExhausted(error.read()[:200].decode(errors="replace"))
        raise
    DATA.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_bytes(body)
    tmp.rename(path)
    return True


def fetch_cmd(args):
    calls = 0
    try:
        for group in args.groups:
            for day in GROUPS[group]:
                for name in args.sites:
                    if calls + len(ring_offsets()) > args.max_calls:
                        print(f"stopped at --max-calls ({calls} calls); run again to continue")
                        return
                    if fetch_ring(name, *SITES[name], day):
                        calls += len(ring_offsets())
                        print(f"  {name} {day} ({calls} calls)", flush=True)
                        clock.sleep(PACE_S)
    except QuotaExhausted as reason:
        print(f"Open-Meteo refused (429): {reason}. Stopped after {calls} calls; nothing is retried.")
        return
    # The hourly masks the targets need (verify_sky_map.py's cache).
    jobs = {("msg_fes:clm", t + timedelta(hours=h), 2500) for group in args.groups for day in GROUPS[group]
            for t, _ in references(day, group) for h in LEAD_HOURS}
    fetch_all(sorted(jobs, key=lambda j: j[1]))


# ---------------------------------------------------------------- replay


def read_ring(site, day):
    """{bucket: {utc hour stamp: array(25) of blended cover 0-1, NaN where neither model}}, or None."""
    path = ring_path(site, day)
    if not path.exists():
        return None
    raw = json.loads(path.read_text())
    out = {b: {} for b in BUCKETS}
    for p, location in enumerate(raw):
        hourly = location["hourly"]
        for bucket, column in BUCKETS.items():
            icon = hourly.get(f"{column}_{MODELS[0]}") or []
            ifs = hourly.get(f"{column}_{MODELS[1]}") or []
            for k, t in enumerate(hourly["time"]):
                a = icon[k] if k < len(icon) else None
                b = ifs[k] if k < len(ifs) else None
                v = np.nan if a is None and b is None else a if b is None else b if a is None else ICON_WEIGHT * a + (1 - ICON_WEIGHT) * b
                out[bucket].setdefault(t, np.full(len(raw), np.nan))[p] = v / 100
    return out


def build(groups, sites):
    rows = []
    for group in groups:
        for day in GROUPS[group]:
            for name in sites:
                ring = read_ring(name, day)
                if ring is None:
                    continue
                site = Site(name, *SITES[name])
                idx, w = polar_weights(site.east, site.north)
                for t, light in references(day, group):
                    for h in LEAD_HOURS:
                        target = t + timedelta(hours=h)
                        mask = read_mask(target)
                        if mask is None:
                            continue
                        tc, tv = mask
                        actual, avalid = tc[site.tj, site.ti].astype(float), tv[site.tj, site.ti]
                        if avalid.mean() < 0.9:
                            continue
                        act_cells, act_rings = cells_of(site, actual, avalid)
                        for bucket, hours in ring.items():
                            values = hours.get(stamp(target))
                            if values is None or np.isnan(values[0]):
                                continue
                            values = np.where(np.isnan(values), values[0], values)
                            # The ring at each target pixel, less the ring at the place (the place is point 0).
                            departure = (values[idx] * w).sum(axis=-1) - values[0]
                            preds = {"uniform": np.full_like(actual, values[0]), "departure": departure}
                            row = dict(group=group, light=light, site=name, t=stamp(t), lead=h, bucket=bucket,
                                       actual=act_cells, actual_rings=act_rings, preds={})
                            for key, p in preds.items():
                                row["preds"][key] = p
                            rows.append(row)
    return rows


def predicted(row, w):
    p = np.clip(row["preds"]["uniform"] + w * row["preds"]["departure"], 0, 1)
    return p


def score_row(row, w, site_cache):
    site = site_cache.setdefault(row["site"], Site(row["site"], *SITES[row["site"]]))
    valid = np.ones(len(site.east), dtype=bool)
    cells, rings = cells_of(site, predicted(row, w), valid)
    ok = ~np.isnan(row["actual"])
    return float(np.abs(cells[ok] - row["actual"][ok]).mean()), abs(dome(rings) - dome(row["actual_rings"]))


def table(rows, weights, title):
    cache = {}
    lines = [title, "| lead (h) | n | uniform sector | models sector | models:w sector | uniform dome | models dome | models:w dome |",
             "|---|---|---|---|---|---|---|---|"]
    for lo, hi in ((1, 3), (4, 6), (7, 12), (13, 18), (19, 24)):
        sub = [r for r in rows if lo <= r["lead"] <= hi]
        if not sub:
            continue
        w = weights.get((lo, hi), 1.0)
        s = {k: np.array([score_row(r, v, cache) for r in sub]) for k, v in (("u", 0.0), ("m", 1.0), ("w", w))}
        lines.append(f"| {lo}-{hi} | {len(sub)} | " + " | ".join(f"{s[k][:, 0].mean():.1f}" for k in "umw") + " | "
                     + " | ".join(f"{s[k][:, 1].mean():.1f}" for k in "umw") + " |")
    return "\n".join(lines)


def fit(rows):
    """One departure weight per lead bucket, by sector MAE on the given (development) rows."""
    cache, out = {}, {}
    for lo, hi in ((1, 3), (4, 6), (7, 12), (13, 18), (19, 24)):
        sub = [r for r in rows if lo <= r["lead"] <= hi]
        if sub:
            out[(lo, hi)] = min(np.linspace(0, 1.5, 16), key=lambda w: np.mean([score_row(r, w, cache)[0] for r in sub]))
    return out


def score(args):
    rows = build(args.groups, args.sites)
    if not rows:
        print("no cases: run `fetch` first")
        return
    out = []
    for bucket in BUCKETS:
        dev = [r for r in rows if r["group"] == "development" and r["bucket"] == bucket]
        hold = [r for r in rows if r["group"] == "holdout" and r["bucket"] == bucket]
        for light in ("day", "night"):
            weights = fit([r for r in dev if r["light"] == light])
            out.append(f"\n{bucket}, {light}: weights fitted on development: "
                       + ", ".join(f"{lo}-{hi} h {w:.1f}" for (lo, hi), w in weights.items()))
            h = [r for r in hold if r["light"] == light]
            if h:
                out.append(table(h, weights, f"holdout, {bucket}, {light}: MAE (pp)"))
    text = "\n".join(out)
    print(text)
    (DATA / "models_map_summary.md").write_text(text + "\n")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["fetch", "score"])
    parser.add_argument("--groups", nargs="+", choices=list(GROUPS), default=list(GROUPS))
    parser.add_argument("--sites", nargs="+", choices=list(SITES), default=list(SITES))
    parser.add_argument("--max-calls", type=int, default=2000, help="Open-Meteo calls this run may spend (25 a site-date)")
    args = parser.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    {"fetch": fetch_cmd, "score": score}[args.command](args)


if __name__ == "__main__":
    main()

"""Replay an observed cloud map by direction against later Meteosat cloud masks.

At a reference time T the method may use only slots published by T: the newest mask slot is
T - lag (lag 30 or 15 min). From it the script predicts the mask at T+0 ... T+120 min with:

  uniform   the middle 30 km cover of the newest slot, the same everywhere (the app's one number,
            without the model: the archive run replay needs Open-Meteo, which is not used here)
  still     the newest mask as it is (persistence of the map)
  mask      the newest mask moved by motion measured from the masks (motionBetween over S-30 -> S)
  agree     moved by the shift that makes most pixels agree, cloud and clear alike (S-30 -> S)
  pairs     as mask, from the two 15-min pairs, shrunk where the pairs disagree
  layers    each layer by cloud-top height (msg_fes:cth: <2.5, 2.5-6, >6 km) moved by its own motion
  ir        the newest mask moved by motion measured on MTG IR 10.5 um (1 km, 10 min)
  *xF       the same motion at F times its speed
  blend_*   w(lead) * map + (1 - w(lead)) * uniform, w fitted per lead on the development dates

The map is read from a 160 km box around the place (what the app would fetch). Where a moved
map needs cloud from outside that box, the uniform cover fills in.

Scores, per lead and for day and night reference times separately:
  sector MAE   8 compass sectors x 3 rings (0-10, 10-30, 30-60 km), percentage points
  dome MAE     ring covers weighted by their solid angle for a cloud layer at 2 km
  POD / FAR    pixels within 30 km, a pixel predicted cloudy at >= 0.5

Usage (from the repo root; frames are cached under research/verification/data/sky_map):
  python3 research/verification/verify_sky_map.py pick-days        # winter days with mixed cloud
  python3 research/verification/verify_sky_map.py fetch            # download all frames
  python3 research/verification/verify_sky_map.py score            # replay, fit, tables
  python3 research/verification/verify_sky_map.py example          # Shadmot Mehola 29 Nov 2026
Options: --groups development holdout, --no-ir. The model and the model wind are not used:
the Open-Meteo archive was out of quota when this was written.
"""
import argparse
import csv
import json
import math
import time as clock
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from functools import lru_cache
from pathlib import Path
from zoneinfo import ZoneInfo

import numpy as np
from PIL import Image

from verify_cloud import SITES, download
from verify_cloud_nowcast import DEVELOPMENT, HOLDOUT, NOVEMBER, NORTH, PIXEL_M, SOUTH, WEST, EAST

# Winter days (Dec 2025 - Mar 2026) whose 10 UTC mask had 40-90 % cover over the Israel box (`pick-days`),
# alternated by date between development and holdout.
WINTER = ("2025-12-06 2025-12-11 2025-12-21 2025-12-28 2026-01-09 2026-01-13 2026-01-21 2026-01-29 "
          "2026-02-06 2026-02-13 2026-02-17 2026-03-13 2026-03-18 2026-03-25").split()
GROUPS = {
    "development": sorted(DEVELOPMENT + NOVEMBER[0::2] + WINTER[0::2]),
    "holdout": sorted(HOLDOUT + NOVEMBER[1::2] + ["2026-11-29"] + WINTER[1::2]),
}
DAY_HOURS = (8, 10, 12, 14)
NIGHT_HOURS = (21, 1)
LAGS = (30, 15)
LEADS = (0, 15, 30, 60, 90, 120)
ISRAEL = ZoneInfo("Asia/Jerusalem")
DATA = Path(__file__).parent / "data/sky_map"
OWS = "https://view.eumetsat.int/geoserver/ows"
IR_PIXEL_M = 1250
BOX_KM = 80
RINGS = ((0, 10), (10, 30), (30, 60))
CLOUD_KM = 2.0
SPEED_CAP_KMH = 100
# motionBetween's constants (src/domain/rainNowcast.ts)
MIN_ECHOES, MIN_MATCH = 6, 0.3
EARTH = 6378137


def stamp(t):
    return t.strftime("%Y-%m-%dT%H:%M")


# ---------------------------------------------------------------- download


def frame_path(layer, t):
    return DATA / layer.replace(":", "_") / (stamp(t).replace(":", "") + ".png")


def fetch(layer, t, pixel_m=PIXEL_M):
    """One WMS frame over the Israel box, cached; a few retries with backoff (EUMETView resets connections)."""
    path = frame_path(layer, t)
    if path.exists() or path.with_suffix(".none").exists():
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    query = {
        "service": "WMS", "version": "1.3.0", "request": "GetMap", "layers": layer, "styles": "",
        "format": "image/png", "transparent": "true", "crs": "EPSG:3857",
        "width": (EAST - WEST) // pixel_m, "height": (NORTH - SOUTH) // pixel_m,
        "bbox": f"{WEST},{SOUTH},{EAST},{NORTH}", "time": stamp(t) + ":00Z", "format_options": "antialias:none",
    }
    for attempt in range(5):
        try:
            body, mime = download(OWS, query)
            break
        except OSError as error:
            if attempt == 4:
                print(f"missing {layer} {stamp(t)} ({error})")
                return
            clock.sleep(3 * 2 ** attempt)
    if mime == "image/png":
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(body)
        tmp.rename(path)
    else:
        path.with_suffix(".none").write_text(body[:500].decode(errors="replace"))


def fetch_all(jobs):
    with ThreadPoolExecutor(max_workers=2) as pool:
        for k, _ in enumerate(pool.map(lambda job: fetch(*job), jobs)):
            if k % 200 == 0:
                print(f"  {k}/{len(jobs)} frames", flush=True)


@lru_cache(maxsize=400)
def read_mask(t):
    """(cloud, valid) boolean arrays of the cloud mask, or None."""
    path = frame_path("msg_fes:clm", t)
    if not path.exists():
        return None
    with Image.open(path) as image:
        rgba = np.asarray(image.convert("RGBA")).astype(np.int16)
    valid = rgba[..., 3] >= 128
    if valid.mean() < 0.5:
        return None
    return (rgba[..., :3].min(axis=-1) > 200) & valid, valid


# Cloud-top height legend (GetLegendGraphic of msg_fes:cth, bar row 25): ticks 320 m at x=148.5 ... 16000 m at
# x=634.5, linear. Each colour of the frame is matched to the nearest bar colour.
LAYER_TOPS = (2500, 6000)


@lru_cache(maxsize=1)
def cth_palette():
    path = DATA / "cth_legend.png"
    if not path.exists():
        body, _ = download(OWS, {"service": "WMS", "version": "1.3.0", "request": "GetLegendGraphic",
                                 "layer": "msg_fes:cth", "format": "image/png"})
        path.write_bytes(body)
    with Image.open(path) as image:
        bar = np.asarray(image.convert("RGB")).astype(np.int32)[25, 149:635]
    heights = 320 + (np.arange(149, 635) - 148.5) * (16000 - 320) / (634.5 - 148.5)
    return bar, heights


@lru_cache(maxsize=200)
def read_cth(t):
    """Cloud-top height in metres (NaN where none), or None."""
    path = frame_path("msg_fes:cth", t)
    if not path.exists():
        return None
    with Image.open(path) as image:
        rgba = np.asarray(image.convert("RGBA")).astype(np.int32)
    bar, heights = cth_palette()
    colours, inverse = np.unique(rgba[..., :3].reshape(-1, 3), axis=0, return_inverse=True)
    nearest = ((colours[:, None, :] - bar[None, :, :]) ** 2).sum(-1).argmin(1)
    out = heights[nearest][inverse.ravel()].reshape(rgba.shape[:2])
    return np.where(rgba[..., 3] >= 128, out, np.nan)


def layers_of(cloud, cth):
    """Boolean grids: low, mid, high cloud by top height, and cloud of unknown height."""
    known = ~np.isnan(cth)
    low = cloud & known & (cth < LAYER_TOPS[0])
    mid = cloud & known & (cth >= LAYER_TOPS[0]) & (cth < LAYER_TOPS[1])
    high = cloud & known & (cth >= LAYER_TOPS[1])
    return low, mid, high, cloud & ~known


@lru_cache(maxsize=200)
def read_ir(t):
    path = frame_path("mtg_fd:ir105_hrfi", t)
    if not path.exists():
        return None
    with Image.open(path) as image:
        rgba = np.asarray(image.convert("RGBA")).astype(np.float32)
    if (rgba[..., 3] < 128).mean() > 0.5:
        return None
    return rgba[..., 0]


# ---------------------------------------------------------------- cases


def references(day, group):
    """(T in UTC, 'day'|'night') for one date."""
    out = []
    for hours, light in ((DAY_HOURS, "day"), (NIGHT_HOURS, "night")):
        for hour in hours:
            local = datetime.fromisoformat(f"{day}T{hour:02d}:00").replace(tzinfo=ISRAEL)
            t = local.astimezone(timezone.utc).replace(tzinfo=None)
            if t + timedelta(minutes=135) < datetime.now(timezone.utc).replace(tzinfo=None):
                out.append((t, light))
    return out


def ir_slots(newest_mask):
    """The newest MTG IR slot at or before the newest mask slot, and the one 30 min before it."""
    newest = newest_mask - timedelta(minutes=newest_mask.minute % 10)
    return newest - timedelta(minutes=30), newest


def jobs_for(days, ir=True):
    jobs = set()
    for day in days:
        for t, _ in references(day, None):
            for m in range(-60, 121, 15):
                jobs.add(("msg_fes:clm", t + timedelta(minutes=m), PIXEL_M))
            if ir:
                for lag in LAGS:
                    for s in ir_slots(t - timedelta(minutes=lag)):
                        jobs.add(("mtg_fd:ir105_hrfi", s, IR_PIXEL_M))
            for lag in LAGS:
                for m in (0, 30):
                    jobs.add(("msg_fes:cth", t - timedelta(minutes=lag + m), PIXEL_M))
    return sorted(jobs, key=lambda j: (j[1], j[0]))


# ---------------------------------------------------------------- geometry


class Site:
    """Pixel geometry of one place on the Israel-box grids."""

    def __init__(self, name, lat, lon):
        self.name, self.lat, self.lon = name, lat, lon
        self.cos = math.cos(math.radians(lat))
        x = EARTH * math.radians(lon)
        y = EARTH * math.asinh(math.tan(math.radians(lat)))
        self.col = (x - WEST) / PIXEL_M - 0.5      # fractional pixel index of the place
        self.row = (NORTH - y) / PIXEL_M - 0.5
        self.kpp = PIXEL_M * self.cos / 1000        # ground km per mask pixel
        # Target pixels within 60 km: ground offsets, ring, sector.
        reach = int(62 / self.kpp) + 2
        cols = np.arange(round(self.col) - reach, round(self.col) + reach + 1)
        rows = np.arange(round(self.row) - reach, round(self.row) + reach + 1)
        cc, rr = np.meshgrid(cols, rows)
        east, north = (cc - self.col) * self.kpp, (self.row - rr) * self.kpp
        dist = np.hypot(east, north)
        keep = dist < 60
        self.ti, self.tj = cc[keep], rr[keep]
        self.east, self.north, self.dist = east[keep], north[keep], dist[keep]
        self.ring = np.searchsorted([10, 30], self.dist, side="right")
        bearing = (np.degrees(np.arctan2(self.east, self.north)) + 360) % 360
        self.sector = (((bearing + 22.5) // 45) % 8).astype(int)
        self.cell = self.ring * 8 + self.sector     # 0..23
        self.mid = (np.abs(self.east) <= 15) & (np.abs(self.north) <= 15)
        self.inner30 = self.dist < 30
        # The 160 km box (motion and the moved map's source).
        half = int(BOX_KM / self.kpp)
        self.box = (round(self.row) - half, round(self.row) + half + 1, round(self.col) - half, round(self.col) + half + 1)
        kir = IR_PIXEL_M * self.cos / 1000
        self.kpp_ir = kir
        hir = int(BOX_KM / kir)
        self.box_ir = (round(self.row * 2 + 0.5) - hir, round(self.row * 2 + 0.5) + hir + 1,
                       round(self.col * 2 + 0.5) - hir, round(self.col * 2 + 0.5) + hir + 1)


def ring_weights(h=CLOUD_KM):
    """Solid angle of each ring for a cloud layer at height h (the 0 km disc in the first ring), normalised."""
    omega = [2 * math.pi * (h / math.hypot(h, d1) - h / math.hypot(h, d2)) for d1, d2 in RINGS]
    return np.array(omega) / sum(omega)


DOME = ring_weights()


def crop(a, box):
    r0, r1, c0, c1 = box
    return a[max(r0, 0):r1, max(c0, 0):c1]


# ---------------------------------------------------------------- motion


def motion_between(older, newer, minutes, kpp):
    """src/domain/rainNowcast.ts motionBetween on a binary grid; ground km/min (east, north) or None."""
    a, b = int(older.sum()), int(newer.sum())
    if minutes <= 0 or a < MIN_ECHOES or b < MIN_ECHOES:
        return None
    reach = math.ceil(SPEED_CAP_KMH * minutes / 60 / kpp)
    h, w = newer.shape
    pad = np.zeros((h + 2 * reach, w + 2 * reach), dtype=np.int32)
    pad[reach:reach + h, reach:reach + w] = newer
    best = (-1, 0, 0)
    old = older.astype(np.int32)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            overlap = int((old * pad[reach + dy:reach + dy + h, reach + dx:reach + dx + w]).sum())
            closer = dx * dx + dy * dy < best[1] ** 2 + best[2] ** 2
            if overlap > best[0] or (overlap == best[0] and closer):
                best = (overlap, dx, dy)
    if best[0] / min(a, b) < MIN_MATCH:
        return None
    return best[1] * kpp / minutes, -best[2] * kpp / minutes


def agreement_motion(older, newer, minutes, kpp):
    """The shift that best matches cloud and clear alike (fewest differing pixels where both frames overlap)."""
    share = (older.mean() + newer.mean()) / 2
    if not 0.03 <= share <= 0.97:
        return None
    reach = math.ceil(SPEED_CAP_KMH * minutes / 60 / kpp)
    h, w = newer.shape
    pad = np.full((h + 2 * reach, w + 2 * reach), -1, dtype=np.int8)
    pad[reach:reach + h, reach:reach + w] = newer
    old = older.astype(np.int8)
    best = (2.0, 0, 0)
    for dy in range(-reach, reach + 1):
        for dx in range(-reach, reach + 1):
            window = pad[reach + dy:reach + dy + h, reach + dx:reach + dx + w]
            seen = window >= 0
            if seen.mean() < 0.5:
                continue
            miss = float((window[seen] != old[seen]).mean())
            closer = dx * dx + dy * dy < best[1] ** 2 + best[2] ** 2
            if miss < best[0] - 1e-9 or (abs(miss - best[0]) <= 1e-9 and closer):
                best = (miss, dx, dy)
    return best[1] * kpp / minutes, -best[2] * kpp / minutes


def ir_motion(older, newer, clear_level, minutes, kpp):
    """Cross-correlation of the cold part of two IR frames (FFT, normalised by overlap, sub-pixel peak)."""
    a = np.maximum(older - clear_level, 0)
    b = np.maximum(newer - clear_level, 0)
    if (a > 0).mean() < 0.03 or (b > 0).mean() < 0.03:
        return None
    a, b = a - a.mean(), b - b.mean()
    h, w = a.shape
    size = (2 * h, 2 * w)
    fa, fb = np.fft.rfft2(a, size), np.fft.rfft2(b, size)
    corr = np.fft.irfft2(np.conj(fa) * fb, size)
    ones = np.ones_like(a)
    overlap = np.fft.irfft2(np.conj(np.fft.rfft2(ones, size)) * np.fft.rfft2(ones, size), size)
    reach = math.ceil(SPEED_CAP_KMH * minutes / 60 / kpp)
    shifts = np.arange(-reach, reach + 1)
    index = np.ix_(shifts % size[0], shifts % size[1])
    sub = corr[index] / np.maximum(overlap[index], 1)
    i, j = np.unravel_index(np.argmax(sub), sub.shape)
    if sub[i, j] <= 0:
        return None

    def refine(m, p, n):
        d = m - 2 * p + n
        return 0.0 if d >= 0 else 0.5 * (m - n) / d
    dy, dx = float(shifts[i]), float(shifts[j])
    if 0 < i < len(shifts) - 1:
        dy += refine(sub[i - 1, j], sub[i, j], sub[i + 1, j])
    if 0 < j < len(shifts) - 1:
        dx += refine(sub[i, j - 1], sub[i, j], sub[i, j + 1])
    return dx * kpp / minutes, -dy * kpp / minutes


# ---------------------------------------------------------------- prediction


def sample_map(site, cloud, valid, ve, vn, lead, fill):
    """Predicted cloud (0-1) at the target pixels: the newest mask moved by (ve, vn) km/min over `lead` min."""
    se, sn = site.east - ve * lead, site.north - vn * lead
    fi, fj = site.col + se / site.kpp, site.row - sn / site.kpp
    i0, j0 = np.floor(fi).astype(int), np.floor(fj).astype(int)
    wi, wj = fi - i0, fj - j0
    h, w = cloud.shape
    num = np.zeros_like(fi)
    den = np.zeros_like(fi)
    for di, dj, wt in ((0, 0, (1 - wi) * (1 - wj)), (1, 0, wi * (1 - wj)), (0, 1, (1 - wi) * wj), (1, 1, wi * wj)):
        ii, jj = np.clip(i0 + di, 0, w - 1), np.clip(j0 + dj, 0, h - 1)
        v = valid[jj, ii]
        num += wt * (cloud[jj, ii] & v)
        den += wt * v
    out = np.where(den > 0.5, num / np.maximum(den, 1e-9), fill)
    outside = (np.abs(se) > BOX_KM) | (np.abs(sn) > BOX_KM)
    return np.where(outside, fill, out)


def cells_of(site, values, valid):
    """Mean of values (0-1) per sector-ring cell (24) and per ring (3), NaN where there is nothing to read."""
    v = np.where(valid, values, 0.0)
    count = np.bincount(site.cell, weights=valid.astype(float), minlength=24)
    total = np.bincount(site.cell, weights=v, minlength=24)
    rc = np.bincount(site.ring, weights=valid.astype(float), minlength=3)
    rt = np.bincount(site.ring, weights=v, minlength=3)
    with np.errstate(invalid="ignore", divide="ignore"):
        return 100 * total / count, 100 * rt / rc


def sun_altitude(t, lat, lon):
    """Degrees; NOAA's approximate formulas are enough to tell day from low sun."""
    doy = t.timetuple().tm_yday
    g = 2 * math.pi / 365 * (doy - 1 + (t.hour - 12) / 24)
    decl = (0.006918 - 0.399912 * math.cos(g) + 0.070257 * math.sin(g) - 0.006758 * math.cos(2 * g)
            + 0.000907 * math.sin(2 * g) - 0.002697 * math.cos(3 * g) + 0.00148 * math.sin(3 * g))
    eqt = 229.18 * (0.000075 + 0.001868 * math.cos(g) - 0.032077 * math.sin(g) - 0.014615 * math.cos(2 * g)
                    - 0.040849 * math.sin(2 * g))
    solar = t.hour * 60 + t.minute + eqt + 4 * lon
    ha = math.radians(solar / 4 - 180)
    phi = math.radians(lat)
    return math.degrees(math.asin(math.sin(phi) * math.sin(decl) + math.cos(phi) * math.cos(decl) * math.cos(ha)))


def motions(site, s, use_ir):
    """Measured motion (km/min east, north) by source, from slots up to s."""
    out = {}
    frames = [read_mask(s - timedelta(minutes=m)) for m in (30, 15, 0)]
    if all(frames):
        boxes = [crop(c, site.box) for c, _ in frames]
        out["mask"] = motion_between(boxes[0], boxes[2], 30, site.kpp)
        out["agree"] = agreement_motion(boxes[0], boxes[2], 30, site.kpp)
        p1 = motion_between(boxes[0], boxes[1], 15, site.kpp)
        p2 = motion_between(boxes[1], boxes[2], 15, site.kpp)
        out["pair1"], out["pair2"] = p1, p2
        older_h, newer_h = read_cth(s - timedelta(minutes=30)), read_cth(s)
        if older_h is not None and newer_h is not None:
            old_layers = layers_of(frames[0][0], older_h)
            new_layers = layers_of(frames[2][0], newer_h)
            for k, name in enumerate(("low", "mid", "high")):
                a, b = crop(old_layers[k], site.box), crop(new_layers[k], site.box)
                out[f"agree_{name}"] = agreement_motion(a, b, 30, site.kpp)
                out[f"mask_{name}"] = motion_between(a, b, 30, site.kpp)
    if use_ir:
        t0, t1 = ir_slots(s)
        a, b = read_ir(t0), read_ir(t1)
        newest = read_mask(s)
        if a is not None and b is not None and newest is not None:
            cloud, valid = newest
            up = np.kron(~cloud & valid, np.ones((2, 2), dtype=bool))
            ba, bb, bu = crop(a, site.box_ir), crop(b, site.box_ir), crop(up, site.box_ir)
            clear = bb[bu[:bb.shape[0], :bb.shape[1]]] if bu.shape == bb.shape else bb
            level = np.percentile(clear, 90) + 2 if clear.size > 50 else np.percentile(bb, 50)
            out["ir"] = ir_motion(ba, bb, level, (t1 - t0).seconds / 60, site.kpp_ir)
    return out


def layered_map(site, cloud, valid, cth, moved, source, shrink, age, fill):
    """Each layer of the newest mask moved by its own motion (`source`_low/mid/high), else by the total `source`
    motion, else held still; cloud of unknown top moves with the total."""
    total = moved.get(source) or (0.0, 0.0)
    clear = 1.0
    for name, grid in zip(("low", "mid", "high", None), layers_of(cloud, cth)):
        v = (moved.get(f"{source}_{name}") if name else None) or total
        clear = clear * (1 - sample_map(site, grid, valid, v[0] * shrink, v[1] * shrink, age, np.nan))
    return np.where(np.isnan(clear), fill, 1 - clear)


def pair_motion(p1, p2, limit_kmh):
    """Mean of the two 15-min pair motions, shrunk to nothing as they disagree by `limit_kmh`."""
    if p1 is None or p2 is None:
        return None
    gap = math.hypot(p1[0] - p2[0], p1[1] - p2[1]) * 60
    keep = max(0.0, 1 - gap / limit_kmh)
    return (keep * (p1[0] + p2[0]) / 2, keep * (p1[1] + p2[1]) / 2)


PAIR_LIMITS = (10, 20, 40, 80)
LAYERED = (("layers", "agree", 1.0), ("layersx0.5", "agree", 0.5), ("layers_mb", "mask", 1.0))
SHRINKS = (0.25, 0.5, 0.75, 1.0)


def build(groups, use_ir):
    """All cases: per (site, T, lag, lead) the 24 actual and predicted cell covers per predictor."""
    sites = [Site(name, *coords) for name, coords in SITES.items()]
    rows = []
    for group in groups:
        for day in GROUPS[group]:
            for t, light in references(day, group):
                for lag in LAGS:
                    s = t - timedelta(minutes=lag)
                    newest = read_mask(s)
                    if newest is None:
                        continue
                    cloud, valid = newest
                    for site in sites:
                        vals = valid[site.tj, site.ti]
                        mid = cloud[site.tj, site.ti][site.mid & vals]
                        if site.mid.sum() * 0.9 > mid.size:
                            continue
                        uniform = mid.mean()
                        moved = motions(site, s, use_ir)
                        cth = read_cth(s)
                        variants = {"still": (0.0, 0.0)}
                        for name in ("mask", "agree", "ir"):
                            variants[name] = moved.get(name)
                        for limit in PAIR_LIMITS:
                            variants[f"pairs{limit}"] = pair_motion(moved.get("pair1"), moved.get("pair2"), limit)
                        for shrink in SHRINKS[:-1]:
                            for name in ("mask", "agree", "ir"):
                                v = moved.get(name)
                                variants[f"{name}x{shrink}"] = None if v is None else (v[0] * shrink, v[1] * shrink)
                        box = crop(cloud, site.box)
                        box_cover = 100 * box.mean()
                        for lead in LEADS:
                            target_t = t + timedelta(minutes=lead)
                            target = read_mask(target_t)
                            if target is None:
                                continue
                            tc, tv = target
                            actual = tc[site.tj, site.ti].astype(float)
                            avalid = tv[site.tj, site.ti]
                            if avalid.mean() < 0.9:
                                continue
                            age = lead + lag
                            act_cells, act_rings = cells_of(site, actual, avalid)
                            preds = {"uniform": np.full_like(actual, uniform)}
                            for name, v in variants.items():
                                # No measured motion: the method falls back to the map held still.
                                ve, vn = v if v is not None else (0.0, 0.0)
                                preds[name] = sample_map(site, cloud, valid, ve, vn, age, uniform)
                            # Motion per layer (split by cloud-top height); without a height frame, the total motion.
                            for name, source, shrink in LAYERED:
                                preds[name] = preds[f"{source}x{shrink}" if shrink < 1 else source] if cth is None else \
                                    layered_map(site, cloud, valid, cth, moved, source, shrink, age, uniform)
                            row = dict(group=group, light=light, site=site.name, t=stamp(t), lag=lag, lead=lead, age=age,
                                       sun=round(sun_altitude(target_t, site.lat, site.lon), 1),
                                       box_cover=round(box_cover, 1), uniform0=round(100 * uniform, 1),
                                       actual=act_cells, actual_rings=act_rings, actual_px=actual[site.inner30 & avalid],
                                       preds={}, motion={k: (None if v is None else (round(float(v[0]) * 60, 1), round(float(v[1]) * 60, 1)))
                                                         for k, v in moved.items()})
                            for name, p in preds.items():
                                cells, rings = cells_of(site, p, avalid)
                                row["preds"][name] = (cells, rings, p[site.inner30 & avalid])
                            rows.append(row)
    return rows


# ---------------------------------------------------------------- scoring


def dome(rings):
    ok = ~np.isnan(rings)
    return float((rings[ok] * DOME[ok]).sum() / DOME[ok].sum())


def scores_of(row, name, w=None):
    """Sector MAE, dome error, pixel counts for one case; w blends the map with uniform."""
    cells, rings, px = row["preds"][name]
    if w is not None:
        uc, ur, up = row["preds"]["uniform"]
        cells, rings, px = w * cells + (1 - w) * uc, w * rings + (1 - w) * ur, w * px + (1 - w) * up
    ok = ~np.isnan(row["actual"])
    sector = float(np.abs(cells[ok] - row["actual"][ok]).mean())
    dome_err = dome(rings) - dome(row["actual_rings"])
    yes, seen = px >= 0.5, row["actual_px"] >= 0.5
    return sector, dome_err, int((yes & seen).sum()), int((~yes & seen).sum()), int((yes & ~seen).sum())


def summary(rows, name, w=None):
    if not rows:
        return None
    s = [scores_of(r, name, w) for r in rows]
    hits, misses, false = (sum(x[k] for x in s) for k in (2, 3, 4))
    return dict(n=len(rows), sector=np.mean([x[0] for x in s]), dome=np.mean([abs(x[1]) for x in s]),
                bias=np.mean([x[1] for x in s]), pod=hits / max(hits + misses, 1), far=false / max(hits + false, 1))


def mixed(row):
    """Placement matters: the newest map is neither all clear nor all cloud within 60 km."""
    rings = row["preds"]["still"][1]
    return 5 <= dome(rings) <= 95 or 5 <= np.nanmean(row["preds"]["still"][0]) <= 95


def fit_weights(rows, name):
    """Per lead, the map weight (0-1, step 0.05) that minimises the development sector MAE."""
    out = {}
    for lead in LEADS:
        sub = [r for r in rows if r["lead"] == lead]
        if sub:
            out[lead] = min(np.arange(0, 1.001, 0.05), key=lambda w: summary(sub, name, w)["sector"])
    return out


def fit_curve(rows, name):
    """w(age) = clamp((end - age) / (end - start), 0, 1) on the slot's age, minimising development sector MAE."""
    best = None
    for start in range(0, 121, 15):
        for end in range(start + 30, 361, 15):
            err = 0
            for r in rows:
                w = min(1, max(0, (end - r["age"]) / (end - start)))
                err += scores_of(r, name, w)[0]
            if best is None or err < best[0]:
                best = (err, start, end)
    return best[1], best[2]


def curve_weight(age, start, end):
    return min(1, max(0, (end - age) / (end - start)))


def write_cases(rows, path, names):
    with path.open("w", newline="") as stream:
        writer = csv.writer(stream)
        writer.writerow(["group", "light", "site", "t_utc", "lag", "lead", "age", "sun_target", "box_cover",
                         "uniform_cover", "dome_actual", "motion"] + [f"{n}_sector" for n in names] + [f"{n}_dome" for n in names])
        for r in rows:
            s = {n: scores_of(r, n) for n in names}
            writer.writerow([r["group"], r["light"], r["site"], r["t"], r["lag"], r["lead"], r["age"], r["sun"], r["box_cover"],
                             r["uniform0"], round(dome(r["actual_rings"]), 1), json.dumps(r["motion"])]
                            + [round(s[n][0], 2) for n in names] + [round(s[n][1], 2) for n in names])


def table(rows, names, title, weights=None, stat="sector"):
    lines = [title, "| Lead from T | Cases | " + " | ".join(names) + " |", "|---:|---:|" + "---:|" * len(names)]
    for lead in LEADS:
        sub = [r for r in rows if r["lead"] == lead]
        if not sub:
            continue
        cells = []
        for n in names:
            if n.startswith("blend:"):
                base = n.split(":")[1]
                if weights and base in weights:
                    start, end = weights[base]
                    s = [scores_of(r, base, curve_weight(r["age"], start, end)) for r in sub]
                    value = np.mean([x[0] for x in s]) if stat == "sector" else np.mean([abs(x[1]) for x in s])
                else:
                    value = float("nan")
            else:
                value = summary(sub, n)[stat]
            cells.append(f"{value:.1f}")
        lines.append(f"| +{lead} min | {len(sub)} | " + " | ".join(cells) + " |")
    return "\n".join(lines)


def pixel_table(rows, names, title):
    lines = [title, "| Lead from T | " + " | ".join(f"{n} POD / FAR" for n in names) + " |", "|---:|" + "---:|" * len(names)]
    for lead in LEADS:
        sub = [r for r in rows if r["lead"] == lead]
        if sub:
            lines.append(f"| +{lead} min | " + " | ".join(
                f"{summary(sub, n)['pod']:.2f} / {summary(sub, n)['far']:.2f}" for n in names) + " |")
    return "\n".join(lines)


def score(args):
    started = clock.time()
    rows = build(args.groups, not args.no_ir)
    print(f"{len(rows)} scored cases in {clock.time() - started:.0f} s")
    names = ["uniform", "still", "mask", "agree", "ir"] + [f"pairs{x}" for x in PAIR_LIMITS] + \
        [f"{n}x{s}" for n in ("mask", "agree", "ir") for s in SHRINKS[:-1]] + [n for n, _, _ in LAYERED]
    if args.no_ir:
        names = [n for n in names if not n.startswith("ir")]
    write_cases(rows, DATA / "sky_map_cases.csv", names)
    out = []
    dev = [r for r in rows if r["group"] == "development"]
    hold = [r for r in rows if r["group"] == "holdout"]
    for label, sub in (("development", dev), ("holdout", hold)):
        days = sorted({r["t"][:10] for r in sub})
        out.append(f"{label}: {len(sub)} cases (site x T x lag x lead), {len({(r['site'], r['t'], r['lag']) for r in sub})} "
                   f"place-times, {len(days)} UTC days")
    # Choose motion variants on development (lag 30, mixed skies, by light).
    fitted = {}
    for light in ("day", "night"):
        d = [r for r in dev if r["lag"] == 30 and r["light"] == light and mixed(r)]
        if not d:
            continue
        ranking = sorted(names[1:], key=lambda n: summary(d, n)["sector"])
        out.append(f"\ndevelopment {light}, mixed skies, lag 30: predictors by sector MAE over all leads: "
                   + ", ".join(f"{n} {summary(d, n)['sector']:.2f}" for n in ranking))
        for base in ("still", ranking[0]):
            per_lead = fit_weights(d, base)
            curve = fit_curve(d, base)
            fitted[(light, base)] = curve
            out.append(f"  map weight per lead for {base}: " + ", ".join(f"+{k}: {v:.2f}" for k, v in per_lead.items())
                       + f"; linear curve on slot age: 1 until {curve[0]} min, 0 from {curve[1]} min")
        fitted[(light, "best")] = ranking[0]
    for light in ("day", "night"):
        best = fitted.get((light, "best"), "mask")
        weights = {b: fitted[(light, b)] for b in ("still", best) if (light, b) in fitted}
        motion = ["mask", "agree", "agreex0.75", "layers"] + (["ir", "irx0.75"] if not args.no_ir else [])
        show = ["uniform", "still"] + motion + ([best] if best not in motion else []) + ["blend:still"] + \
            ([f"blend:{best}"] if best != "still" else [])
        for lag in LAGS:
            for subset, label in ((lambda r: True, "all"), (mixed, "mixed skies")):
                h = [r for r in hold if r["light"] == light and r["lag"] == lag and subset(r)]
                if not h:
                    continue
                out.append("")
                out.append(table(h, show, f"holdout, {light}, newest slot T-{lag}, {label}: sector MAE (pp)", weights))
                out.append("")
                out.append(table(h, show, f"holdout, {light}, newest slot T-{lag}, {label}: dome MAE (pp)", weights, "dome"))
                if lag == 30 and label == "mixed skies":
                    out.append("")
                    out.append(pixel_table(h, [n for n in show if not n.startswith("blend")],
                                           f"holdout, {light}, T-30, mixed skies: pixels within 30 km"))
    # Measured motion: how often each source gave one, and agreement between them.
    have = {k: sum(1 for r in rows if r["lead"] == 0 and r["motion"].get(k)) for k in ("mask", "agree", "pair1", "ir", "agree_low", "agree_mid", "agree_high")}
    base = sum(1 for r in rows if r["lead"] == 0)
    out.append(f"\nmotion measured (of {base} place-times x lags): " + ", ".join(f"{k} {v}" for k, v in have.items()))
    gaps = [math.hypot(r["motion"]["mask"][0] - r["motion"]["ir"][0], r["motion"]["mask"][1] - r["motion"]["ir"][1])
            for r in rows if r["lead"] == 0 and r["motion"].get("mask") and r["motion"].get("ir")]
    if gaps:
        out.append(f"mask vs IR motion difference: median {np.median(gaps):.0f} km/h, 75th pct {np.percentile(gaps, 75):.0f} km/h")
    speeds = {k: [math.hypot(*r["motion"][k]) for r in rows if r["lead"] == 0 and r["motion"].get(k)] for k in ("mask", "agree", "ir", "agree_low", "agree_mid", "agree_high", "mask_low", "mask_mid")}
    out.append("median speed: " + ", ".join(f"{k} {np.median(v):.0f} km/h" for k, v in speeds.items() if v))
    text = "\n".join(out)
    print(text)
    (DATA / "sky_map_summary.md").write_text(text + "\n")
    print(f"\n{DATA / 'sky_map_summary.md'}  ({clock.time() - started:.0f} s)")


# ---------------------------------------------------------------- the worked example

COMPASS = "N NE E SE S SW W NW".split()


def example(args):
    """Shadmot Mehola, 29 Nov 2026: newest slots 14:15 and 14:30 UTC, target 15:00 UTC."""
    site = Site("shadmot-mehola", *SITES["shadmot-mehola"])
    target_t = datetime(2026, 11, 29, 15, 0)
    jobs = [("msg_fes:clm", target_t - timedelta(minutes=m), PIXEL_M) for m in range(0, 91, 15)]
    jobs += [("mtg_fd:ir105_hrfi", x, IR_PIXEL_M) for s in (datetime(2026, 11, 29, 14, 15), datetime(2026, 11, 29, 14, 30))
             for x in ir_slots(s)]
    jobs += [("msg_fes:cth", target_t - timedelta(minutes=m), PIXEL_M) for m in (30, 45, 60, 75)]
    fetch_all(jobs)
    tc, tv = read_mask(target_t)
    actual = tc[site.tj, site.ti].astype(float)
    avalid = tv[site.tj, site.ti]
    act, act_rings = cells_of(site, actual, avalid)
    lines = []
    for s in (datetime(2026, 11, 29, 14, 15), datetime(2026, 11, 29, 14, 30)):
        cloud, valid = read_mask(s)
        uniform = cloud[site.tj, site.ti][site.mid].mean()
        moved = motions(site, s, True)
        age = int((target_t - s).seconds / 60)
        lines.append(f"\nnewest slot {stamp(s)} UTC, target {stamp(target_t)} UTC ({age} min); motion km/h (east, north): "
                     + ", ".join(f"{k} {None if v is None else (round(v[0] * 60), round(v[1] * 60))}" for k, v in moved.items()))
        preds = {"uniform": np.full_like(actual, uniform), "still": sample_map(site, cloud, valid, 0, 0, age, uniform)}
        for k in ("mask", "agree", "ir"):
            if moved.get(k):
                preds[k] = sample_map(site, cloud, valid, *moved[k], age, uniform)
        if read_cth(s) is not None:
            preds["layers"] = layered_map(site, cloud, valid, read_cth(s), moved, "agree", 1.0, age, uniform)
        lines.append("| Ring | Source | " + " | ".join(COMPASS) + " | Sector MAE |")
        lines.append("|---|---|" + "---:|" * 9)
        for ring, (d1, d2) in enumerate(RINGS):
            sl = slice(ring * 8, ring * 8 + 8)
            lines.append(f"| {d1}-{d2} km | seen 15:00 | " + " | ".join(f"{v:.0f}" for v in act[sl]) + " | |")
            for name, p in preds.items():
                cells, _ = cells_of(site, p, avalid)
                lines.append(f"| | {name} | " + " | ".join(f"{v:.0f}" for v in cells[sl]) +
                             f" | {np.nanmean(np.abs(cells[sl] - act[sl])):.1f} |")
        doms = {name: dome(cells_of(site, p, avalid)[1]) for name, p in preds.items()}
        lines.append(f"dome cover: seen {dome(act_rings):.0f} %, " + ", ".join(f"{k} {v:.0f} %" for k, v in doms.items()))
    text = "\n".join(lines)
    print(text)
    (DATA / "sky_map_example.md").write_text(text + "\n")


# ---------------------------------------------------------------- choosing winter days


def pick_days(args):
    days = [date(2025, 12, 1) + timedelta(days=k) for k in range(0, 121)]
    jobs = [("msg_fes:clm", datetime.combine(d, datetime.min.time()) + timedelta(hours=10), PIXEL_M) for d in days]
    fetch_all(jobs)
    for _, t, _ in jobs:
        m = read_mask(t)
        if m:
            cover = 100 * m[0].sum() / m[1].sum()
            print(stamp(t)[:10], f"{cover:5.1f}", "mixed" if 10 <= cover <= 90 else "")


def fetch_cmd(args):
    days = [d for g in args.groups for d in GROUPS[g]]
    jobs = jobs_for(days, not args.no_ir)
    print(f"{len(jobs)} frames to check")
    fetch_all(jobs)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("command", choices=["pick-days", "fetch", "score", "example"])
    parser.add_argument("--groups", nargs="+", choices=list(GROUPS), default=list(GROUPS))
    parser.add_argument("--no-ir", action="store_true", help="skip MTG IR (motion from the masks only)")
    args = parser.parse_args()
    DATA.mkdir(parents=True, exist_ok=True)
    {"pick-days": pick_days, "fetch": fetch_cmd, "score": score, "example": example}[args.command](args)


if __name__ == "__main__":
    main()

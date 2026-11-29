"""Ground height of each IMS forecast point (city forecast and INCA), for the app's IMS blend height cut.

    python3 research/verification/ims_point_heights.py [log entry .json.gz]

Reads the points from a forecast-log entry (default: the newest in data/forecast_log) and writes
worker/src/imsHeights.ts from the terrain tiles terrain_features.py uses (~130 m pixels). The points' positions are
public (the IMS XML files); the table holds only ids and heights.
"""
import gzip
import json
import sys
from pathlib import Path

import pandas as pd

import scorecard_log as s

src = Path(sys.argv[1]) if len(sys.argv) > 1 else sorted(s.LOG.glob("log_*.json.gz"))[-1]
e = json.loads(gzip.decompress(src.read_bytes()))
pts = pd.DataFrame([{"id": p["id"], "lat": p["lat"], "lon": p["lon"]}
                    for part in ("cities", "inca") for p in (e.get(part) or {}).get("points", [])])
pts = s.elevations(pts)
lines = [f"  {json.dumps(r.id, ensure_ascii=False)}: {round(r.z)}," for r in pts.sort_values("id").itertuples()]
out = s.ROOT / "worker" / "src" / "imsHeights.ts"
out.write_text("/**\n * Ground height (m) of each IMS forecast point, by the id forecastLog.ts gives it. Made by\n"
               " * research/verification/ims_point_heights.py from terrain tiles; the app gives a point missing here no temperature weight.\n */\n"
               "export const IMS_HEIGHTS: Record<string, number> = {\n" + "\n".join(lines) + "\n}\n")
print(f"{len(pts)} points -> {out}")

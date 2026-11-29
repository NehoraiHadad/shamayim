"""First estimate of the IMS blend weights on the forecast log (docs/plans/ims-blend.md).

    python3 research/verification/ims_blend_weight.py [log dir]

For each variable, IMS source and lead: the weight w of (1 - w) * app + w * IMS chosen on the first half of the logged
issue days, scored on the second half, and the weight best on all of it. The app ships about half the best weights
(src/domain/correction/imsBlend.ts IMS_SHARE); the monthly run (monthly_log_scorecard.sh) writes this report next to
the scorecard so they can be moved. Needs the log and the IMS hours of its
stations (data/processed/ims_hourly/, see monthly_log_scorecard.sh).
"""
import sys
import numpy as np, pandas as pd, scorecard_log as s
from pathlib import Path
files = sorted(Path(sys.argv[1] if len(sys.argv) > 1 else s.LOG).glob('log_*.json.gz'))
st = s.stations(); model, ims = [], []
for e in s.read_log(files):
    pts = {p['id']: (p['lat'], p['lon']) for part in ('cities', 'inca') for p in (e.get(part) or {}).get('points', [])}
    m = s.match(pts, st, 3.0); model += s.model_rows(e, m); ims += s.ims_rows(e, m)
df = pd.DataFrame(model).drop_duplicates(['issued', 'time', 'station_id'])
obs = pd.concat([pd.read_parquet(f, columns=['time','station_id','td','rh','ws_at_hour']) for f in (s.HERE / 'data' / 'processed' / 'ims_hourly').glob('*.parquet')])
obs['time'] = pd.to_datetime(obs.time, utc=True)
df = s.app_values(df.merge(obs, on=['time', 'station_id']))
ims = pd.DataFrame(ims).drop_duplicates(['source','issued','time','station_id'])
W = np.round(np.arange(0, 1.01, 0.1), 1)
for src in ('IMS INCA', 'IMS city forecast'):
    for var, a, o, k in (('temperature','app_t','td',1), ('humidity','app_rh','rh',1), ('wind','app_ws','ws_at_hour',3.6)):
        line = []
        for day in (0, 1, 2):
            x = df[df.day == day].merge(ims[(ims.source == src) & (ims.day == day)][['issued','time','station_id',var]], on=['issued','time','station_id']).dropna(subset=[a, o, var])
            ob = x[o].to_numpy(float) * k
            # split by issue day halves so the weight is chosen on one half and scored on the other
            d = x.issued.dt.date.to_numpy(); first = d <= np.sort(np.unique(d))[len(np.unique(d)) // 2 - 1]
            mae = lambda w, m: float(np.abs((1 - w) * x[a].to_numpy(float)[m] + w * x[var].to_numpy(float)[m] - ob[m]).mean())
            best = min(W, key=lambda w: mae(w, first))
            line.append(f"d{day}: n={len(x)} best w on 1st half={best} -> 2nd half app {mae(0, ~first):.2f}, blend {mae(best, ~first):.2f}, all-data best w={min(W, key=lambda w: mae(w, np.ones(len(x), bool)))}")
        print(src, var, ' | '.join(line))

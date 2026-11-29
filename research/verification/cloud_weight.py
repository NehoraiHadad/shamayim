"""Cloud blend weight by lead and by day/night: chosen on 2026, scored on 2024-2025 (MSG mask, scorecard_cloud.py data).

    python3 research/verification/cloud_weight.py
The app uses ICON 0.4 at every lead (CLOUD_ICON_WEIGHT). Writes results/cloud_weight.json.
"""
import json

import numpy as np

import scorecard_cloud as scc

W = np.round(np.arange(0, 1.01, 0.1), 1)


def main():
    df = scc.load()
    fit, test = df[df.time >= "2026-01-01"], df[df.time < "2026-01-01"]
    out = {}
    for lead, col in scc.LEADS.items():
        row = {}
        for part, sel in (("all", lambda d: np.ones(len(d), bool)), ("day", lambda d: d.time.dt.hour.to_numpy() < 15),
                          ("night", lambda d: d.time.dt.hour.to_numpy() >= 15)):
            def mae(d, w):
                i, e = d[f"{col}_icon_seamless"].to_numpy(), d[f"{col}_ecmwf_ifs025"].to_numpy()
                m = sel(d) & ~np.isnan(i) & ~np.isnan(e)
                return float(np.abs(w * i[m] + (1 - w) * e[m] - d.cover.to_numpy()[m]).mean()), int(m.sum())
            best = min(W, key=lambda w: mae(fit, w)[0])
            row[part] = {"chosen_on_2026": float(best), "test_mae_chosen": round(mae(test, best)[0], 2),
                         "test_mae_app_0.4": round(mae(test, 0.4)[0], 2), "test_n": mae(test, 0.4)[1],
                         "test_best_possible": float(min(W, key=lambda w: mae(test, w)[0]))}
        out[lead] = row
        print(lead, row)
    json.dump(out, open(scc.OUT / "cloud_weight.json", "w"), indent=1)


if __name__ == "__main__":
    main()

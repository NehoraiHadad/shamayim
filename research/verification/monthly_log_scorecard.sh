#!/usr/bin/env bash
# The monthly scorecard on the Worker's forecast log, end to end, for a machine that has both repositories:
#   research/verification/monthly_log_scorecard.sh <shamayim-data checkout> [YYYY-MM ...]
# Copies the log out of Workers KV into <data>/forecast_log (kept there for good), fetches the IMS hours of the stations
# it can be scored at, scores the months (default: last month and this month so far) into <data>/scorecard_log, and
# exits 3 when a number got worse than the held-out scorecard by more than the alarm margin.
# Needs IMS_TOKEN and a Cloudflare token with Workers KV read (CLOUDFLARE_API_TOKEN, or a proxy that injects it).
# Committing the results is left to the caller.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
data="$(cd "$1" && pwd)"; shift
months=("$@")
if [ ${#months[@]} -eq 0 ]; then
  months=("$(date -u -d "$(date -u +%Y-%m-01) -1 day" +%Y-%m)" "$(date -u +%Y-%m)")
fi
cd "$here"
python3 fetch_forecast_log.py --out "$data/forecast_log"
ids="$(python3 scorecard_log.py --log "$data/forecast_log" --list-stations)"
first="${months[0]:0:4}"
IMS_TOKEN="${IMS_TOKEN:?IMS_TOKEN is not set}" python3 ims_fetch.py --stations $ids --channels TD RH WS WSmax Rain \
  --from-year "$first" --refresh-current
python3 ims_hourly.py --stations $ids
git -C "$here" checkout -- stations.csv 2>/dev/null || true
alarm=0
for m in "${months[@]}"; do
  out="$(python3 scorecard_log.py --log "$data/forecast_log" --month "$m" --obs data/processed/ims_hourly \
    --out "$data/scorecard_log" 2>&1)" || { echo "$out"; continue; }  # nothing to score yet is not fatal
  echo "$out"
  grep -q "alarms: \[" <<<"$out" && alarm=3
done
# The IMS blend's weights, re-estimated on the whole log (chosen on the first half of the issue days, scored on the
# second): the shipped ones (src/domain/correction/imsBlend.ts IMS_SHARE) move only when this agrees for a month.
python3 ims_blend_weight.py "$data/forecast_log" > "$data/scorecard_log/ims_weights.txt" || true
exit $alarm

"""Copy the Worker's forecast log (Workers KV, keys log:<UTC hour>, gzipped JSON) to data/forecast_log/*.json.gz.

    CLOUDFLARE_API_TOKEN=... python3 research/verification/fetch_forecast_log.py [--out DIR]

The same as fetch_forecast_log.sh, through Cloudflare's REST API instead of wrangler, so it runs where wrangler cannot
log in. The token needs "Workers KV Storage: Read". The account is the token's own (or CLOUDFLARE_ACCOUNT_ID); the
namespace is the LIVE binding in worker/wrangler.toml. Entries already copied are skipped. KV keeps them 13 months.
"""
from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen

HERE = Path(__file__).parent
API = "https://api.cloudflare.com/client/v4"


def get(url, token):
    return urlopen(Request(url, headers={"Authorization": f"Bearer {token}"}), timeout=60).read()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", type=Path, default=HERE / "data" / "forecast_log")
    args = ap.parse_args()
    token = os.environ.get("CLOUDFLARE_API_TOKEN", "proxy-injected")  # a proxy that injects the token overwrites it
    toml = (HERE.parent.parent / "worker" / "wrangler.toml").read_text()
    namespace = re.search(r'binding = "LIVE"\s*\nid = "([0-9a-f]+)"', toml).group(1)
    account = os.environ.get("CLOUDFLARE_ACCOUNT_ID") or json.loads(get(f"{API}/accounts", token))["result"][0]["id"]
    base = f"{API}/accounts/{account}/storage/kv/namespaces/{namespace}"
    keys, cursor = [], ""
    while True:
        q = {"prefix": "log:", "limit": 1000, **({"cursor": cursor} if cursor else {})}
        page = json.loads(get(f"{base}/keys?{urlencode(q)}", token))
        keys += [k["name"] for k in page["result"]]
        cursor = page.get("result_info", {}).get("cursor") or ""
        if not cursor:
            break
    args.out.mkdir(parents=True, exist_ok=True)
    new = 0
    for key in keys:
        path = args.out / f"{key.replace(':', '_')}.json.gz"
        if path.exists() and path.stat().st_size:
            continue
        body = get(f"{base}/values/{quote(key, safe='')}", token)
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(body)
        tmp.rename(path)
        new += 1
    print(f"{len(keys)} log entries in KV, {new} new -> {args.out}")


if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Post-deploy smoke gate: prove the NEW build is what live serves.

Dec 14 cream-shell incident: local build was white/purple while live
kept serving the old cream shell, and nothing checked the served
build marker. This script fails unless:
  - GET / contains the expected be-brand-build marker
  - GET /sw.js contains be-brand-shell-v2 and no Dashboard- chunk
  - GET /sw.js and / send Cache-Control: no-cache/no-store
  - API /health is 200 ok

Usage:
  python3 scripts/live_smoke.py \
    --frontend https://be-brand-production.up.railway.app \
    --api https://be-brand-api-production.up.railway.app \
    --marker purple-identity-v2
Exit 0 = pass, 1 = fail (prints every failed check).
"""
import argparse
import json
import sys
import urllib.request


def fetch(url: str) -> tuple[int, dict, str]:
    req = urllib.request.Request(url, headers={"Cache-Control": "no-cache"})
    try:
        with urllib.request.urlopen(req, timeout=20) as res:
            return res.status, dict(res.headers), res.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as exc:
        return exc.code, dict(exc.headers), exc.read().decode("utf-8", "replace")


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--frontend", required=True)
    parser.add_argument("--api", required=True)
    parser.add_argument("--marker", default="purple-identity-v2")
    args = parser.parse_args()
    frontend = args.frontend.rstrip("/")
    api = args.api.rstrip("/")
    failures: list[str] = []

    status, headers, body = fetch(frontend + "/")
    if status != 200:
        failures.append(f"frontend / status {status}")
    if args.marker not in body:
        failures.append(f"frontend / missing build marker {args.marker!r} (old build serving?)")
    cache = headers.get("Cache-Control", "")
    if "no-cache" not in cache and "no-store" not in cache:
        failures.append(f"frontend / Cache-Control={cache!r} (shell may be heuristically cached)")

    status, headers, body = fetch(frontend + "/sw.js")
    if status != 200:
        failures.append(f"sw.js status {status}")
    if "be-brand-shell-v2" not in body:
        failures.append("sw.js missing be-brand-shell-v2 (old service worker serving)")
    if "Dashboard-" in body:
        failures.append("sw.js still precaches deleted Dashboard chunk (old build)")
    cache = headers.get("Cache-Control", "")
    if "no-cache" not in cache and "no-store" not in cache:
        failures.append(f"sw.js Cache-Control={cache!r} (SW update may be delayed up to 24h)")

    status, _headers, body = fetch(api + "/health")
    if status != 200:
        failures.append(f"api /health status {status}")
    else:
        try:
            if json.loads(body).get("status") != "ok":
                failures.append(f"api /health body {body[:120]!r}")
        except json.JSONDecodeError:
            failures.append(f"api /health not JSON: {body[:120]!r}")

    if failures:
        print("LIVE SMOKE FAIL")
        for failure in failures:
            print(" -", failure)
        return 1
    print("LIVE SMOKE PASS")
    return 0


if __name__ == "__main__":
    sys.exit(main())

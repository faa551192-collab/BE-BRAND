#!/usr/bin/env python3
"""Pilot go/no-go checker — booleans only, never prints a secret value.

Run it against the environment you are about to pilot on (e.g. with
the Railway variables exported locally, or `--health-url` pointing
at the live API). It answers one question: are the pilot blockers
that code can see actually closed?

    python3 scripts/pilot_check.py
    python3 scripts/pilot_check.py --health-url https://<api>/health

Exit 0 = every BLOCKER check passed (warnings may remain).
Exit 1 = at least one blocker open. Exit 2 = bad usage.

What it cannot see (owner dashboard steps, see PILOT_READINESS.md):
Railway native backups enabled, Sentry project exists, worker
service running, demo accounts removed/rotated, consent text
legal review. Those stay manual checklist items on purpose.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.request

DEV_JWT = "dev-only-insecure-secret-change-me-in-production"


def _set(env: dict, name: str) -> bool:
    return bool((env.get(name) or "").strip())


def evaluate(env: dict, health: dict | None = None) -> list[dict]:
    """Pure: env mapping (+ optional /health body) -> check rows."""
    rows: list[dict] = []

    def add(name: str, ok: bool, level: str, hint: str) -> None:
        rows.append({"name": name, "ok": ok, "level": level, "hint": hint})

    prod = (env.get("APP_ENVIRONMENT") or "").strip().lower() == "production"
    add("APP_ENVIRONMENT=production", prod, "blocker",
        "set APP_ENVIRONMENT=production on API + worker")
    jwt = (env.get("JWT_SECRET_KEY") or "").strip()
    add("JWT_SECRET_KEY is a real secret", bool(jwt) and jwt != DEV_JWT
        and len(jwt) >= 32, "blocker", "set a long random JWT_SECRET_KEY")
    add("DATABASE_URL set", _set(env, "DATABASE_URL"), "blocker",
        "Railway Postgres reference variable")
    add("SENTRY_DSN set", _set(env, "SENTRY_DSN"), "blocker",
        "docs/MONITORING.md owner steps (free Sentry project)")
    add("REDIS_URL set (worker + shared rate limits)",
        _set(env, "REDIS_URL"), "blocker",
        "docs/RAILWAY_WORKER_REDIS.md owner steps")
    add("RATE_LIMIT_BACKEND=redis",
        (env.get("RATE_LIMIT_BACKEND") or "").strip().lower() == "redis",
        "warning", "honest mode once Redis exists; auto also works")
    add("BACKUP_AGE_RECIPIENT set (encrypted off-host dumps)",
        (env.get("BACKUP_AGE_RECIPIENT") or "").strip().startswith("age1"),
        "warning",
        "backend/scripts/backup_age_key.py; private key stays off-host")
    add("CORS_ALLOW_ORIGINS explicit (never *)",
        _set(env, "CORS_ALLOW_ORIGINS")
        and "*" not in (env.get("CORS_ALLOW_ORIGINS") or ""),
        "blocker", "list the frontend origin explicitly")
    add("TRUST_PROXY_HEADERS=true behind Railway edge",
        (env.get("TRUST_PROXY_HEADERS") or "").strip().lower() == "true",
        "warning", "else per-IP lockout shares one bucket")
    add("DEBUG off", (env.get("DEBUG") or "false").strip().lower() != "true",
        "blocker", "DEBUG must never be true in production")
    add("MESSAGING_ALLOW_LOG_ONLY off",
        (env.get("MESSAGING_ALLOW_LOG_ONLY") or "false").strip().lower()
        != "true", "blocker", "log-only messaging is dev-only")
    add("PAYMENTS_ALLOW_LOG_ONLY off",
        (env.get("PAYMENTS_ALLOW_LOG_ONLY") or "false").strip().lower()
        != "true", "blocker", "fake checkout must never run in prod")
    add("VIDEO_UPLOAD_ENABLED off (Drive/YouTube links only)",
        (env.get("VIDEO_UPLOAD_ENABLED") or "false").strip().lower()
        != "true", "warning", "owner decision Dec 13: upload disabled")
    add("CARD_PAYMENTS_ENABLED off (Vodafone Cash/InstaPay only)",
        (env.get("CARD_PAYMENTS_ENABLED") or "false").strip().lower()
        != "true", "warning", "owner decision: no card/Paymob yet")
    add("PLATFORM_VODAFONE_CASH_NUMBER set (subscription claims)",
        _set(env, "PLATFORM_VODAFONE_CASH_NUMBER"), "warning",
        "code default is the owner-approved number; env overrides")
    add("PLATFORM_INSTAPAY_HANDLE/LINK set (optional second rail)",
        _set(env, "PLATFORM_INSTAPAY_HANDLE")
        or _set(env, "PLATFORM_INSTAPAY_LINK"), "warning",
        "owner decision pending: Vodafone only vs +InstaPay")
    add("WHATSAPP_ADDON_PRICE_PIASTERS set (automation activation)",
        (env.get("WHATSAPP_ADDON_PRICE_PIASTERS") or "0").strip()
        not in ("", "0"), "warning",
        "included Gold/Platinum messages need paid activation")
    add("SENTRY_ENVIRONMENT=production",
        (env.get("SENTRY_ENVIRONMENT") or "").strip().lower()
        == "production", "warning",
        "so Sentry separates prod errors from dev")
    if health is not None:
        integrations = health.get("integrations") or {}
        add("/health reports sentry=true",
            integrations.get("sentry") is True, "blocker",
            "DSN landed on the wrong service or deploy is old")
        add("/health environment=production",
            health.get("environment") == "production", "blocker",
            "APP_ENVIRONMENT not production on the live API")
    return rows


def fetch_health(url: str) -> dict:
    with urllib.request.urlopen(url, timeout=10) as resp:  # noqa: S310
        return json.loads(resp.read().decode("utf-8"))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--health-url", help="live API /health URL")
    args = parser.parse_args(argv)
    health = None
    if args.health_url:
        try:
            health = fetch_health(args.health_url)
        except Exception as exc:  # honest failure, no internals
            print(f"FAIL  /health unreachable ({type(exc).__name__})")
            return 1
    rows = evaluate(dict(os.environ), health)
    blockers = 0
    for row in rows:
        mark = "OK  " if row["ok"] else ("FAIL" if row["level"] == "blocker" else "WARN")
        if not row["ok"] and row["level"] == "blocker":
            blockers += 1
        suffix = "" if row["ok"] else f"  -> {row['hint']}"
        print(f"{mark}  {row['name']}{suffix}")
    print(f"\n{'GO' if blockers == 0 else 'NO-GO'}: "
          f"{sum(r['ok'] for r in rows)}/{len(rows)} checks pass, "
          f"{blockers} blocker(s) open. Manual dashboard items "
          f"(backups/worker/demo accounts) are in "
          f"docs/PILOT_BLOCKERS_CHECKLIST.md.")
    return 0 if blockers == 0 else 1


if __name__ == "__main__":
    sys.exit(main())

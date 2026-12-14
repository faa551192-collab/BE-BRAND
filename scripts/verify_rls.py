#!/usr/bin/env python3
"""Verify Row-Level Security actually protects tenant data.

RLS only works if ALL of these hold at once; any one missing silently
turns it off for the app's connection:

1. The role the app connects as is NOT a superuser and does NOT have
   BYPASSRLS (either one ignores every policy, even with FORCE).
2. No other login role quietly has superuser / BYPASSRLS, except
   known DB-admin roles you name with --allow-role (e.g. postgres).
3. Every tenant table (has organization_id, plus organizations
   itself) has RLS ENABLED and FORCED (FORCE matters because the app
   connects as the table owner, and owners bypass plain RLS).
4. Every tenant table has at least one policy, and no policy is
   trivially true (USING (true) = no isolation at all).

Run it with the APP's DATABASE_URL (the same one the API uses), e.g.
on Railway or locally against a migrated database:

    DATABASE_URL=postgresql://... python3 scripts/verify_rls.py
    python3 scripts/verify_rls.py --allow-role postgres --json

Needs asyncpg (already a backend dependency — run with
backend/venv/bin/python if your system python lacks it). The DSN is
read from the environment / flag and is NEVER printed.

Exit 0 = every blocker passed. Exit 1 = a blocker failed (RLS is
not protecting you). Exit 2 = could not connect / bad usage.
"""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys

# Tables that carry organization_id but are PLATFORM-level by design
# (documented in backend/app/models.py): trial_applications is the
# public free-month application queue (organization_id set only on
# approval; read by SUPER_ADMIN / status-token holder), and
# whatsapp_otp_codes belongs to a user account + phone
# (organization_id only records which org's WhatsApp sends the code;
# the code itself is stored as HMAC only). They are exempt from the
# RLS checks but are always REPORTED below — never silently skipped.
# Pass --exempt-table to add more, with a reason in your runbook.
DEFAULT_EXEMPT_TABLES = {"trial_applications", "whatsapp_otp_codes"}


def evaluate(
    current_role: dict,
    privileged_roles: list[dict],
    tenant_tables: list[dict],
    allow_roles: set[str] | None = None,
    exempt_tables: set[str] | None = None,
) -> list[dict]:
    """Pure: fetched catalog rows -> check rows. No DB, no secrets.

    current_role: {rolname, rolsuper, rolbypassrls}
    privileged_roles: login roles with rolsuper or rolbypassrls,
        same shape (may include the current role).
    tenant_tables: [{tablename, rowsecurity, forcerowsecurity,
        policies: [{policyname, qual, with_check}]}]
    allow_roles: known DB-admin role names exempt from check 2
        (never exempts the CURRENT role — the app must not run as
        a privileged role even if that role is a known admin).
    """
    allow = allow_roles or set()
    exempt = DEFAULT_EXEMPT_TABLES | (exempt_tables or set())
    rows: list[dict] = []

    def add(name: str, ok: bool, level: str, hint: str) -> None:
        rows.append({"name": name, "ok": ok, "level": level, "hint": hint})

    name = current_role.get("rolname") or "?"
    add(
        f"app role '{name}' is not a superuser",
        not current_role.get("rolsuper"),
        "blocker",
        "superusers bypass RLS even with FORCE — connect the app as "
        "a plain role (NOSUPERUSER)",
    )
    add(
        f"app role '{name}' does not have BYPASSRLS",
        not current_role.get("rolbypassrls"),
        "blocker",
        "BYPASSRLS ignores every policy — ALTER ROLE ... NOBYPASSRLS, "
        "or connect as a different role",
    )

    others = [
        r for r in privileged_roles
        if r.get("rolname") != name and r.get("rolname") not in allow
    ]
    add(
        "no other login role has superuser/BYPASSRLS "
        f"(allowlisted: {', '.join(sorted(allow)) or 'none'})",
        not others,
        "blocker",
        "privileged login roles found: "
        + (", ".join(
            f"{r.get('rolname')}"
            f"({'superuser' if r.get('rolsuper') else ''}"
            f"{'+' if r.get('rolsuper') and r.get('rolbypassrls') else ''}"
            f"{'BYPASSRLS' if r.get('rolbypassrls') else ''})"
            for r in others
        ) or "none")
        + " — revoke the privilege, or --allow-role it if it is a "
        "known DB-admin role the app never connects as",
    )

    exempt_found = sorted(
        t["tablename"] for t in tenant_tables
        if t["tablename"] in exempt)
    tenant_tables = [
        t for t in tenant_tables if t["tablename"] not in exempt]
    add(
        "platform-level tables exempt from RLS (reported, not "
        f"skipped): {', '.join(exempt_found) or 'none'}",
        True,
        "warning",
        "see DEFAULT_EXEMPT_TABLES in this script for the reasons",
    )
    add(
        f"tenant tables found ({len(tenant_tables)})",
        len(tenant_tables) > 0,
        "blocker",
        "no table with organization_id in schema public — wrong "
        "database, or migrations have not run",
    )
    if tenant_tables:
        not_enabled = [t["tablename"] for t in tenant_tables
                       if not t.get("rowsecurity")]
        add(
            "RLS enabled on every tenant table",
            not not_enabled,
            "blocker",
            "not enabled: " + (", ".join(not_enabled) or "none"),
        )
        not_forced = [t["tablename"] for t in tenant_tables
                      if not t.get("forcerowsecurity")]
        add(
            "RLS FORCED on every tenant table (owner must not bypass)",
            not not_forced,
            "blocker",
            "not forced: " + (", ".join(not_forced) or "none"),
        )
        no_policy = [t["tablename"] for t in tenant_tables
                     if not t.get("policies")]
        add(
            "every tenant table has at least one policy",
            not no_policy,
            "blocker",
            "no policy (fail-closed but unusable / or RLS off): "
            + (", ".join(no_policy) or "none"),
        )
        trivial = [
            f"{t['tablename']}.{p.get('policyname')}"
            for t in tenant_tables
            for p in t.get("policies") or []
            if (p.get("qual") or "").strip().lower() in ("true", "(true)")
            or (p.get("with_check") or "").strip().lower()
            in ("true", "(true)")
        ]
        add(
            "no policy is trivially true (USING/WITH CHECK (true))",
            not trivial,
            "blocker",
            "open policies: " + (", ".join(trivial) or "none"),
        )
        no_context = [
            t["tablename"] for t in tenant_tables
            if t.get("policies") and not any(
                marker in (p.get("qual") or "")
                or marker in (p.get("with_check") or "")
                for p in t["policies"]
                # This app's policies call app_org_id()/app_user_id()
                # helpers (which read current_setting); accept both.
                for marker in ("current_setting", "app_org_id()",
                               "app_user_id()")
            )
        ]
        add(
            "policies read the app RLS context "
        "(current_setting / app_org_id())",
            not no_context,
            "warning",
            "no RLS-context reference in policy for: "
            + (", ".join(no_context) or "none")
            + " — fine only if the policy calls a helper function "
            "that does",
        )
    return rows


_CURRENT_ROLE_SQL = """
SELECT rolname, rolsuper, rolbypassrls
FROM pg_roles WHERE rolname = current_user
"""

_PRIVILEGED_SQL = """
SELECT rolname, rolsuper, rolbypassrls
FROM pg_roles
WHERE rolcanlogin AND (rolsuper OR rolbypassrls)
ORDER BY rolname
"""

_TENANT_TABLES_SQL = """
SELECT c.relname AS tablename,
       c.relrowsecurity AS rowsecurity,
       c.relforcerowsecurity AS forcerowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
  AND (
    c.relname = 'organizations'
    OR EXISTS (
      -- pg_attribute, NOT information_schema: the latter hides
      -- columns the connecting role has no privilege on, which
      -- would silently shrink this check to near-nothing for a
      -- least-privilege app role (found by running this script).
      SELECT 1 FROM pg_attribute a
      WHERE a.attrelid = c.oid
        AND a.attname = 'organization_id'
        AND NOT a.attisdropped
    )
  )
ORDER BY c.relname
"""

_POLICIES_SQL = """
SELECT tablename, policyname, qual, with_check
FROM pg_policies WHERE schemaname = 'public'
"""


async def fetch(dsn: str):
    import asyncpg

    conn = await asyncpg.connect(dsn)
    try:
        current = dict(await conn.fetchrow(_CURRENT_ROLE_SQL))
        privileged = [dict(r) for r in await conn.fetch(_PRIVILEGED_SQL)]
        tables = [dict(r) for r in await conn.fetch(_TENANT_TABLES_SQL)]
        policies: dict[str, list[dict]] = {}
        for r in await conn.fetch(_POLICIES_SQL):
            policies.setdefault(r["tablename"], []).append(dict(r))
        for t in tables:
            t["policies"] = policies.get(t["tablename"], [])
        return current, privileged, tables
    finally:
        await conn.close()


def _normalize_dsn(raw: str) -> str:
    # SQLAlchemy-style URLs (postgresql+asyncpg://) -> asyncpg DSN.
    return raw.replace("postgresql+asyncpg://", "postgresql://", 1)


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--database-url",
        default=os.environ.get("DATABASE_URL", ""),
        help="app DATABASE_URL (default: $DATABASE_URL; never printed)",
    )
    parser.add_argument(
        "--allow-role", action="append", default=[],
        help="known DB-admin login role exempt from the "
        "other-privileged-roles check (repeatable; never exempts "
        "the connecting role)",
    )
    parser.add_argument(
        "--exempt-table", action="append", default=[],
        help="extra platform-level table exempt from RLS checks "
        "(repeatable; always reported in the output)",
    )
    parser.add_argument("--json", action="store_true",
                        help="machine-readable output")
    args = parser.parse_args(argv)
    if not args.database_url.strip():
        print("DATABASE_URL is not set (and no --database-url given).",
              file=sys.stderr)
        return 2
    try:
        current, privileged, tables = asyncio.run(
            fetch(_normalize_dsn(args.database_url.strip()))
        )
    except Exception as exc:  # never echo the DSN back
        print(f"could not verify RLS: {type(exc).__name__}: "
              f"{str(exc)[:200]}", file=sys.stderr)
        return 2
    rows = evaluate(current, privileged, tables,
                    set(args.allow_role), set(args.exempt_table))
    blockers = [r for r in rows if not r["ok"] and r["level"] == "blocker"]
    if args.json:
        print(json.dumps(
            {"ok": not blockers, "checks": rows}, indent=2))
    else:
        for r in rows:
            mark = "PASS" if r["ok"] else (
                "FAIL" if r["level"] == "blocker" else "WARN")
            print(f"[{mark}] {r['name']}")
            if not r["ok"]:
                print(f"       {r['hint']}")
        print("RLS VERIFIED" if not blockers
              else f"RLS NOT PROTECTING: {len(blockers)} blocker(s)")
    return 0 if not blockers else 1


if __name__ == "__main__":
    raise SystemExit(main())

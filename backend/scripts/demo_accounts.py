"""Demo-account cleanup preparation (pilot blocker).

Demo accounts (`*@bebrand.demo`, incl. a demo SUPER_ADMIN with a
known seed password) must be deleted or rotated before real
student data lands on the same deployment.

    python -m scripts.demo_accounts --check     # read-only, masked
    DEMO_CLEANUP_CONFIRM=yes python -m scripts.demo_accounts --disable

--check is the default and never writes. --disable only
DEACTIVATES demo accounts (is_active=false, super-admin flag
removed) — it never deletes rows, so the step is reversible by a
platform admin, and it refuses without the explicit confirm env.
Run it against the pilot database only, after a verified backup
(docs/PILOT_BLOCKERS_CHECKLIST.md). Output masks emails/phones.
"""

import argparse
import asyncio
import os
import sys

DEMO_EMAIL_SUFFIX = "@bebrand.demo"


def is_demo_email(email: str | None) -> bool:
    return bool(email) and email.strip().lower().endswith(
        DEMO_EMAIL_SUFFIX
    )


def mask_email(email: str | None) -> str:
    if not email:
        return "-"
    local, _, domain = email.partition("@")
    return f"{local[:2]}***@{domain}"


async def _run(disable: bool) -> int:
    from sqlalchemy import select

    from app.db import AsyncSessionLocal
    from app.models import User
    from app.rls import set_platform_context

    async with AsyncSessionLocal() as session:
        await set_platform_context(session)
        users = (
            await session.execute(select(User))
        ).scalars().all()
        demo = [u for u in users if is_demo_email(u.email)]
        for user in demo:
            print(
                f"{mask_email(user.email)} "
                f"super_admin={user.is_super_admin} "
                f"active={user.is_active}"
            )
        print(f"demo accounts: {len(demo)}")
        if not disable:
            print("check only — nothing changed")
            return 1 if any(
                u.is_active or u.is_super_admin for u in demo
            ) else 0
        if os.environ.get("DEMO_CLEANUP_CONFIRM") != "yes":
            print(
                "refusing: set DEMO_CLEANUP_CONFIRM=yes after a "
                "verified backup",
                file=sys.stderr,
            )
            return 2
        for user in demo:
            user.is_active = False
            user.is_super_admin = False
        await session.commit()
        print(f"disabled {len(demo)} demo account(s)")
        return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--check", action="store_true")
    group.add_argument("--disable", action="store_true")
    args = parser.parse_args(argv)
    return asyncio.run(_run(disable=args.disable))


if __name__ == "__main__":
    sys.exit(main())

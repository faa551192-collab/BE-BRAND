"""Pilot-blocker preparation: pilot_check rows + demo-account
cleanup helpers (read-only check, masked output)."""

import importlib.util
import pathlib

from scripts.demo_accounts import is_demo_email, mask_email

_SPEC = importlib.util.spec_from_file_location(
    "pilot_check",
    pathlib.Path(__file__).resolve().parents[2]
    / "scripts"
    / "pilot_check.py",
)
pilot_check = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(pilot_check)


def test_demo_email_detection_and_masking():
    assert is_demo_email("owner@bebrand.demo")
    assert is_demo_email(" Owner@BeBrand.Demo ")
    assert not is_demo_email("teacher@example.com")
    assert not is_demo_email(None)
    assert mask_email("owner@bebrand.demo") == "ow***@bebrand.demo"
    assert "owner" not in mask_email("owner@bebrand.demo")


def test_pilot_check_collection_and_addon_rows():
    rows = pilot_check.evaluate({})
    by_name = {r["name"]: r for r in rows}
    assert any("PLATFORM_INSTAPAY" in n for n in by_name)
    assert any("WHATSAPP_ADDON_PRICE" in n for n in by_name)
    assert any("SENTRY_ENVIRONMENT" in n for n in by_name)
    # Warnings, not blockers: collection/consent decisions are the
    # owner's to confirm; code defaults keep Vodafone working.
    for name, row in by_name.items():
        if "INSTAPAY" in name or "WHATSAPP_ADDON" in name:
            assert row["level"] == "warning"
    rows = pilot_check.evaluate(
        {
            "PLATFORM_INSTAPAY_HANDLE": "someone@instapay",
            "WHATSAPP_ADDON_PRICE_PIASTERS": "19900",
            "SENTRY_ENVIRONMENT": "production",
        }
    )
    by_name = {r["name"]: r for r in rows}
    assert all(
        r["ok"]
        for n, r in by_name.items()
        if "INSTAPAY" in n
        or "WHATSAPP_ADDON" in n
        or "SENTRY_ENVIRONMENT" in n
    )

"""scripts/verify_rls.py: pure catalog evaluation, incl. BYPASSRLS
and superuser detection. No DB needed (the live run is an ops step,
docs/PASSWORD_RECOVERY_AND_RLS.md)."""
import importlib.util
import pathlib

_PATH = (
    pathlib.Path(__file__).resolve().parents[2]
    / "scripts" / "verify_rls.py"
)
_spec = importlib.util.spec_from_file_location("verify_rls", _PATH)
verify_rls = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(verify_rls)

APP = {"rolname": "bebrand_app", "rolsuper": False, "rolbypassrls": False}
GOOD_TABLE = {
    "tablename": "students",
    "rowsecurity": True,
    "forcerowsecurity": True,
    "policies": [{
        "policyname": "students_tenant_isolation",
        "qual": "(organization_id = current_setting("
                "'app.current_org_id', true)::uuid)",
        "with_check": "(organization_id = current_setting("
                      "'app.current_org_id', true)::uuid)",
    }],
}


def _blockers(rows):
    return [r for r in rows if not r["ok"] and r["level"] == "blocker"]


def test_healthy_setup_passes():
    rows = verify_rls.evaluate(APP, [], [GOOD_TABLE])
    assert _blockers(rows) == [], rows


def test_app_role_superuser_is_blocker():
    rows = verify_rls.evaluate(
        {**APP, "rolsuper": True}, [], [GOOD_TABLE])
    assert any("superuser" in r["name"] for r in _blockers(rows))


def test_app_role_bypassrls_is_blocker():
    rows = verify_rls.evaluate(
        {**APP, "rolbypassrls": True}, [], [GOOD_TABLE])
    assert any("BYPASSRLS" in r["name"] for r in _blockers(rows))


def test_other_bypassrls_login_role_is_blocker_unless_allowlisted():
    rogue = {"rolname": "report_ro", "rolsuper": False,
             "rolbypassrls": True}
    rows = verify_rls.evaluate(APP, [rogue], [GOOD_TABLE])
    bad = _blockers(rows)
    assert len(bad) == 1 and "report_ro" in bad[0]["hint"]
    rows = verify_rls.evaluate(
        APP, [rogue], [GOOD_TABLE], allow_roles={"report_ro"})
    assert _blockers(rows) == []


def test_allowlist_never_exempts_the_app_role_itself():
    rows = verify_rls.evaluate(
        {**APP, "rolbypassrls": True},
        [{**APP, "rolbypassrls": True}],
        [GOOD_TABLE],
        allow_roles={"bebrand_app"},
    )
    assert _blockers(rows), "app role must fail even when allowlisted"


def test_missing_force_and_missing_policy_are_blockers():
    weak = {**GOOD_TABLE, "forcerowsecurity": False, "policies": []}
    rows = verify_rls.evaluate(APP, [], [weak])
    names = " ".join(r["name"] for r in _blockers(rows))
    assert "FORCED" in names and "policy" in names


def test_trivially_true_policy_is_blocker():
    open_table = {
        **GOOD_TABLE,
        "policies": [{"policyname": "open", "qual": "true",
                      "with_check": None}],
    }
    rows = verify_rls.evaluate(APP, [], [open_table])
    assert any("trivially" in r["name"] for r in _blockers(rows))


def test_no_tenant_tables_is_blocker():
    rows = verify_rls.evaluate(APP, [], [])
    assert any("tenant tables" in r["name"] for r in _blockers(rows))


def test_dsn_normalization_and_no_dsn_in_rows():
    assert verify_rls._normalize_dsn(
        "postgresql+asyncpg://u:p@h/db") == "postgresql://u:p@h/db"
    rows = verify_rls.evaluate(APP, [], [GOOD_TABLE])
    assert "u:p@h" not in repr(rows)


def test_platform_exempt_tables_reported_not_blocking():
    exempt = {
        "tablename": "whatsapp_otp_codes",
        "rowsecurity": False,
        "forcerowsecurity": False,
        "policies": [],
    }
    rows = verify_rls.evaluate(APP, [], [GOOD_TABLE, exempt])
    assert _blockers(rows) == []
    assert any(
        "whatsapp_otp_codes" in r["name"] and r["ok"] for r in rows
    ), "exemption must be reported, never silent"
    # A non-exempt table in the same state still blocks.
    rogue = {**exempt, "tablename": "secret_tenant_data"}
    rows = verify_rls.evaluate(APP, [], [GOOD_TABLE, rogue])
    assert _blockers(rows)

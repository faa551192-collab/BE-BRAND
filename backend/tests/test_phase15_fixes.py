"""Phase 15 — fixes for the defects found in the audit (D-01, D-02, D-09).

- D-01 (Medium): CSV formula injection in the student export.
- D-02 (Low/Medium): no rate limiting on expensive operations.
- D-09 (Low): password denylist had only 15 entries.
"""

import csv
import io

import pytest

from app.security import (
    check_operation_rate_limit,
    reset_operation_rate_limits,
    validate_password,
)
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401  (fixture — importing registers it)
    make_student_via_api,
    org_with_roles,
)


# --- D-01: CSV formula injection -------------------------------------------

FORMULA_NAMES = [
    "=2+5+cmd|' /C calc'!A0",
    "+2+5+cmd|' /C calc'!A0",
    "-2+5+cmd|' /C calc'!A0",
    "@SUM(1+1)",
    "\t=2+5",
]


@pytest.mark.asyncio
async def test_csv_export_neutralizes_formula_cells(session, client):
    """Every user-controlled cell that looks like a spreadsheet formula
    must be prefixed with a single quote, so Excel/Sheets treats it as
    plain text (SEC-API-07 / T11)."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    for i, name in enumerate(FORMULA_NAMES):
        await make_student_via_api(
            client, tokens, org.id, full_name=name, phone=f"0100000000{i}"
        )
    await make_student_via_api(
        client, tokens, org.id, full_name="Normal Student"
    )
    r = await client.get(
        f"/api/v1/students/export?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    rows = list(csv.reader(io.StringIO(r.text)))
    names = [row[0] for row in rows[1:]]
    assert "Normal Student" in names
    for raw in FORMULA_NAMES:
        # The API strips leading whitespace on create, so the tab-led
        # name is stored (and neutralized) without its tab.
        assert f"'{raw.strip()}" in names, (
            f"formula cell not neutralized: {raw!r}"
        )
        assert raw not in names, f"raw formula cell leaked: {raw!r}"


# --- D-02: expensive-operation rate limiting --------------------------------

def test_operation_rate_limiter_blocks_after_limit():
    """60 calls per minute per (operation, user); the 61st raises 429.
    A different operation or a different user has its own bucket."""
    reset_operation_rate_limits()
    for _ in range(60):
        check_operation_rate_limit("export_students", "user-1")
    with pytest.raises(Exception) as excinfo:
        check_operation_rate_limit("export_students", "user-1")
    assert getattr(excinfo.value, "status_code", None) == 429
    # Another operation is unaffected.
    check_operation_rate_limit("import_students", "user-1")
    # Another user is unaffected.
    check_operation_rate_limit("export_students", "user-2")
    reset_operation_rate_limits()
    # After a reset the bucket is empty again.
    check_operation_rate_limit("export_students", "user-1")


@pytest.mark.asyncio
async def test_export_endpoint_rate_limited_over_http(session, client):
    """End-to-end: the 61st export call in a minute returns 429."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    url = f"/api/v1/students/export?organization_id={org.id}"
    headers = auth_headers(tokens["ORGANIZATION_OWNER"])
    for _ in range(60):
        r = await client.get(url, headers=headers)
        assert r.status_code == 200, r.text
    r = await client.get(url, headers=headers)
    assert r.status_code == 429, r.text
    assert r.json()["error"]["code"] == "rate_limited"


# --- D-09: expanded password denylist ---------------------------------------

DENYLISTED = [
    "football12",
    "monkey1234",
    "dragon1234",
    "master1234",
    "sunshine12",
    "princess12",
    "passw0rd12",
    "secret1234",
    "password1",
    "12345678",
    "qwertyuiop",
    "welcome1",
]


@pytest.mark.parametrize("password", DENYLISTED)
def test_expanded_denylist_rejects_common_passwords(password):
    assert validate_password(password) is not None


def test_strong_password_still_accepted():
    assert validate_password("Xy9!kLm2$pQr7") is None


@pytest.mark.asyncio
async def test_register_rejects_denylisted_password(session, client):
    """End-to-end: registering with a denylisted password is a 422."""
    r = await client.post(
        "/api/v1/auth/register",
        json={
            "email": "denylist-check@example.com",
            "password": "dragon1234",
            "full_name": "Deny List",
        },
    )
    assert r.status_code == 422, r.text

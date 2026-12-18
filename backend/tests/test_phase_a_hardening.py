"""Phase A launch-gap + security hardening (FULL_43_REVIEW C3/C7/C8,
security M1/M2/M3/M5/M6) regression guards:

- M5: interactive API docs OFF in production, on elsewhere.
- M1: invite tokens stored only as SHA-256 hashes; the raw token
  appears once (create response), list/revoke return null, and
  redemption by the raw token still works.
"""

from sqlalchemy import select

from app.main import docs_urls
from app.models import StudentInvite
from app.security import hash_token
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    make_group_via_api,
    org_with_roles,
)


def test_docs_disabled_in_production_only():
    prod = docs_urls("production")
    assert prod == {
        "docs_url": None,
        "redoc_url": None,
        "openapi_url": None,
    }
    assert docs_urls(" Production ")["docs_url"] is None
    for env in ("development", "staging", "test", ""):
        urls = docs_urls(env)
        assert urls["docs_url"] == "/docs"
        assert urls["openapi_url"] == "/openapi.json"


async def test_invite_token_stored_hashed_shown_once(client, session):
    setup = await org_with_roles(session, client)
    org, tokens = setup["org"], setup["tokens"]
    owner_h = auth_headers(tokens["ORGANIZATION_OWNER"])
    group = await make_group_via_api(client, tokens, org.id)

    r = await client.post(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        json={"group_id": group["id"]},
        headers=owner_h,
    )
    assert r.status_code == 201, r.text
    invite = r.json()
    raw = invite["token"]
    assert raw and invite["url"] == f"/invite/{raw}"

    # Stored value is the hash, never the raw token.
    row = (
        await session.execute(
            select(StudentInvite).where(
                StudentInvite.id == invite["id"]
            )
        )
    ).scalar_one()
    assert row.token_hash == hash_token(raw)
    assert row.token_hash != raw

    # List cannot re-display the link.
    r = await client.get(
        f"/api/v1/teacher/invites?organization_id={org.id}",
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    listed = [i for i in r.json() if i["id"] == invite["id"]]
    assert listed and listed[0]["token"] is None
    assert listed[0]["url"] is None
    assert raw not in r.text

    # The hash itself is not a redeemable token.
    r = await client.get(f"/api/v1/invites/{row.token_hash}")
    assert r.status_code == 404, r.text

    # Redemption path still resolves the raw token.
    r = await client.get(f"/api/v1/invites/{raw}")
    assert r.status_code == 200, r.text

    # Revoke response also carries no token.
    r = await client.post(
        f"/api/v1/teacher/invites/{invite['id']}/revoke"
        f"?organization_id={org.id}",
        json={},
        headers=owner_h,
    )
    assert r.status_code == 200, r.text
    assert r.json()["token"] is None and r.json()["url"] is None

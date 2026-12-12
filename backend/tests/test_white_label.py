"""White label (Phase 22B, roadmap step 3) — per-org identity.

- RBAC on PATCH /organizations/{id}/identity: only the org's
  OWNER/ADMIN edits its own identity; SUPER_ADMIN edits any org;
  teachers/assistants/students/parents and cross-org callers get 403.
- Validation: bad color / bad URL / bad theme / 'cinematic' for a
  non-brand org / bad public link are 422; is_brand_org is
  super-admin-only (403 for an owner).
- Login identity resolution: brand org -> cinematic, other org ->
  its own theme, unknown slug -> 404; a hidden landing page does
  NOT block login.
- Public landing endpoint exposes ONLY public fields (identity +
  groups + prices) — no students, fees, attendance, members; 404
  for unknown slugs and hidden pages.
- Logo upload: ephemeral file, served from the public logo
  endpoint; bad files rejected; teacher gets 403.
"""

import uuid

import pytest

from tests.helpers import (
    STRONG_PASSWORD,
    auth_headers,
    client,  # noqa: F401 — registers the `client` fixture
    login,
    make_group_via_api,
    make_member,
    make_org,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401 — autouse rate-limit isolation
)

# Minimal valid PNG bytes (magic only — the service checks the
# header, not a full decode).
PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPEG_BYTES = b"\xff\xd8\xff\xe0" + b"\x00" * 64


@pytest.fixture
async def ctx(client, session):
    """One org with every role logged in, plus a second org."""
    data = await org_with_roles(session, client)
    return data


@pytest.fixture
async def super_admin(client, session):
    sa = await make_user(
        session, email=unique_email("sa"), is_super_admin=True
    )
    tokens = await login(client, sa.email)
    return sa, tokens


async def _mark_brand_org(session, org):
    """Flag an org as the platform's own brand org (DB-level, the
    way a super admin would via the identity endpoint)."""
    org.is_brand_org = True
    org.login_theme = "cinematic"
    await session.commit()
    await session.refresh(org)
    return org


# --- RBAC on the identity PATCH --------------------------------------------

async def test_identity_update_by_owner_ok(client, session, ctx):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={
            "primary_color": "#1B5E3B",
            "accent_color": "#C9A227",
            "theme_preset": "heritage",
            "welcome_line": "أهلًا بيك في سنترنا",
            "public_links": {
                "whatsapp": "https://wa.me/201155795190",
                "facebook": "https://facebook.com/center",
            },
        },
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["primary_color"] == "#1b5e3b"
    assert body["accent_color"] == "#c9a227"
    assert body["theme_preset"] == "heritage"
    assert body["welcome_line"] == "أهلًا بيك في سنترنا"
    assert body["public_links"]["whatsapp"] == "https://wa.me/201155795190"


async def test_identity_update_by_admin_ok(client, session, ctx):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"login_theme": "lamp"},
        headers=auth_headers(ctx["tokens"]["ADMIN"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["login_theme"] == "lamp"


@pytest.mark.parametrize(
    "role", ["TEACHER", "ASSISTANT", "PARENT", "STUDENT"]
)
async def test_identity_update_forbidden_roles(client, session, ctx, role):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"primary_color": "#111111"},
        headers=auth_headers(ctx["tokens"][role]),
    )
    assert r.status_code == 403, r.text


async def test_identity_update_cross_org_403(client, session, ctx):
    org_b = ctx["org_b"]
    r = await client.patch(
        f"/api/v1/organizations/{org_b.id}/identity",
        json={"primary_color": "#111111"},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 403, r.text


async def test_identity_update_anonymous_401(client, session, ctx):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"primary_color": "#111111"},
    )
    assert r.status_code == 401, r.text


async def test_identity_update_by_super_admin_ok(
    client, session, ctx, super_admin
):
    _, sa_tokens = super_admin
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"landing_public": False, "is_brand_org": False},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    assert r.json()["landing_public"] is False


async def test_identity_update_is_brand_org_owner_403(
    client, session, ctx
):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"is_brand_org": True},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 403, r.text


async def test_identity_update_clears_field_with_null(
    client, session, ctx
):
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"welcome_line": "أهلًا"},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"welcome_line": None},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["welcome_line"] is None


# --- validation --------------------------------------------------------------

@pytest.mark.parametrize(
    "payload",
    [
        {"primary_color": "red"},
        {"primary_color": "#12345"},
        {"accent_color": "#GGGGGG"},
        {"logo_url": "ftp://example.com/logo.png"},
        {"logo_url": "not-a-link"},
        {"signature_url": "example.com/sig.png"},
        {"login_theme": "sparkle"},
        {"theme_preset": "neon"},
        {"public_links": {"tiktok": "https://tiktok.com/x"}},
        {"public_links": {"facebook": "facebook.com/x"}},
        {"public_links": {"phone": "x" * 41}},
        {"welcome_line": "x" * 201},
    ],
)
async def test_identity_update_validation_422(
    client, session, ctx, payload
):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json=payload,
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 422, (payload, r.text)


async def test_identity_update_cinematic_non_brand_org_422(
    client, session, ctx
):
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"login_theme": "cinematic"},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 422, r.text


async def test_identity_update_cinematic_brand_org_ok(
    client, session, ctx, super_admin
):
    _, sa_tokens = super_admin
    org = ctx["org"]
    await _mark_brand_org(session, org)
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"login_theme": "cinematic"},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    assert r.json()["login_theme"] == "cinematic"


# --- login identity resolution ----------------------------------------------

async def test_login_identity_brand_org_cinematic(client, session, ctx):
    org = ctx["org"]
    await _mark_brand_org(session, org)
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/login")
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["theme"] == "cinematic"
    assert body["organization"]["is_brand_org"] is True
    assert body["organization"]["name"] == org.name


async def test_login_identity_other_org_branded_default(
    client, session, ctx
):
    org = ctx["org"]
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/login")
    assert r.status_code == 200, r.text
    assert r.json()["theme"] == "branded"


async def test_login_identity_lamp_org(client, session, ctx):
    org = ctx["org"]
    await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"login_theme": "lamp"},
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/login")
    assert r.status_code == 200, r.text
    assert r.json()["theme"] == "lamp"


async def test_login_identity_brand_org_can_choose_lamp(
    client, session, ctx, super_admin
):
    _, sa_tokens = super_admin
    org = ctx["org"]
    await _mark_brand_org(session, org)
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"login_theme": "lamp"},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/login")
    assert r.json()["theme"] == "lamp"


async def test_login_identity_unknown_slug_404(client, session):
    r = await client.get("/api/v1/public/orgs/no-such-org/login")
    assert r.status_code == 404, r.text


async def test_login_identity_hidden_landing_still_works(
    client, session, ctx, super_admin
):
    _, sa_tokens = super_admin
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"landing_public": False},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    # Landing hidden...
    r = await client.get(f"/api/v1/public/orgs/{org.slug}")
    assert r.status_code == 404, r.text
    # ...but the org's own students can still reach login.
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/login")
    assert r.status_code == 200, r.text


# --- public landing page ------------------------------------------------------

async def test_public_landing_only_public_fields(client, session, ctx):
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={
            "logo_url": "https://example.com/logo.png",
            "primary_color": "#0C4A6E",
            "accent_color": "#38BDF8",
            "theme_preset": "ocean",
            "welcome_line": "أهلًا بيك",
            "public_links": {
                "whatsapp": "https://wa.me/201155795190",
                "phone": "01155795190",
                "location": "شبرا الخيمة",
            },
        },
        headers=owner,
    )
    group = await make_group_via_api(
        client, ctx["tokens"], org.id, name="Prep 1 — Sat",
        grade_level="prep1", price_piasters=15000,
    )
    r = await client.get(f"/api/v1/public/orgs/{org.slug}")
    assert r.status_code == 200, r.text
    body = r.json()
    ident = body["organization"]
    assert ident["name"] == org.name
    assert ident["slug"] == org.slug
    assert ident["logo_url"] == "https://example.com/logo.png"
    assert ident["primary_color"] == "#0c4a6e"
    assert ident["theme_preset"] == "ocean"
    assert ident["welcome_line"] == "أهلًا بيك"
    assert ident["public_links"]["phone"] == "01155795190"
    # Nothing private leaks: no students, fees, attendance,
    # members, subscription internals, or settings blob.
    blob = r.text.lower()
    for leaked in (
        "students", "fees", "attendance", "members",
        "subscription_status", "settings", "leaderboard",
        "price_prep", "password",
    ):
        assert leaked not in blob, leaked
    assert set(body.keys()) == {"organization", "groups"}
    assert len(body["groups"]) == 1
    assert body["groups"][0]["name"] == "Prep 1 — Sat"
    assert body["groups"][0]["grade_level"] == "prep1"
    assert body["groups"][0]["price_piasters"] == 15000
    assert body["groups"][0]["id"] == group["id"]


async def test_public_landing_group_price_falls_back_to_grade_price(
    client, session, ctx
):
    org = ctx["org"]
    await make_group_via_api(
        client, ctx["tokens"], org.id, name="Prep 2 — Sun",
        grade_level="prep2",
    )
    r = await client.get(f"/api/v1/public/orgs/{org.slug}")
    assert r.status_code == 200, r.text
    # No group price, no org override: the platform default grade
    # price (13000 piasters = 130 EGP for Prep 2) resolves.
    assert r.json()["groups"][0]["price_piasters"] == 13000


async def test_public_landing_unknown_slug_404(client, session):
    r = await client.get("/api/v1/public/orgs/no-such-org")
    assert r.status_code == 404, r.text


async def test_public_landing_hidden_404(client, session, ctx, super_admin):
    _, sa_tokens = super_admin
    org = ctx["org"]
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"landing_public": False},
        headers=auth_headers(sa_tokens),
    )
    assert r.status_code == 200, r.text
    r = await client.get(f"/api/v1/public/orgs/{org.slug}")
    assert r.status_code == 404, r.text


# --- logo upload (ephemeral) ---------------------------------------------------

async def test_logo_upload_and_public_serve(client, session, ctx):
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("logo.png", PNG_BYTES, "image/png")},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["ephemeral"] is False  # gap-audit: DB-backed now
    assert body["logo_url"] == f"/api/v1/public/orgs/{org.slug}/logo"
    # The public logo endpoint serves the file (no auth).
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/logo")
    assert r.status_code == 200, r.text
    assert r.headers["content-type"].startswith("image/png")
    assert r.content == PNG_BYTES
    # And the landing page now shows the uploaded logo.
    r = await client.get(f"/api/v1/public/orgs/{org.slug}")
    assert r.json()["organization"]["logo_url"] == (
        f"/api/v1/public/orgs/{org.slug}/logo"
    )


async def test_logo_upload_hosted_link_wins(client, session, ctx):
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("logo.png", PNG_BYTES, "image/png")},
        headers=owner,
    )
    r = await client.patch(
        f"/api/v1/organizations/{org.id}/identity",
        json={"logo_url": "https://example.com/durable-logo.png"},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    r = await client.get(f"/api/v1/public/orgs/{org.slug}")
    assert (
        r.json()["organization"]["logo_url"]
        == "https://example.com/durable-logo.png"
    )


async def test_logo_upload_bad_file_422(client, session, ctx):
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("evil.exe", b"MZ" + b"\x00" * 64, "image/png")},
        headers=owner,
    )
    assert r.status_code == 422, r.text


async def test_logo_upload_teacher_403(client, session, ctx):
    org = ctx["org"]
    r = await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("logo.png", PNG_BYTES, "image/png")},
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 403, r.text


async def test_logo_upload_cross_org_owner_403(client, session, ctx):
    # The owner of org B cannot upload a logo for org A — the
    # identity never leaks across orgs, in either direction.
    org = ctx["org"]
    r = await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("logo.png", PNG_BYTES, "image/png")},
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403, r.text
    # And org A's public logo is still absent (nothing was written).
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/logo")
    assert r.status_code == 404, r.text


async def test_logo_endpoint_no_upload_404(client, session, ctx):
    org = ctx["org"]
    r = await client.get(f"/api/v1/public/orgs/{org.slug}/logo")
    assert r.status_code == 404, r.text


async def test_logo_returned_url_is_fetchable_verbatim(client, session, ctx):
    """Regression (live Dec 11): upload said success but the preview
    404'd — the returned logo_url omitted the /api/v1 mount prefix,
    so fetching it exactly as returned must return the image."""
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/organizations/{org.id}/logo",
        files={"file": ("logo.png", PNG_BYTES, "image/png")},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    url = r.json()["logo_url"]
    r = await client.get(url)  # verbatim — no prefix added by hand
    assert r.status_code == 200, r.text
    assert r.content == PNG_BYTES


async def test_signature_upload_and_public_serve(client, session, ctx):
    org = ctx["org"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/organizations/{org.id}/signature",
        files={"file": ("sig.png", PNG_BYTES, "image/png")},
        headers=owner,
    )
    assert r.status_code == 200, r.text
    assert r.json()["ephemeral"] is False
    url = r.json()["signature_url"]
    assert url == f"/api/v1/public/orgs/{org.slug}/signature"
    r = await client.get(url)
    assert r.status_code == 200 and r.content == PNG_BYTES
    # Bad file + teacher are refused, same as the logo.
    r = await client.post(
        f"/api/v1/organizations/{org.id}/signature",
        files={"file": ("x.exe", b"MZ" + b"\x00" * 8, "image/png")},
        headers=owner,
    )
    assert r.status_code == 422, r.text
    r = await client.post(
        f"/api/v1/organizations/{org.id}/signature",
        files={"file": ("sig.png", PNG_BYTES, "image/png")},
        headers=auth_headers(ctx["tokens"]["TEACHER"]),
    )
    assert r.status_code == 403, r.text

"""White label (Phase 22B, roadmap step 3) — per-org identity.

Every organization carries its own brand inside the app: logo,
colors, welcome line, teacher signature, login theme, one-click
theme preset, public contact links, and a public landing page.
"Be Brand" stays the company behind the scenes; the app icon stays
Be Brand; a small "powered by Be Brand" line stays on public pages.

Uploaded logo/signature bytes live in Postgres (``stored_files``,
gap-audit fix) and SURVIVE redeploys; the upload response carries
``ephemeral: false``. A hosted ``logo_url`` link still wins when
set. Files uploaded before the DB-storage change that were already
wiped by a past redeploy are gone — re-upload once.

Rules followed:
- Money is integer piasters in storage; the public landing page
  returns ``price_piasters`` and the frontend formats EGP at the
  boundary (existing ``formatEgp``).
- The public endpoints expose ONLY public org fields (name, slug,
  logo, colors, welcome line, theme, links, phone, address, groups
  + prices) — never students, fees, attendance, members, or money
  beyond a group's public price. Backend-enforced: the response
  dicts below are built field by field, never by serializing the
  org row.
- Public reads run under the platform sentinel, exactly like the
  public invite preview (Phase 18): with no auth there is no org
  context yet, and RLS would otherwise hide the row (fail closed).
"""

import re
import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.errors import ApiError
from app.models import Group, Organization
from app.organizations import _org_or_404, _require_manage_access
from app.rls import set_org_context, set_platform_context
from app.storage import delete_stored_file, get_stored_file, put_stored_file
from app.subscriptions import GRADE_LEVELS, org_grade_price_piasters

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")

LOGIN_THEMES = ("branded", "lamp", "cinematic")
THEME_PRESETS = (
    "be-brand", "heritage", "ocean", "sunset", "custom", "mono", "blue",
)

# Public contact-link keys for the landing page. The *_url keys must
# be http(s) links; phone is a free-form number; location is
# free-form text (address or a maps link).
_LINK_KEYS = ("whatsapp", "facebook", "youtube", "telegram", "phone", "location")
_LINK_URL_KEYS = ("whatsapp", "facebook", "youtube", "telegram")

# Logo upload: same validation shape as student photos (Phase 20A)
# — MIME type AND magic bytes, max 2 MB. One logo file per org.
_LOGO_MIME_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
    "image/gif": "gif",
}
_LOGO_MAGIC = {
    "image/jpeg": b"\xff\xd8\xff",
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/webp": b"RIFF",
    "image/gif": b"GIF8",
}
_LOGO_MAX_BYTES = 2 * 1024 * 1024

# Identity fields the PATCH endpoint accepts (router passes
# model_fields_set so "omitted" is told apart from "explicitly
# cleared to null").
IDENTITY_FIELDS = (
    "logo_url",
    "primary_color",
    "accent_color",
    "welcome_line",
    "signature_url",
    "signature_name",
    "login_theme",
    "theme_preset",
    "landing_public",
    "is_brand_org",
    "public_links",
    # Dec 12: owner's Vodafone Cash number (owner-only write,
    # never in the org/public payload — see app/vodafone_cash.py).
    "vodafone_cash_number",
    # Platinum entitlement (Dec 14 pricing).
    "custom_domain",
)

# Approved pricing identity split: Silver 'basic' = logo + colors
# (+ welcome line); 'full' (Gold+) adds signature, login theme,
# theme preset and public links. Clearing a full-only field is
# always allowed (downgrade must never trap old values).
_BASIC_IDENTITY_FIELDS = {
    "logo_url", "primary_color", "accent_color", "welcome_line",
    "landing_public", "is_brand_org", "vodafone_cash_number",
}
_FULL_IDENTITY_FIELDS = {
    "signature_url", "signature_name", "login_theme",
    "theme_preset", "public_links",
}
_DOMAIN_RE = re.compile(
    r"^(?=.{4,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+"
    r"[a-z]{2,63}$"
)

# Only a SUPER_ADMIN may touch these two: marking the brand org is
# a platform decision, and hiding a landing page is a moderation
# action. (An org owner may still hide their OWN landing page via
# landing_public — that is their page.)
_SUPER_ADMIN_ONLY_FIELDS = ("is_brand_org",)


def _validate_url(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if len(value) > 500 or not value.startswith(("http://", "https://")):
        raise ApiError(
            422,
            "validation_error",
            f"{field} must be a link starting with http:// or https://.",
        )
    return value


def _validate_color(value: str | None, field: str) -> str | None:
    if value is None:
        return None
    value = value.strip()
    if not value:
        return None
    if not _HEX_COLOR_RE.match(value):
        raise ApiError(
            422,
            "validation_error",
            f"{field} must be a color like #e8112d.",
        )
    return value.lower()


def _validate_links(value: dict | None) -> dict | None:
    if value is None:
        return None
    if not isinstance(value, dict):
        raise ApiError(
            422, "validation_error", "public_links must be an object."
        )
    cleaned: dict[str, str] = {}
    for key, raw in value.items():
        if key not in _LINK_KEYS:
            raise ApiError(
                422,
                "validation_error",
                f"Unknown public link: {key}.",
            )
        if raw is None or (isinstance(raw, str) and not raw.strip()):
            continue
        if not isinstance(raw, str):
            raise ApiError(
                422,
                "validation_error",
                f"Public link {key} must be text.",
            )
        text = raw.strip()
        if key in _LINK_URL_KEYS:
            if len(text) > 500 or not text.startswith(
                ("http://", "https://")
            ):
                raise ApiError(
                    422,
                    "validation_error",
                    f"Public link {key} must be a link starting "
                    "with http:// or https://.",
                )
        elif key == "phone" and len(text) > 40:
            raise ApiError(
                422, "validation_error", "Public link phone is too long."
            )
        elif key == "location" and len(text) > 300:
            raise ApiError(
                422,
                "validation_error",
                "Public link location is too long.",
            )
        cleaned[key] = text
    return cleaned


def effective_login_theme(org: Organization) -> str:
    """The login theme a visitor actually sees for this org.

    The cinematic Be Brand login stays ONLY for Be Brand's own
    students: the brand org gets it unless it explicitly chose the
    lamp theme. Every other org gets its own stored theme
    ('branded' or 'lamp'); 'cinematic' is rejected for them at
    write time, so this can never return it for a non-brand org.
    """
    if org.is_brand_org and org.login_theme != "lamp":
        return "cinematic"
    return org.login_theme


def effective_logo_url(org: Organization) -> str | None:
    """The logo a visitor sees: the hosted link wins (durable);
    otherwise the uploaded file, served from the public logo
    endpoint; otherwise None (initial letter fallback)."""
    if org.logo_url:
        return org.logo_url
    if org.logo_upload_path:
        # MUST carry the /api/v1 mount prefix (main.py): without it
        # the preview 404s even though the upload succeeded — the
        # live bug of Dec 11. Regression test fetches this verbatim.
        return f"/api/v1/public/orgs/{org.slug}/logo"
    return None


def effective_signature_url(org: Organization) -> str | None:
    """Same shape as the logo: hosted link wins, else the uploaded
    file from the public signature endpoint (with /api/v1)."""
    if org.signature_url:
        return org.signature_url
    if org.signature_upload_path:
        return f"/api/v1/public/orgs/{org.slug}/signature"
    return None


def public_identity_dict(org: Organization) -> dict:
    """The ONLY org fields a public visitor may see. Built field
    by field — never by serializing the org row — so no private
    field can leak by accident."""
    return {
        "id": str(org.id),
        "name": org.name,
        "slug": org.slug,
        "logo_url": effective_logo_url(org),
        "primary_color": org.primary_color,
        "accent_color": org.accent_color,
        "welcome_line": org.welcome_line,
        "theme_preset": org.theme_preset,
        "login_theme": effective_login_theme(org),
        "is_brand_org": org.is_brand_org,
        "landing_public": org.landing_public,
        "public_links": org.public_links or {},
        "phone": org.phone,
        "address": org.address,
    }


async def _org_by_slug(
    session: AsyncSession, slug: str
) -> Organization | None:
    result = await session.execute(
        select(Organization).where(Organization.slug == slug.strip().lower())
    )
    return result.scalar_one_or_none()


# --- public reads ------------------------------------------------------------

async def get_public_org(session: AsyncSession, *, slug: str, page: int = 1, per_page: int = 20) -> dict:
    """The public landing page (GET /public/orgs/{slug}): identity +
    the org's groups with their public per-student price. 404 when
    the slug is unknown OR the super admin hid the page
    (landing_public=false). Never exposes students, fees,
    attendance, members, or any private data."""
    await set_platform_context(session)
    org = await _org_by_slug(session, slug)
    if org is None or not org.landing_public:
        raise ApiError(404, "not_found", "Organization not found.")
    await set_org_context(session, org.id)
    rows = (
        await session.execute(
            select(Group)
            .where(
                Group.organization_id == org.id,
                Group.deleted_at.is_(None),
            )
            .order_by(Group.name)
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    groups = []
    for group in rows:
        price = group.price_piasters
        if price is None and group.grade_level in GRADE_LEVELS:
            amount, _source = await org_grade_price_piasters(
                session, org.id, group.grade_level
            )
            price = amount
        groups.append(
            {
                "id": str(group.id),
                "name": group.name,
                "grade_level": group.grade_level,
                "price_piasters": price,
            }
        )
    return {"organization": public_identity_dict(org), "groups": groups}


async def get_login_identity(session: AsyncSession, *, slug: str) -> dict:
    """Login-page identity (GET /public/orgs/{slug}/login): which
    theme the login page renders and the org's public identity.
    A hidden landing page (landing_public=false) does NOT block
    login — the org's own students still need to sign in. 404 only
    when the slug is unknown."""
    await set_platform_context(session)
    org = await _org_by_slug(session, slug)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    identity = public_identity_dict(org)
    return {"theme": identity["login_theme"], "organization": identity}


async def get_org_logo_file(
    session: AsyncSession, *, slug: str
) -> tuple[bytes, str]:
    return await _get_org_image_file(session, slug=slug, kind="logo")


async def get_org_signature_file(
    session: AsyncSession, *, slug: str
) -> tuple[bytes, str]:
    return await _get_org_image_file(
        session, slug=slug, kind="signature"
    )


async def _get_org_image_file(
    session: AsyncSession, *, slug: str, kind: str
) -> tuple[bytes, str]:
    """The uploaded logo/signature file for the public endpoint.
    404 when the org is unknown or has no uploaded file (a hosted
    *_url is served by its own host, never from here)."""
    await set_platform_context(session)
    org = await _org_by_slug(session, slug)
    upload_path = (
        org.logo_upload_path if org and kind == "logo"
        else org.signature_upload_path if org else None
    )
    if org is None or not upload_path:
        raise ApiError(404, "not_found", "Organization not found.")
    ext = upload_path.rsplit(".", 1)[-1].lower() if "." in upload_path else ""
    media_type = {
        "jpg": "image/jpeg",
        "png": "image/png",
        "webp": "image/webp",
        "gif": "image/gif",
    }.get(ext, "application/octet-stream")
    found = await get_stored_file(
        session, organization_id=org.id, storage_key=upload_path,
        kind=kind, mime_type=media_type,
    )
    if found is None:
        raise ApiError(404, "not_found", "Image not found.")
    return found


# --- authenticated writes ----------------------------------------------------

async def _require_identity_access(
    session: AsyncSession, user, organization_id: uuid.UUID
) -> None:
    """ORG_OWNER / ADMIN of this org, or SUPER_ADMIN (any org — a
    platform action: the super admin sees and edits every org's
    identity, including hiding a landing page). Teachers,
    assistants, students, parents and cross-org callers get a
    generic 403. Unlike _require_manage_access, a super admin needs
    NO time-limited support grant here: editing identity is
    platform moderation, not org management."""
    if user.is_super_admin:
        # Phase 15 (RLS): a platform read/write runs under the
        # sentinel — without it the org row is hidden (fail closed).
        await set_platform_context(session)
        return
    await _require_manage_access(session, user, organization_id)


async def update_org_identity(
    session: AsyncSession,
    *,
    user,
    organization_id: uuid.UUID,
    fields: dict,
) -> Organization:
    """PATCH /organizations/{id}/identity. ``fields`` carries ONLY
    the keys the caller sent (the router passes
    model_fields_set): a value is the new value, ``None`` CLEARS
    that field. Validation: colors must be #RRGGBB, links must be
    http(s) URLs, login_theme must be a known theme, 'cinematic'
    only for the brand org, theme_preset must be a known preset,
    is_brand_org is super-admin-only. A suspended/cancelled
    subscription blocks the write for org members (not for the
    super admin — hiding an abusive page must always work)."""
    await _require_identity_access(session, user, organization_id)
    org = await _org_or_404(session, organization_id)
    if not user.is_super_admin:
        from app.subscriptions import (
            require_entitlement,
            require_writes_allowed,
        )

        await require_writes_allowed(session, organization_id)
        # Plan entitlements (Dec 14): setting a full-identity
        # field needs Gold+; a custom domain needs Platinum.
        # Clearing (None / empty) is always allowed.
        if any(
            key in _FULL_IDENTITY_FIELDS and fields[key]
            for key in fields
        ):
            await require_entitlement(
                session, organization_id, "full_identity"
            )
        if fields.get("custom_domain"):
            await require_entitlement(
                session, organization_id, "custom_domain"
            )
    changes: dict[str, dict] = {}
    for key in fields:
        if key not in IDENTITY_FIELDS:
            raise ApiError(
                422, "validation_error", f"Unknown identity field: {key}."
            )
        if key in _SUPER_ADMIN_ONLY_FIELDS and not user.is_super_admin:
            raise ApiError(
                403,
                "forbidden",
                "Only a platform admin can change this.",
            )
        value = fields[key]
        if key in ("logo_url", "signature_url"):
            value = _validate_url(value, key)
        elif key in ("primary_color", "accent_color"):
            value = _validate_color(value, key)
        elif key == "welcome_line":
            if value is not None:
                value = value.strip() or None
                if value is not None and len(value) > 200:
                    raise ApiError(
                        422,
                        "validation_error",
                        "welcome_line is too long (max 200).",
                    )
        elif key == "signature_name":
            if value is not None:
                value = value.strip() or None
                if value is not None and len(value) > 100:
                    raise ApiError(
                        422,
                        "validation_error",
                        "signature_name is too long (max 100).",
                    )
        elif key == "login_theme":
            if value is not None and value not in LOGIN_THEMES:
                raise ApiError(
                    422,
                    "validation_error",
                    "login_theme must be one of: "
                    + ", ".join(LOGIN_THEMES)
                    + ".",
                )
            if value == "cinematic" and not org.is_brand_org:
                raise ApiError(
                    422,
                    "validation_error",
                    "The cinematic login is only for Be Brand's "
                    "own organization.",
                )
        elif key == "theme_preset":
            if value is not None and value not in THEME_PRESETS:
                raise ApiError(
                    422,
                    "validation_error",
                    "theme_preset must be one of: "
                    + ", ".join(THEME_PRESETS)
                    + ".",
                )
        elif key == "public_links":
            value = _validate_links(value)
        elif key == "vodafone_cash_number":
            # Finance destination: ORGANIZATION_OWNER only (P0,
            # Dec 14 2026). Identity editing is platform moderation
            # for a SUPER_ADMIN, but this field redirects the org's
            # money, so it is NOT part of that bypass: without an
            # active support grant a super admin is refused, and
            # even with one support resolves to ADMIN/supervision
            # for finance — never owner — so the write stays
            # owner-only on this surface too. (A super admin who is
            # genuinely this org's owner member keeps owner rights
            # through that membership.)
            from app.tenancy import require_org_member

            is_owner_member = False
            try:
                membership = await require_org_member(
                    session, user.id, organization_id
                )
                is_owner_member = (
                    membership.role == "ORGANIZATION_OWNER"
                )
            except ApiError:
                if not user.is_super_admin:
                    raise
            if not is_owner_member:
                if user.is_super_admin:
                    from app.auth import super_admin_has_support

                    # Grant is necessary to touch org data at all;
                    # it is not sufficient for a finance destination.
                    await super_admin_has_support(
                        session, user=user,
                        organization_id=organization_id,
                    )
                raise ApiError(
                    403,
                    "forbidden",
                    "Only the organization owner can set the "
                    "Vodafone Cash number.",
                )
            from app.finance_privacy import normalize_egyptian_mobile

            try:
                value = normalize_egyptian_mobile(value)
            except ValueError:
                raise ApiError(
                    422,
                    "validation_error",
                    "vodafone_cash_number must be an Egyptian "
                    "mobile number like 01012345678.",
                )
        elif key == "custom_domain":
            if value is not None:
                value = value.strip().lower() or None
                if value is not None and not _DOMAIN_RE.match(value):
                    raise ApiError(
                        422,
                        "validation_error",
                        "custom_domain must be a domain like "
                        "learn.example.com (no scheme, no path).",
                    )
        elif key in ("landing_public", "is_brand_org"):
            if value is not None and not isinstance(value, bool):
                raise ApiError(
                    422,
                    "validation_error",
                    f"{key} must be true or false.",
                )
        old = getattr(org, key)
        if old != value:
            if key == "vodafone_cash_number":
                # Never audit-log the full personal number.
                changes[key] = {
                    "old": ("***" + old[-3:]) if old else None,
                    "new": ("***" + value[-3:]) if value else None,
                }
            else:
                changes[key] = {"old": old, "new": value}
        setattr(org, key, value)
    await log_audit(
        session,
        action="org.identity_updated",
        actor_user_id=user.id,
        organization_id=org.id,
        target_type="organization",
        target_id=org.id,
        details={"changes": changes},
    )
    await session.commit()
    await session.refresh(org)
    return org


async def upload_org_logo(session, **kwargs) -> dict:
    return await _upload_org_image(session, kind="logo", **kwargs)


async def upload_org_signature(session, **kwargs) -> dict:
    return await _upload_org_image(session, kind="signature", **kwargs)


async def _upload_org_image(
    session: AsyncSession,
    *,
    kind: str,
    user,
    organization_id: uuid.UUID,
    filename: str,
    mime_type: str,
    data: bytes,
) -> dict:
    """POST /organizations/{id}/logo|signature — the image upload
    (phone-first in the UI). Same writers as the identity PATCH.
    Validated by MIME type AND magic bytes (a renamed .exe is
    rejected); max 2 MB. Bytes live in Postgres (stored_files)
    under org-<kind>s/<org_id>/<kind>.<ext> — ONE file per org per
    kind, a re-upload replaces it, and it survives redeploys.
    Returns ``ephemeral: false``."""
    await _require_identity_access(session, user, organization_id)
    org = await _org_or_404(session, organization_id)
    if not user.is_super_admin:
        from app.subscriptions import (
            require_entitlement,
            require_writes_allowed,
        )

        await require_writes_allowed(session, organization_id)
        if kind == "signature":
            await require_entitlement(
                session, organization_id, "full_identity"
            )
    mime = (mime_type or "").strip().lower()
    if mime not in _LOGO_MIME_TYPES:
        raise ApiError(
            422,
            "validation_error",
            f"Only JPEG, PNG, WebP or GIF {kind} images are accepted.",
        )
    if not data:
        raise ApiError(422, "validation_error", f"The {kind} file is empty.")
    if len(data) > _LOGO_MAX_BYTES:
        raise ApiError(
            422, "validation_error", f"{kind.capitalize()} is too large (max 2 MB)."
        )
    magic = _LOGO_MAGIC[mime]
    if mime == "image/webp":
        if not (data[:4] == b"RIFF" and data[8:12] == b"WEBP"):
            raise ApiError(
                422,
                "validation_error",
                "The file is not a valid WebP image.",
            )
    elif not data.startswith(magic):
        raise ApiError(
            422,
            "validation_error",
            "The file does not look like the image type it claims.",
        )
    ext = _LOGO_MIME_TYPES[mime]
    path_field = f"{kind}_upload_path"
    old_path = getattr(org, path_field)
    new_relative = f"org-{kind}s/{organization_id}/{kind}.{ext}"
    await put_stored_file(
        session, organization_id=org.id, kind=kind,
        storage_key=new_relative, mime_type=mime, data=data,
    )
    setattr(org, path_field, new_relative)
    await log_audit(
        session,
        action=f"org.{kind}_uploaded",
        actor_user_id=user.id,
        organization_id=org.id,
        target_type="organization",
        target_id=org.id,
        details={"mime_type": mime, "ephemeral": False},
    )
    await session.commit()
    await session.refresh(org)
    if old_path is not None and old_path != new_relative:
        await delete_stored_file(
            session, organization_id=org.id, storage_key=old_path
        )
        await session.commit()
    return {
        f"{kind}_url": (
            effective_logo_url(org)
            if kind == "logo"
            else effective_signature_url(org)
        ),
        # Durable: bytes are in Postgres and survive redeploys.
        "ephemeral": False,
    }

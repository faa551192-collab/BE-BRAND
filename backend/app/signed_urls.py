"""Signed, expiring watch URLs for learning-material videos (Phase 12).

Video protection, as the owner required (Dec 8): a video is never served
from a direct file path. The only way to watch is a signed URL that:
- is HMAC-SHA256 signed with a dedicated secret (derived from the JWT
  secret with a domain separator when VIDEO_SIGNING_SECRET is unset, so
  a video token can never be mistaken for a JWT),
- is bound to one material, one user, one organization, and one
  purpose ("video"),
- expires after a short TTL (15 minutes by default),
- is verified with a constant-time comparison, so a tampered or expired
  token is refused with the same generic error as a missing one.

The token is the authorization for the /stream endpoint — no Bearer
token is needed there, because the signed token itself is the proof.
Scope is re-checked at stream time: the token's user must still be
allowed to see the material (still enrolled / still linked), so
revoking access also kills outstanding links.
"""

import base64
import hashlib
import hmac
import json
import time
import uuid

from app.config import settings

_PURPOSE = "video"


def _signing_key() -> bytes:
    secret = settings.video_signing_secret or (
        "video-signing:" + settings.jwt_secret_key
    )
    return secret.encode("utf-8")


def _b64encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def sign_watch_token(
    material_id: uuid.UUID,
    user_id: uuid.UUID,
    organization_id: uuid.UUID,
    ttl_seconds: int | None = None,
) -> str:
    """Mint a signed watch token for one user and one material in one
    organization. The org is bound into the token (Phase 15) so the
    /stream endpoint — which has no Bearer token — can set the RLS
    org context from the signed token itself before loading the
    material."""
    ttl = ttl_seconds if ttl_seconds is not None else settings.video_watch_ttl_seconds
    payload = {
        "m": str(material_id),
        "u": str(user_id),
        "o": str(organization_id),
        "e": int(time.time()) + int(ttl),
        "p": _PURPOSE,
    }
    body = _b64encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    )
    sig = hmac.new(_signing_key(), body.encode("ascii"), hashlib.sha256).digest()
    return f"{body}.{_b64encode(sig)}"


def verify_watch_token(token: str) -> tuple[uuid.UUID, uuid.UUID, uuid.UUID]:
    """Verify a watch token. Returns (material_id, user_id,
    organization_id).

    Raises ValueError for anything invalid: malformed token, bad
    signature (tampered), wrong purpose, or expired. Callers map this
    to the same generic 403 as a missing resource, so a forged token
    leaks nothing about which materials exist.
    """
    try:
        body, sig = token.split(".", 1)
        expected = hmac.new(
            _signing_key(), body.encode("ascii"), hashlib.sha256
        ).digest()
        if not hmac.compare_digest(_b64decode(sig), expected):
            raise ValueError("bad signature")
        payload = json.loads(_b64decode(body).decode("utf-8"))
    except (ValueError, KeyError, TypeError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise ValueError("invalid watch token") from exc
    if payload.get("p") != _PURPOSE:
        raise ValueError("wrong purpose")
    if not isinstance(payload.get("e"), int) or payload["e"] < int(time.time()):
        raise ValueError("expired watch token")
    try:
        return (
            uuid.UUID(payload["m"]),
            uuid.UUID(payload["u"]),
            uuid.UUID(payload["o"]),
        )
    except (KeyError, ValueError, AttributeError, TypeError) as exc:
        raise ValueError("invalid watch token") from exc

"""Signed video streaming (Phase 12) — GET /api/v1/stream/{token}.

The token IS the authorization: it is HMAC-signed, bound to one user
and one material, and expires after 15 minutes (see
app/signed_urls.py). No Bearer token is accepted or needed here, so a
video player can use the URL directly. Scope is re-checked at stream
time — revoking a student's enrollment or a parent's link kills
outstanding watch links too.

Delivery headers are the download-prevention half of the protection:
inline disposition (never an attachment download), no-store caching,
nosniff, and byte-range support so the <video> element can seek
without downloading the whole file first. This does not make piracy
impossible — a determined user can always capture what plays on their
screen — it makes casual sharing and hot-linking useless, which is the
requirement. The file streamed here is the ffmpeg-watermarked copy
(Phase 17 Step 6, D-05): ``BE BRAND | <org-slug>`` is burned into
the pixels at upload time, and the player also shows the student's
name as an overlay watermark on top of the video.
"""

import re

from fastapi import APIRouter, Depends, Header, Request
from fastapi.responses import StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.db import get_session
from app.errors import ApiError
from app.signed_urls import verify_watch_token

router = APIRouter(tags=["stream"])

_CHUNK = 1024 * 1024  # 1 MiB chunks


def _parse_range(range_header: str | None, size: int) -> tuple[int, int] | None:
    """Parse a single `Range: bytes=start-end` header. Returns
    (start, end) inclusive, or None for a full response."""
    if not range_header:
        return None
    match = re.match(r"bytes=(\d*)-(\d*)$", range_header.strip())
    if not match:
        return None
    start_s, end_s = match.groups()
    if start_s == "" and end_s == "":
        return None
    if start_s == "":
        # Suffix range: last N bytes.
        start = max(size - int(end_s), 0)
        end = size - 1
    else:
        start = int(start_s)
        end = int(end_s) if end_s else size - 1
    if start >= size or end < start:
        return None
    return start, min(end, size - 1)


@router.get("/stream/{token}")
async def stream_video(
    token: str,
    request: Request,
    range: str | None = Header(None, alias="Range"),
    session: AsyncSession = Depends(get_session),
):
    try:
        material_id, user_id, organization_id = verify_watch_token(token)
    except ValueError:
        raise ApiError(
            403,
            "forbidden",
            "This video link is invalid or has expired.",
        )
    # Phase 15 (RLS): the stream endpoint has no Bearer token — the
    # signed token IS the authorization, and it carries the org, so
    # the RLS org context comes from the token itself (HMAC-signed,
    # so the org is trustworthy) before the material is loaded.
    from app.rls import set_org_context

    await set_org_context(session, organization_id)
    material, path = await core_service.stream_material_file(
        session, material_id=material_id, user_id=user_id
    )
    size = path.stat().st_size
    headers = {
        "Content-Type": material.mime_type,
        "Content-Disposition": "inline",
        "Accept-Ranges": "bytes",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
    }
    byte_range = _parse_range(range, size)
    if byte_range is None:
        headers["Content-Length"] = str(size)

        def full_body():
            with open(path, "rb") as f:
                while True:
                    chunk = f.read(_CHUNK)
                    if not chunk:
                        break
                    yield chunk

        return StreamingResponse(
            full_body(), status_code=200, headers=headers
        )
    start, end = byte_range
    headers["Content-Length"] = str(end - start + 1)
    headers["Content-Range"] = f"bytes {start}-{end}/{size}"

    def ranged_body():
        with open(path, "rb") as f:
            f.seek(start)
            remaining = end - start + 1
            while remaining > 0:
                chunk = f.read(min(_CHUNK, remaining))
                if not chunk:
                    break
                remaining -= len(chunk)
                yield chunk

    return StreamingResponse(
        ranged_body(), status_code=206, headers=headers
    )

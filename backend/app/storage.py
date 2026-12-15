"""File storage — durable DB-backed bytes for small uploads.

Gap-audit fix: logo / signature / student photo / homework files
used to live on the container's ephemeral disk and vanished on
every redeploy. They now live in Postgres (``stored_files``, bytea),
keyed by the SAME relative key the existing *_path /
file_storage_key columns already store — so no API/frontend change
was needed and the files survive redeploys with zero external
account. Voice feedback already used this pattern
(``voice_feedback.audio``).

HONEST LIMITS:
- Bytes in the DB grow the database and every backup. Per-kind caps
  are enforced here (images 2 MB, homework 10 MB) on top of the
  callers' own validation, and a DB CHECK bounds any row at 10 MB.
  At ~1,000 students with a 200 KB photo + homework photos, expect
  hundreds of MB — fine for now, object storage (step 7) is the
  long-term home and this module is the swap point.
- Lesson VIDEOS (up to 500 MB) deliberately stay on local disk /
  link sources — bytea would crush the DB. ``LocalDiskStorage``
  below remains for videos and job scratch files only.
- Legacy fallback: a file uploaded before this change may still sit
  on the current container's disk. ``get_stored_file`` serves it and
  lazily backfills it into the DB, so an in-place upgrade preserves
  it; a file already wiped by a past redeploy is gone (nothing can
  recover it — the owner re-uploads once).
"""

import io
import uuid
from datetime import UTC, datetime, timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.errors import ApiError
from app.models import StoredFile

# Per-kind size caps (bytes). Callers validate type/magic/size too;
# this is the storage-layer backstop so no future caller can stuff
# an unbounded blob into the database.
KIND_MAX_BYTES = {
    "logo": 2 * 1024 * 1024,
    "signature": 2 * 1024 * 1024,
    "student_photo": 2 * 1024 * 1024,
    "homework": 10 * 1024 * 1024,
    # Vodafone Cash claim screenshot (Dec 12): image cap like logo.
    "payment_screenshot": 2 * 1024 * 1024,
    # User avatar (Dec 15 mono identity): image cap like logo.
    "user_avatar": 2 * 1024 * 1024,
}


# --- Upload cost control (Dec 13) -----------------------------------
# Phone photos are the storage bill: a 2 MB student photo x 3,000
# students = 6 GB in Postgres + every backup. Every image that
# enters put_stored_file is resized/re-encoded here (the single
# choke point all upload kinds pass through), EXIF stripped.
# PDFs and non-images pass through untouched (size caps still apply).
_IMAGE_MAX_DIMENSION = {
    "logo": 1024,
    "signature": 1024,
    "student_photo": 800,
    "payment_screenshot": 1600,
    "homework": 1920,
    "user_avatar": 512,
}
_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}


def compress_image(data: bytes, mime_type: str, kind: str) -> tuple[bytes, str]:
    """Resize + re-encode an image to cut stored bytes.

    Returns (data, mime_type) — possibly unchanged when the image
    is already small, animated, or undecodable (callers validate
    magic bytes; a decode failure here must not 500 the upload).
    Alpha PNGs stay PNG (logo/signature transparency); everything
    else becomes JPEG quality 80, which is visually lossless for
    photos/screenshots at these sizes."""
    mime = (mime_type or "").lower()
    if mime not in _IMAGE_MIMES:
        return data, mime_type
    try:
        from PIL import Image, ImageOps

        with Image.open(io.BytesIO(data)) as img:
            if getattr(img, "is_animated", False):
                return data, mime_type
            img = ImageOps.exif_transpose(img)
            max_dim = _IMAGE_MAX_DIMENSION.get(kind, 1920)
            if max(img.size) > max_dim:
                img.thumbnail((max_dim, max_dim), Image.LANCZOS)
            out = io.BytesIO()
            has_alpha = img.mode in ("RGBA", "LA", "P") and (
                img.mode != "P" or "transparency" in img.info
            )
            if mime == "image/png" and has_alpha:
                img.save(out, format="PNG", optimize=True)
                new_mime = "image/png"
            else:
                img.convert("RGB").save(
                    out, format="JPEG", quality=80, optimize=True,
                    progressive=True,
                )
                new_mime = "image/jpeg"
            compressed = out.getvalue()
    except Exception:
        return data, mime_type
    # Never store MORE bytes than the user uploaded.
    if len(compressed) >= len(data):
        return data, mime_type
    return compressed, new_mime



async def put_stored_file(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    kind: str,
    storage_key: str,
    mime_type: str,
    data: bytes,
) -> StoredFile:
    """Store (or replace) one file's bytes. Flushes only — the
    caller commits, so the bytes and the row pointing at them land
    in ONE transaction (a failed commit leaves neither)."""
    cap = KIND_MAX_BYTES.get(kind)
    if cap is None:
        raise ApiError(422, "validation_error", f"Unknown file kind: {kind}.")
    if not data:
        raise ApiError(422, "validation_error", "The file is empty.")
    data, mime_type = compress_image(data, mime_type, kind)
    if len(data) > cap:
        raise ApiError(
            422, "validation_error",
            f"File is too large (max {cap // (1024 * 1024)} MB).",
        )
    existing = (
        await session.execute(
            select(StoredFile).where(
                StoredFile.organization_id == organization_id,
                StoredFile.storage_key == storage_key,
            )
        )
    ).scalar_one_or_none()
    # Plan storage budget (trial/NULL = unlimited). Lazy import:
    # subscriptions is the limit authority, storage is its caller.
    from app.subscriptions import check_storage_limit

    await check_storage_limit(
        session,
        organization_id,
        additional_bytes=len(data),
        replacing_bytes=existing.size_bytes if existing else 0,
    )
    if existing is None:
        row = StoredFile(
            organization_id=organization_id,
            kind=kind,
            storage_key=storage_key,
            mime_type=mime_type,
            size_bytes=len(data),
            data=data,
        )
        session.add(row)
    else:
        row = existing
        row.kind = kind
        row.mime_type = mime_type
        row.size_bytes = len(data)
        row.data = data
    await session.flush()
    return row


async def get_stored_file(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    storage_key: str | None,
    kind: str,
    mime_type: str | None = None,
) -> tuple[bytes, str] | None:
    """(bytes, mime_type) for a stored file, or None.

    DB first. Legacy disk fallback: bytes uploaded before the
    DB-storage change may still be on this container's disk under
    the same key (homework keys live under homework_submissions/);
    serve them and backfill into the DB (best-effort, committed
    here) so the NEXT redeploy keeps them."""
    if not storage_key:
        return None
    row = (
        await session.execute(
            select(StoredFile).where(
                StoredFile.organization_id == organization_id,
                StoredFile.storage_key == storage_key,
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        return bytes(row.data), row.mime_type
    # Legacy disk locations for the same key.
    candidates = [storage.resolve(storage_key)]
    if kind == "homework":
        candidates.append(storage.resolve(f"homework_submissions/{storage_key}"))
    for path in candidates:
        if path is None:
            continue
        try:
            data = path.read_bytes()
        except OSError:
            continue
        resolved_mime = mime_type or "application/octet-stream"
        if 0 < len(data) <= KIND_MAX_BYTES.get(kind, 0):
            try:
                await put_stored_file(
                    session,
                    organization_id=organization_id,
                    kind=kind,
                    storage_key=storage_key,
                    mime_type=resolved_mime,
                    data=data,
                )
                await session.commit()
            except Exception:
                await session.rollback()
        return data, resolved_mime
    return None


async def delete_stored_file(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    storage_key: str | None,
) -> None:
    """Remove a file's bytes (DB + any legacy disk copy). Flushes
    only; the caller commits with the row update that unpoints it."""
    if not storage_key:
        return
    row = (
        await session.execute(
            select(StoredFile).where(
                StoredFile.organization_id == organization_id,
                StoredFile.storage_key == storage_key,
            )
        )
    ).scalar_one_or_none()
    if row is not None:
        await session.delete(row)
        await session.flush()
    storage.delete(storage_key)
    storage.delete(f"homework_submissions/{storage_key}")



async def purge_expired_homework_files(
    session: AsyncSession,
    *,
    retention_days: int | None = None,
    now: datetime | None = None,
) -> int:
    """Homework retention hook (Dec 13 cost control).

    Deletes homework file BYTES older than the retention window
    (settings.homework_file_retention_days; 0/unset = keep forever,
    the default — this is a no-op until the owner opts in).
    Submission rows, marks and feedback are untouched; only the
    photo/PDF bytes go, and the download endpoint then 404s for
    that file. Flushes only — caller commits. Returns files purged.
    Intended caller: a scheduled job once the owner enables it."""
    days = (
        settings.homework_file_retention_days
        if retention_days is None
        else retention_days
    )
    if not days or days <= 0:
        return 0
    cutoff = (now or datetime.now(UTC)) - timedelta(days=days)
    rows = (
        await session.execute(
            select(StoredFile).where(
                StoredFile.kind == "homework",
                StoredFile.created_at < cutoff,
            )
        )
    ).scalars().all()
    for row in rows:
        await session.delete(row)
    if rows:
        await session.flush()
    return len(rows)


class LocalDiskStorage:
    """Files under <root>/<relative path> on the container disk.

    EPHEMERAL on Railway — now used ONLY for lesson videos and job
    scratch files, never for logo/photo/homework (those are
    DB-backed above)."""

    def __init__(self, root: Path | None = None):
        self.root = root or (
            Path(__file__).resolve().parent.parent / settings.storage_dir
        )

    def save(self, relative_path: str, data: bytes) -> Path:
        path = self.root / relative_path
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
        return path

    def delete(self, relative_path: str | None) -> None:
        if not relative_path:
            return
        # Never let a stored key escape the storage root.
        root = self.root.resolve()
        path = (self.root / relative_path).resolve()
        if root not in path.parents and path != root:
            return
        if path.is_file():
            path.unlink(missing_ok=True)

    def resolve(self, relative_path: str | None) -> Path | None:
        """The file's path when it exists inside the root, else None."""
        if not relative_path:
            return None
        root = self.root.resolve()
        path = (self.root / relative_path).resolve()
        if root not in path.parents and path != root:
            return None
        return path if path.is_file() else None


# Local disk backend for videos/scratch only (see module docstring).
storage = LocalDiskStorage()

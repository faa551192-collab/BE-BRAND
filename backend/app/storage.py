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

import uuid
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
}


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

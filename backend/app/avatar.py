"""User avatar (mono identity, Dec 15) — the caller's own photo.

Bytes reuse the durable stored-files path (Postgres, kind
``user_avatar``, compressed to 512px by app/storage.py) exactly like
student photos: MIME type AND magic bytes validated, max 2 MB.

``stored_files`` is org-scoped (RLS), while a user may belong to
several orgs, so the upload names the organization whose storage
holds the bytes (``?organization_id=``, membership verified — any
role may set their OWN avatar) and ``users.avatar_organization_id``
remembers it for serving. The avatar is served only to the user
themself (``GET /auth/me/avatar`` takes no user id), so no other
member can read it through this surface. A user with no membership
anywhere cannot upload until they join an org; ``avatar_url`` stays
None and the frontend shows the name initial.
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.errors import ApiError
from app.models import User
from app.rls import set_org_context
from app.storage import delete_stored_file, get_stored_file, put_stored_file
from app.tenancy import require_org_member

_AVATAR_MIME_TYPES = {
    "image/jpeg": "jpg",
    "image/png": "png",
    "image/webp": "webp",
}
_AVATAR_MAX_BYTES = 2 * 1024 * 1024
_AVATAR_MAGIC = {
    "image/jpeg": b"\xff\xd8\xff",
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/webp": b"RIFF",
}


def avatar_url(user: User) -> str | None:
    """The authenticated own-avatar endpoint, or None (initial)."""
    if user.avatar_path is None:
        return None
    return "/auth/me/avatar"


def _validate_avatar(mime_type: str, data: bytes) -> str:
    mime = (mime_type or "").strip().lower()
    if mime not in _AVATAR_MIME_TYPES:
        raise ApiError(
            422,
            "validation_error",
            "Only JPEG, PNG or WebP photos are accepted.",
        )
    if not data:
        raise ApiError(422, "validation_error", "The photo is empty.")
    if len(data) > _AVATAR_MAX_BYTES:
        raise ApiError(
            422, "validation_error", "Photo is too large (max 2 MB)."
        )
    if mime == "image/webp":
        if not (data[:4] == b"RIFF" and data[8:12] == b"WEBP"):
            raise ApiError(
                422,
                "validation_error",
                "The file is not a valid WebP image.",
            )
    elif not data.startswith(_AVATAR_MAGIC[mime]):
        raise ApiError(
            422,
            "validation_error",
            "The file does not look like the image type it claims.",
        )
    return mime


async def _delete_stored_avatar(
    session: AsyncSession, organization_id: uuid.UUID, storage_key: str
) -> None:
    await set_org_context(session, organization_id)
    await delete_stored_file(
        session, organization_id=organization_id, storage_key=storage_key
    )


async def upload_avatar(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    mime_type: str,
    data: bytes,
) -> User:
    """Set/replace the caller's own avatar. Membership in the named
    organization is required (it owns the storage row); the role
    does not matter — it is the caller's own photo."""
    await require_org_member(session, user.id, organization_id)
    mime = _validate_avatar(mime_type, data)
    ext = _AVATAR_MIME_TYPES[mime]
    new_key = f"user_avatars/{user.id}.{ext}"
    old_key, old_org = user.avatar_path, user.avatar_organization_id
    await put_stored_file(
        session,
        organization_id=organization_id,
        kind="user_avatar",
        storage_key=new_key,
        mime_type=mime,
        data=data,
    )
    user.avatar_path = new_key
    user.avatar_organization_id = organization_id
    if old_key is not None and old_org is not None and (
        old_key != new_key or old_org != organization_id
    ):
        await _delete_stored_avatar(session, old_org, old_key)
        await set_org_context(session, organization_id)
    await log_audit(
        session,
        action="user.avatar_uploaded",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="user",
        target_id=user.id,
        details={"mime_type": mime},
    )
    await session.commit()
    await session.refresh(user)
    return user


async def get_avatar(
    session: AsyncSession, *, user: User
) -> tuple[bytes, str]:
    """The caller's own avatar bytes. 404 when none is set (or the
    stored bytes are gone) — the frontend keeps the initial."""
    if user.avatar_path is None or user.avatar_organization_id is None:
        raise ApiError(404, "not_found", "This user has no avatar.")
    await set_org_context(session, user.avatar_organization_id)
    ext = user.avatar_path.rsplit(".", 1)[-1].lower()
    mime = next(
        (m for m, e in _AVATAR_MIME_TYPES.items() if e == ext),
        "application/octet-stream",
    )
    found = await get_stored_file(
        session,
        organization_id=user.avatar_organization_id,
        storage_key=user.avatar_path,
        kind="user_avatar",
        mime_type=mime,
    )
    if found is None:
        raise ApiError(404, "not_found", "The avatar file is not available.")
    return found


async def delete_avatar(session: AsyncSession, *, user: User) -> User:
    """Remove the caller's own avatar. No avatar is a no-op."""
    if user.avatar_path is not None and user.avatar_organization_id is not None:
        old_key, old_org = user.avatar_path, user.avatar_organization_id
        user.avatar_path = None
        user.avatar_organization_id = None
        await _delete_stored_avatar(session, old_org, old_key)
        await log_audit(
            session,
            action="user.avatar_deleted",
            actor_user_id=user.id,
            organization_id=old_org,
            target_type="user",
            target_id=user.id,
            details={},
        )
        await session.commit()
        await session.refresh(user)
    return user

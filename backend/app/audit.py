"""Append-only audit log helper (SEC-DATA-05).

The application has no code path that updates or deletes audit rows.
Details never contain passwords, tokens, or secrets (SEC-LOG-02).
"""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import AuditLog


async def log_audit(
    session: AsyncSession,
    *,
    action: str,
    actor_user_id: uuid.UUID | None = None,
    organization_id: uuid.UUID | None = None,
    target_type: str | None = None,
    target_id: uuid.UUID | None = None,
    details: dict | None = None,
) -> AuditLog:
    row = AuditLog(
        action=action,
        actor_user_id=actor_user_id,
        organization_id=organization_id,
        target_type=target_type,
        target_id=target_id,
        details=details or {},
    )
    session.add(row)
    return row

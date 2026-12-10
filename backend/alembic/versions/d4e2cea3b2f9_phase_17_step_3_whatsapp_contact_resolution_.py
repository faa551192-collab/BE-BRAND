"""phase 17 step 3 whatsapp contact resolution + delivery integrity

Revision ID: d4e2cea3b2f9
Revises: f05435a18077
Create Date: 2026-12-09

Phase 17 Step 3 — WhatsApp contact resolution + delivery integrity.
See docs/PHASE17_STEP3_WHATSAPP.md for the policy; terms are
explained there at first use.

What changes:
- `students.parent_whatsapp_opted_in` (BOOLEAN, NOT NULL, default
  false): consent for WhatsApp messages sent to the bare
  `parent_phone` number on the student row. A bare number belongs
  to no user account, so no NotificationPreference row can cover
  it — the consent lives here, set by org staff when the parent
  agrees in person / at the center. Existing rows default to
  false: no consent on file = no WhatsApp to that number.
- `notification_deliveries` gains delivery-integrity columns:
  `attempts` (INT, NOT NULL, default 0 — every real send attempt
  is counted), `idempotency_key` (TEXT, unique — ``whatsapp:<id>``,
  so a retried job recognises a send that already happened instead
  of sending twice), `last_attempt_at` (when the last attempt
  started). Existing rows are backfilled with attempts 0 and their
  deterministic key.
- The `notification_deliveries` status check grows two values:
  'queued' (a delivery job is waiting in Redis) and 'delivered'
  (the provider later confirmed delivery via webhook — not built
  yet, reserved). Existing values are untouched.

RLS note: no new table, so no new policy. The backfill UPDATE on
notification_deliveries runs under the platform sentinel (FORCE
RLS hides every row from a context-less connection — same pattern
as the Step 2 migration).

Downgrade: drops the three delivery columns, restores the old
status check, drops the student consent column.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

# revision identifiers, used by Alembic.
revision: str = "d4e2cea3b2f9"
down_revision: Union[str, Sequence[str], None] = "f05435a18077"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"
_OLD_STATUSES = "'pending', 'sent', 'failed', 'skipped'"
_NEW_STATUSES = (
    "'pending', 'queued', 'sent', 'delivered', 'failed', 'skipped'"
)


def _set_platform_context() -> None:
    """Let this migration see every tenant row (Phase 15 pattern:
    FORCE RLS hides rows from a context-less connection)."""
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        f"'{_SENTINEL}', false)"
    )


def upgrade() -> None:
    """Upgrade schema."""
    _set_platform_context()
    # 1) Consent for the bare parent_phone number on the student row.
    op.add_column(
        "students",
        sa.Column(
            "parent_whatsapp_opted_in",
            sa.Boolean(),
            nullable=False,
            server_default="false",
        ),
    )
    # 2) Delivery-integrity columns on notification_deliveries.
    op.add_column(
        "notification_deliveries",
        sa.Column(
            "attempts", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.add_column(
        "notification_deliveries",
        sa.Column("idempotency_key", sa.Text(), nullable=True),
    )
    op.add_column(
        "notification_deliveries",
        sa.Column(
            "last_attempt_at",
            sa.DateTime(timezone=True),
            nullable=True,
        ),
    )
    # Backfill the deterministic key for rows that already exist.
    op.execute(
        "UPDATE notification_deliveries "
        "SET idempotency_key = 'whatsapp:' || notification_id::text "
        "WHERE idempotency_key IS NULL"
    )
    op.create_unique_constraint(
        "uq_notification_deliveries_idempotency_key",
        "notification_deliveries",
        ["idempotency_key"],
    )
    # 3) Status vocabulary grows 'queued' + 'delivered'.
    op.drop_constraint(
        "ck_notification_deliveries_status",
        "notification_deliveries",
        type_="check",
    )
    op.create_check_constraint(
        "ck_notification_deliveries_status",
        "notification_deliveries",
        sa.text(f"status IN ({_NEW_STATUSES})"),
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.drop_constraint(
        "ck_notification_deliveries_status",
        "notification_deliveries",
        type_="check",
    )
    op.create_check_constraint(
        "ck_notification_deliveries_status",
        "notification_deliveries",
        sa.text(f"status IN ({_OLD_STATUSES})"),
    )
    op.drop_constraint(
        "uq_notification_deliveries_idempotency_key",
        "notification_deliveries",
        type_="unique",
    )
    op.drop_column("notification_deliveries", "last_attempt_at")
    op.drop_column("notification_deliveries", "idempotency_key")
    op.drop_column("notification_deliveries", "attempts")
    op.drop_column("students", "parent_whatsapp_opted_in")

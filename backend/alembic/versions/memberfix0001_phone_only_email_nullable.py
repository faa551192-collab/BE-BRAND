"""Guarantee phone-only member accounts can have NULL email.

Production member creation failed for every fresh phone-only account
with a generic integrity conflict. Re-assert the phone-primary-login
schema change idempotently at the current head so any environment
whose email column drifted back to NOT NULL is repaired on deploy.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "memberfix0001"
down_revision: Union[str, Sequence[str], None] = "price000001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.execute("ALTER TABLE users ALTER COLUMN email DROP NOT NULL")
    op.execute(
        "ALTER TABLE trial_applications ALTER COLUMN email DROP NOT NULL"
    )


def downgrade() -> None:
    # Do not invent emails or break phone-only accounts on downgrade.
    pass

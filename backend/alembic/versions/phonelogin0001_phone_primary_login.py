"""Phone-primary login (owner Dec 13): email becomes optional.

users.email and trial_applications.email drop NOT NULL (unique stays
for users.email when present; Postgres unique allows many NULLs).
Existing users.phone values typed in Egyptian local forms are
normalized to E.164 where that does not collide with another row.
"""

from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "phonelogin0001"
down_revision: Union[str, Sequence[str], None] = "trialapp0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.alter_column("users", "email", existing_type=sa.Text(), nullable=True)
    op.alter_column(
        "trial_applications", "email", existing_type=sa.Text(), nullable=True
    )
    # Normalize local Egyptian numbers 01xxxxxxxxx -> +201xxxxxxxxx,
    # skipping any that would collide with an existing normalized row.
    op.execute(
        """
        UPDATE users u SET phone = '+20' || substring(u.phone FROM 2)
        WHERE u.phone ~ '^01[0125][0-9]{8}$'
          AND NOT EXISTS (
            SELECT 1 FROM users o
            WHERE o.id <> u.id
              AND o.phone = '+20' || substring(u.phone FROM 2)
          )
        """
    )
    op.execute(
        """
        UPDATE users u SET phone = '+' || substring(u.phone FROM 3)
        WHERE u.phone ~ '^0020[0-9]{10}$'
          AND NOT EXISTS (
            SELECT 1 FROM users o
            WHERE o.id <> u.id
              AND o.phone = '+' || substring(u.phone FROM 3)
          )
        """
    )


def downgrade() -> None:
    # Phone-only accounts have no email; downgrade cannot restore
    # NOT NULL without inventing addresses, so only re-tighten when
    # no NULLs exist (fails loudly otherwise, by design).
    op.alter_column("users", "email", existing_type=sa.Text(), nullable=False)
    op.alter_column(
        "trial_applications", "email", existing_type=sa.Text(), nullable=False
    )

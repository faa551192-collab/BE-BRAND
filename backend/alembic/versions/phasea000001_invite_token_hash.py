"""Phase A security M1: hash student invite tokens at rest.

student_invites.token (raw, redeemable from a DB/backup leak)
becomes student_invites.token_hash (SHA-256 hex, same scheme as
refresh/reset tokens in app.security.hash_token). Existing rows
are hashed in place, so invite links already sent keep working:
redemption now hashes the presented token and compares hashes.
The raw token is shown only in the create response from now on.
"""

import hashlib
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa

revision: str = "phasea000001"
down_revision: Union[str, Sequence[str], None] = "phonelogin0001"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

_SENTINEL = "00000000-0000-0000-0000-000000000000"


def upgrade() -> None:
    # FORCE RLS is on student_invites; the platform sentinel lets
    # this migration's transaction see every tenant row (same
    # pattern as s5code000001).
    op.execute(
        "SELECT set_config("
        "'app.current_org_id', "
        f"'{_SENTINEL}', false)"
    )
    op.drop_constraint(
        "uq_student_invites_token", "student_invites", type_="unique"
    )
    op.alter_column(
        "student_invites",
        "token",
        new_column_name="token_hash",
        existing_type=sa.Text(),
        existing_nullable=False,
    )
    bind = op.get_bind()
    rows = bind.execute(
        sa.text("SELECT id, token_hash FROM student_invites")
    ).fetchall()
    for row_id, raw in rows:
        digest = hashlib.sha256(raw.encode("utf-8")).hexdigest()
        bind.execute(
            sa.text(
                "UPDATE student_invites SET token_hash = :digest "
                "WHERE id = :id"
            ),
            {"digest": digest, "id": row_id},
        )
    op.create_unique_constraint(
        "uq_student_invites_token_hash",
        "student_invites",
        ["token_hash"],
    )


def downgrade() -> None:
    # Hashes cannot be reversed: after a downgrade the column holds
    # hashes where old code expects raw tokens, so pre-existing
    # invite links stop redeeming (new invites work). Rename back
    # so the old code at least runs; re-issue invites if needed.
    op.drop_constraint(
        "uq_student_invites_token_hash", "student_invites", type_="unique"
    )
    op.alter_column(
        "student_invites",
        "token_hash",
        new_column_name="token",
        existing_type=sa.Text(),
        existing_nullable=False,
    )
    op.create_unique_constraint(
        "uq_student_invites_token", "student_invites", ["token"]
    )

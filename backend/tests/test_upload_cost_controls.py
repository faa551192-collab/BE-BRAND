"""Upload cost controls (Dec 13): image compression, plan storage
budget, homework retention hook."""

import io
import random
from datetime import datetime, timedelta, timezone

import pytest
from PIL import Image

from tests.helpers import make_org


def _photo_bytes(w=3000, h=2000, fmt="JPEG"):
    # Noisy photo-like image: compresses like a real phone photo.
    rnd = random.Random(42)
    img = Image.frombytes(
        "RGB", (w, h), bytes(rnd.randrange(256) for _ in range(w * h * 3))
    )
    out = io.BytesIO()
    img.save(out, format=fmt, quality=95)
    return out.getvalue()


def test_compress_image_resizes_and_shrinks():
    from app.storage import compress_image

    data = _photo_bytes()
    compressed, mime = compress_image(data, "image/jpeg", "student_photo")
    assert mime == "image/jpeg"
    assert len(compressed) < len(data) // 2
    with Image.open(io.BytesIO(compressed)) as img:
        assert max(img.size) <= 800


def test_compress_image_keeps_alpha_png_and_skips_pdf():
    from app.storage import compress_image

    img = Image.new("RGBA", (2000, 1000), (255, 0, 0, 128))
    out = io.BytesIO()
    img.save(out, format="PNG")
    compressed, mime = compress_image(out.getvalue(), "image/png", "logo")
    assert mime == "image/png"
    with Image.open(io.BytesIO(compressed)) as resized:
        assert max(resized.size) <= 1024
        assert resized.mode == "RGBA"

    pdf = b"%PDF-1.4 fake"
    assert compress_image(pdf, "application/pdf", "homework") == (
        pdf, "application/pdf",
    )
    junk = b"not an image"
    assert compress_image(junk, "image/png", "logo") == (junk, "image/png")


async def test_plan_storage_limit_blocks_paid_org(session):
    from app.errors import ApiError
    from app.models import Subscription, SubscriptionPlan
    from app.storage import put_stored_file

    org = await make_org(session)
    plan = SubscriptionPlan(
        name="Tiny", slug=f"tiny-{org.id.hex[:8]}", max_storage_mb=1,
    )
    session.add(plan)
    await session.flush()
    session.add(Subscription(
        organization_id=org.id, plan_id=plan.id, status="active",
    ))
    await session.flush()

    # ~600 KB PDF fits; a second one busts the 1 MB budget.
    await put_stored_file(
        session, organization_id=org.id, kind="homework",
        storage_key="a.pdf", mime_type="application/pdf",
        data=b"x" * 600_000,
    )
    with pytest.raises(ApiError) as exc:
        await put_stored_file(
            session, organization_id=org.id, kind="homework",
            storage_key="b.pdf", mime_type="application/pdf",
            data=b"x" * 600_000,
        )
    assert exc.value.status_code == 422
    assert exc.value.code == "plan_limit_reached"
    # Replacing the same key with a similar size still fits (delta).
    await put_stored_file(
        session, organization_id=org.id, kind="homework",
        storage_key="a.pdf", mime_type="application/pdf",
        data=b"y" * 700_000,
    )


async def test_trial_org_storage_unlimited(session):
    from app.models import Subscription, SubscriptionPlan
    from app.storage import put_stored_file

    org = await make_org(session)
    plan = SubscriptionPlan(
        name="TinyTrial", slug=f"tt-{org.id.hex[:8]}", max_storage_mb=1,
    )
    session.add(plan)
    await session.flush()
    session.add(Subscription(
        organization_id=org.id, plan_id=plan.id, status="trial",
        trial_ends_at=datetime.now(timezone.utc) + timedelta(days=30),
    ))
    await session.flush()
    row = await put_stored_file(
        session, organization_id=org.id, kind="homework",
        storage_key="big.pdf", mime_type="application/pdf",
        data=b"x" * 2_000_000,
    )
    assert row.size_bytes == 2_000_000


async def test_homework_retention_hook(session):
    from sqlalchemy import select

    from app.models import StoredFile
    from app.storage import purge_expired_homework_files, put_stored_file

    org = await make_org(session)
    old = await put_stored_file(
        session, organization_id=org.id, kind="homework",
        storage_key="old.pdf", mime_type="application/pdf", data=b"x" * 100,
    )
    await put_stored_file(
        session, organization_id=org.id, kind="homework",
        storage_key="new.pdf", mime_type="application/pdf", data=b"x" * 100,
    )
    old.created_at = datetime.now(timezone.utc) - timedelta(days=400)
    await session.flush()

    # Default (0 = keep forever) is a no-op.
    assert await purge_expired_homework_files(session, retention_days=0) == 0
    # Opt-in purge removes only the expired bytes.
    assert await purge_expired_homework_files(session, retention_days=365) == 1
    keys = (
        await session.execute(
            select(StoredFile.storage_key).where(
                StoredFile.organization_id == org.id
            )
        )
    ).scalars().all()
    assert keys == ["new.pdf"]

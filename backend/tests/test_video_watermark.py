"""Phase 17 Step 6 — Burned-in ffmpeg video watermark (D-05).

Pins the Step 6 contract (docs/PHASE17_STEP6_WATERMARK.md):
- Upload transcodes the video with ffmpeg and burns
  ``BE BRAND | <org-slug>`` into the pixels; only the watermarked
  MP4 is stored, and the stream serves exactly those bytes.
- The watermark is verified on REAL pixels, not by trusting the
  ffmpeg exit code: the bottom-right frame region (where the text
  is drawn) differs strongly between the original and the stored
  file, while a control region barely differs (re-encode noise).
- A file ffmpeg cannot decode is rejected (422) and leaves no
  material row and no file on disk; the original bytes are never
  served un-watermarked.
- The flaky-test fix (test_tampered_token_rejected) is pinned by
  repetition: the fixed middle-character tamper is asserted 50x
  in-process here, and the test is also run 10x in a row by the
  step's verification run.
"""

import io
import subprocess
import uuid

import pytest

from app.core import _storage_root
from app.signed_urls import sign_watch_token, verify_watch_token
from app.video_watermark import (
    WatermarkError,
    build_watermark_text,
    burn_watermark,
    probe_video,
)
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    ffmpeg_available,
    make_test_video_bytes,
    org_with_roles,
    _reset_rate_limiter,  # noqa: F401
)

pytestmark = pytest.mark.skipif(
    not ffmpeg_available(), reason="ffmpeg not installed"
)


# --- frame comparison (pure stdlib: raw RGB24 via ffmpeg) ----------

def _first_frame_rgb(path, width=320, height=240) -> bytes:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-frames:v", "1",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        capture_output=True, timeout=60, check=True,
    ).stdout
    assert len(raw) == width * height * 3, len(raw)
    return raw


def _mean_abs_diff(a, b, x0, y0, x1, y1, width=320) -> float:
    total = 0
    n = 0
    for y in range(y0, y1):
        for x in range(x0, x1):
            i = (y * width + x) * 3
            for c in range(3):
                total += abs(a[i + c] - b[i + c])
                n += 1
    return total / n


def _assert_watermarked(original_path, watermarked_path) -> None:
    """The watermark text sits bottom-right; that region must
    differ strongly, while a top-left control region must barely
    differ (re-encode noise only)."""
    orig = _first_frame_rgb(original_path)
    marked = _first_frame_rgb(watermarked_path)
    assert orig != marked
    watermark_region = _mean_abs_diff(orig, marked, 200, 200, 320, 240)
    control_region = _mean_abs_diff(orig, marked, 0, 0, 120, 40)
    assert watermark_region > 10, watermark_region
    assert control_region < 3, control_region
    assert watermark_region > 10 * control_region


# --- unit tests (ffmpeg functions, no DB) ----------------------------

def test_build_watermark_text():
    assert build_watermark_text("be-brand-demo") == "BE BRAND | be-brand-demo"
    # Anything outside the slug alphabet is stripped, so the text
    # can never carry a character drawtext cannot render.
    assert build_watermark_text("  Weird_Slug!  ") == "BE BRAND | weird-slug"
    assert build_watermark_text("") == "BE BRAND | be-brand"
    # Arabic is NOT burned in (see the module docstring): it is
    # stripped to hyphens, never rendered as tofu.
    assert "م" not in build_watermark_text("مصطفى")


def test_probe_video_real_video(tmp_path):
    src = tmp_path / "in.mp4"
    src.write_bytes(make_test_video_bytes())
    info = probe_video(src)
    assert info["duration_seconds"] == 2
    assert info["width"] == 320
    assert info["height"] == 240


def test_probe_video_rejects_fake_bytes(tmp_path):
    src = tmp_path / "fake.mp4"
    src.write_bytes(b"fake-video-bytes" * 100)
    with pytest.raises(WatermarkError) as excinfo:
        probe_video(src)
    assert excinfo.value.http_status == 422


def test_burn_watermark_output_is_really_watermarked(tmp_path):
    src = tmp_path / "in.mp4"
    src.write_bytes(make_test_video_bytes())
    dst = tmp_path / "out.mp4"
    burn_watermark(src, dst, "BE BRAND | be-brand-demo")
    assert dst.is_file() and dst.stat().st_size > 0
    assert dst.read_bytes() != src.read_bytes()
    assert b"ftyp" in dst.read_bytes()[:12]
    info = probe_video(dst)
    assert info["duration_seconds"] == 2
    _assert_watermarked(src, dst)


def test_burn_watermark_rejects_bad_video(tmp_path):
    src = tmp_path / "fake.mp4"
    src.write_bytes(b"fake-video-bytes" * 100)
    dst = tmp_path / "out.mp4"
    with pytest.raises(WatermarkError) as excinfo:
        burn_watermark(src, dst, "BE BRAND | be-brand-demo")
    assert excinfo.value.http_status == 422
    assert not dst.exists()


# --- fixed tamper, pinned by repetition ------------------------------

def test_tampered_signature_rejected_repeatedly():
    """The Step 5 flaky-test fix, pinned: flip a MIDDLE signature
    character 50 times — it must be rejected every single time.
    (The old last-character flip accepted 11/200 tampered tokens.)"""
    for _ in range(50):
        token = sign_watch_token(uuid.uuid4(), uuid.uuid4(), uuid.uuid4())
        body, sig = token.split(".", 1)
        mid = len(sig) // 2
        flipped = "A" if sig[mid] != "A" else "B"
        with pytest.raises(ValueError):
            verify_watch_token(
                f"{body}.{sig[:mid]}{flipped}{sig[mid + 1:]}"
            )


# --- upload integration (real HTTP + real DB) ------------------------

async def _upload(client, tokens, org_id, *, data, mime="video/mp4"):
    return await client.post(
        f"/api/v1/learning-materials/upload?organization_id={org_id}",
        files={"file": ("lesson1.mp4", io.BytesIO(data), mime)},
        data={"title": "Lesson 1"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )


@pytest.mark.asyncio
async def test_upload_burns_watermark_end_to_end(session, client, tmp_path):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    uploaded = make_test_video_bytes()
    orig = tmp_path / "orig.mp4"
    orig.write_bytes(uploaded)

    r = await _upload(client, tokens, org.id, data=uploaded)
    assert r.status_code == 201, r.text
    material = r.json()
    assert material["mime_type"] == "video/mp4"
    assert material["duration_seconds"] == 2

    stored = _storage_root() / str(org.id) / f"{material['id']}.mp4"
    assert stored.is_file()
    assert material["file_size_bytes"] == stored.stat().st_size
    assert stored.read_bytes() != uploaded
    _assert_watermarked(orig, stored)

    # The stream serves exactly the watermarked bytes.
    st = auth_headers(tokens["ORGANIZATION_OWNER"])
    r = await client.get(
        f"/api/v1/learning-materials/{material['id']}/watch"
        f"?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    r = await client.get(r.json()["watch_url"])
    assert r.status_code == 200, r.text
    assert r.content == stored.read_bytes()


@pytest.mark.asyncio
async def test_upload_rejects_undecodable_video(session, client):
    """Fake bytes with a video MIME type: 422, no material row,
    no file on disk — nothing un-watermarked is ever served."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    r = await _upload(
        client, tokens, org.id, data=b"fake-video-bytes" * 100
    )
    assert r.status_code == 422, r.text
    assert r.json()["error"]["code"] == "video_processing_error"

    r = await client.get(
        f"/api/v1/learning-materials?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0
    org_dir = _storage_root() / str(org.id)
    assert not org_dir.exists() or not list(org_dir.glob("*.mp4"))

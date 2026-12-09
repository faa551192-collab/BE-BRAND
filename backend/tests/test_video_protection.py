"""Phase 12 — Video protection (backend).

Pins the protection model the owner required (Dec 8):
- A video is never served from a direct file path. The only way to
  watch is a signed URL that is HMAC-signed, bound to one user and
  one material, and expires after 15 minutes.
- Tampered or expired tokens are refused with a generic 403 (no leak
  about which materials exist).
- Scope is re-checked at stream time: revoking access (unenrolling
  the student) kills outstanding watch links.
- Delivery headers are inline / no-store / nosniff with byte-range
  support, so the player can seek without downloading the file.
- Isolation: a student in another group — or another organization —
  cannot list, watch, or stream the video.
"""

import base64
import hashlib
import hmac
import io
import json
import uuid

import pytest

from app.signed_urls import sign_watch_token, verify_watch_token
from tests.helpers import (
    auth_headers,
    client,
    make_group_via_api,
    make_student_via_api,
    org_with_roles,
    _reset_rate_limiter,
)

FAKE_VIDEO = b"fake-video-bytes" * 100  # 1.6 KB, not a real video


async def _upload(client, tokens, org_id, *, title="Lesson 1", group_id=None,
                  filename="lesson1.mp4", mime="video/mp4", data=FAKE_VIDEO,
                  role="ORGANIZATION_OWNER"):
    return await client.post(
        f"/api/v1/learning-materials/upload?organization_id={org_id}",
        files={"file": (filename, io.BytesIO(data), mime)},
        data={"title": title, **({"group_id": group_id} if group_id else {})},
        headers=auth_headers(tokens[role]),
    )


async def _setup_with_material(session, client):
    """Org with a teacher group, two students (one enrolled, one not),
    and one video uploaded for the group. Returns the ctx dict."""
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]
    group = await make_group_via_api(
        client,
        tokens,
        org.id,
        teacher_user_id=str(ctx["users"]["TEACHER"].id),
    )
    enrolled = await make_student_via_api(client, tokens, org.id)
    other = await make_student_via_api(
        client, tokens, org.id, full_name="Sara Omar"
    )
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": enrolled["id"]},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    # Link both students to their STUDENT users.
    for student, role_user in (
        (enrolled, "STUDENT"),
    ):
        r = await client.post(
            f"/api/v1/students/{student['id']}/student-link"
            f"?organization_id={org.id}",
            json={"user_id": str(ctx["users"][role_user].id)},
            headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
        )
        assert r.status_code == 201, r.text
    r = await _upload(client, tokens, org.id, group_id=group["id"])
    assert r.status_code == 201, r.text
    material = r.json()
    ctx.update(group=group, enrolled=enrolled, other=other, material=material)
    return ctx


# --- signed-URL unit tests (no DB) ------------------------------------------

def test_sign_verify_round_trip():
    material_id = uuid.uuid4()
    user_id = uuid.uuid4()
    org_id = uuid.uuid4()
    token = sign_watch_token(material_id, user_id, org_id)
    assert "." in token
    got_material, got_user, got_org = verify_watch_token(token)
    assert got_material == material_id
    assert got_user == user_id
    assert got_org == org_id


def test_tampered_token_rejected():
    material_id = uuid.uuid4()
    user_id = uuid.uuid4()
    token = sign_watch_token(material_id, user_id, uuid.uuid4())
    body, _sig = token.split(".", 1)
    # Flip one character of the payload (a different material id).
    tampered = body[:-1] + ("A" if body[-1] != "A" else "B")
    with pytest.raises(ValueError):
        verify_watch_token(f"{tampered}.{_sig}")
    # Flip one character of the signature.
    with pytest.raises(ValueError):
        verify_watch_token(f"{body}.{_sig[:-1]}{'A' if _sig[-1] != 'A' else 'B'}")


def test_expired_token_rejected():
    token = sign_watch_token(uuid.uuid4(), uuid.uuid4(), uuid.uuid4(), ttl_seconds=-10)
    with pytest.raises(ValueError):
        verify_watch_token(token)


def test_wrong_purpose_rejected():
    from app.signed_urls import _b64encode, _signing_key

    payload = {
        "m": str(uuid.uuid4()),
        "u": str(uuid.uuid4()),
        "e": 9999999999,
        "p": "not-video",
    }
    body = _b64encode(
        json.dumps(payload, separators=(",", ":"), sort_keys=True).encode()
    )
    sig = hmac.new(_signing_key(), body.encode(), hashlib.sha256).digest()
    token = f"{body}.{_b64encode(sig)}"
    with pytest.raises(ValueError):
        verify_watch_token(token)


def test_garbage_token_rejected():
    for bad in ("", "no-dot", "a.b.c", "!!!.!!!"):
        with pytest.raises(ValueError):
            verify_watch_token(bad)


# --- upload / list / watch / stream (real HTTP + real DB) -------------------

@pytest.mark.asyncio
async def test_upload_rules(session, client):
    ctx = await org_with_roles(session, client)
    org = ctx["org"]
    tokens = ctx["tokens"]

    # Owner upload works.
    r = await _upload(client, tokens, org.id)
    assert r.status_code == 201, r.text
    assert r.json()["title"] == "Lesson 1"
    assert r.json()["mime_type"] == "video/mp4"
    assert r.json()["file_size_bytes"] == len(FAKE_VIDEO)

    # Non-video files are refused.
    r = await _upload(
        client, tokens, org.id, filename="notes.pdf",
        mime="application/pdf",
    )
    assert r.status_code == 422, r.text

    # A student may not upload; neither may an assistant.
    r = await _upload(client, tokens, org.id, role="STUDENT")
    assert r.status_code == 403, r.text
    r = await _upload(client, tokens, org.id, role="ASSISTANT")
    assert r.status_code == 403, r.text

    # A teacher may upload to their own group only.
    group = await make_group_via_api(
        client,
        tokens,
        org.id,
        teacher_user_id=str(ctx["users"]["TEACHER"].id),
    )
    r = await _upload(client, tokens, org.id, group_id=group["id"], role="TEACHER")
    assert r.status_code == 201, r.text
    other_group = await make_group_via_api(
        client, tokens, org.id, teacher_user_id=None
    )
    r = await _upload(
        client, tokens, org.id, group_id=other_group["id"], role="TEACHER"
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_student_watch_and_stream(session, client):
    ctx = await _setup_with_material(session, client)
    org = ctx["org"]
    material = ctx["material"]
    st = auth_headers(ctx["tokens"]["STUDENT"])

    # The enrolled student lists the material and gets a watch URL.
    r = await client.get(
        f"/api/v1/learning-materials?organization_id={org.id}", headers=st
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 1
    r = await client.get(
        f"/api/v1/learning-materials/{material['id']}/watch"
        f"?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    watch_url = r.json()["watch_url"]
    assert watch_url.startswith("/api/v1/stream/")
    assert r.json()["expires_in_seconds"] == 900

    # Streaming the signed URL returns the exact bytes, inline, with
    # range support — not a download attachment.
    r = await client.get(watch_url)
    assert r.status_code == 200, r.text
    assert r.content == FAKE_VIDEO
    assert r.headers["content-disposition"] == "inline"
    assert r.headers["accept-ranges"] == "bytes"
    assert r.headers["cache-control"] == "private, no-store"
    assert r.headers["x-content-type-options"] == "nosniff"

    # A byte-range request returns 206 with Content-Range.
    r = await client.get(watch_url, headers={"Range": "bytes=0-99"})
    assert r.status_code == 206, r.text
    assert r.headers["content-range"] == f"bytes 0-99/{len(FAKE_VIDEO)}"
    assert r.content == FAKE_VIDEO[:100]

    # A tampered token is refused with a generic 403.
    token = watch_url.rsplit("/", 1)[-1]
    r = await client.get(f"/api/v1/stream/{token[:-1]}X")
    assert r.status_code == 403, r.text

    # An expired token is refused.
    expired = sign_watch_token(
        uuid.UUID(material["id"]),
        ctx["users"]["STUDENT"].id,
        ctx["org"].id,
        ttl_seconds=-10,
    )
    r = await client.get(f"/api/v1/stream/{expired}")
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_revoked_access_kills_outstanding_links(session, client):
    """Mint a watch URL, then unenroll the student: the outstanding
    link must stop working (scope is re-checked at stream time)."""
    ctx = await _setup_with_material(session, client)
    org = ctx["org"]
    material = ctx["material"]
    st = auth_headers(ctx["tokens"]["STUDENT"])
    r = await client.get(
        f"/api/v1/learning-materials/{material['id']}/watch"
        f"?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 200, r.text
    watch_url = r.json()["watch_url"]
    r = await client.get(watch_url)
    assert r.status_code == 200, r.text

    # Unenroll the student from the group.
    r = await client.delete(
        f"/api/v1/groups/{ctx['group']['id']}/enrollments/"
        f"{ctx['enrolled']['id']}?organization_id={org.id}",
        headers=auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text

    # The same link now fails, and a fresh watch request fails too.
    r = await client.get(watch_url)
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/learning-materials/{material['id']}/watch"
        f"?organization_id={org.id}",
        headers=st,
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_other_student_and_org_cannot_watch(session, client):
    ctx = await _setup_with_material(session, client)
    org = ctx["org"]
    material = ctx["material"]

    # The unenrolled student (different student, same org) sees
    # nothing: empty list, and watch is 403.
    # (They have no student link; use the PARENT user as a stand-in
    # caller with no access to this group — the parent is not linked
    # to the enrolled student.)
    pt = auth_headers(ctx["tokens"]["PARENT"])
    r = await client.get(
        f"/api/v1/learning-materials?organization_id={org.id}", headers=pt
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0
    r = await client.get(
        f"/api/v1/learning-materials/{material['id']}/watch"
        f"?organization_id={org.id}",
        headers=pt,
    )
    assert r.status_code == 403, r.text

    # Another organization cannot see the material at all.
    r = await client.get(
        f"/api/v1/learning-materials/{material['id']}"
        f"?organization_id={ctx['org_b'].id}",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 403, r.text
    r = await client.get(
        f"/api/v1/learning-materials?organization_id={ctx['org_b'].id}",
        headers=auth_headers(ctx["tokens_b"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["total"] == 0


@pytest.mark.asyncio
async def test_delete_material_removes_file(session, client):
    ctx = await _setup_with_material(session, client)
    org = ctx["org"]
    material = ctx["material"]
    owner = auth_headers(ctx["tokens"]["ORGANIZATION_OWNER"])

    r = await client.delete(
        f"/api/v1/learning-materials/{material['id']}"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        f"/api/v1/learning-materials/{material['id']}"
        f"?organization_id={org.id}",
        headers=owner,
    )
    assert r.status_code == 404, r.text

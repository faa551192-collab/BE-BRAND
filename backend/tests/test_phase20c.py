"""Phase 20C — homework file uploads + lesson video sources + watch
tracking (plan items 11, 12).

- Homework file submit: photo/PDF only, 10 MB cap, STUDENT only,
  graded submission is final (422), re-upload replaces the file,
  text answer is kept alongside the file, teacher downloads the file
  inline and grades it, grade lands in the student file.
- Lesson links: Drive / YouTube validation + canonical embed URLs,
  watch URL refused for links (422), other-group teacher / student
  cannot create links, delete removes link rows.
- Watch tracking: union of played segments (skips never count),
  high-speed flag above 1.5x, validation (start<end, end within
  duration, rate range), STUDENT-only reporting, progress scoping
  (own / linked child / staff), cross-org 403.
- URL parsers are unit-tested directly (no DB).
"""

import io
import uuid
from datetime import date, timedelta

import pytest

from app.core import (
    _embed_url_for,
    _parse_drive_url,
    _parse_youtube_url,
    _watch_union_seconds,
)
from tests.helpers import (
    auth_headers,
    client,  # noqa: F401
    ffmpeg_available,
    login,  # noqa: F401
    make_branch,
    make_group_via_api,
    make_member,
    make_student_via_api,
    make_test_video_bytes,
    make_user,
    org_with_roles,
    unique_email,
    _reset_rate_limiter,  # noqa: F401
)

PNG_BYTES = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\x0f\x00"
    b"\x00\x01\x01\x00\x05\x18\xd8N\x00\x00\x00\x00IEND\xaeB`\x82"
)
PDF_BYTES = b"%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"


def _hw_url(org_id: uuid.UUID) -> str:
    return f"/api/v1/homework?organization_id={org_id}"


def _subs_url(org_id: uuid.UUID, homework_id) -> str:
    return f"/api/v1/homework/{homework_id}/submissions?organization_id={org_id}"


def _file_url(org_id: uuid.UUID, homework_id) -> str:
    return (
        f"/api/v1/homework/{homework_id}/submissions/file"
        f"?organization_id={org_id}"
    )


def _download_url(org_id, homework_id, student_id) -> str:
    return (
        f"/api/v1/homework/{homework_id}/submissions/{student_id}/file"
        f"?organization_id={org_id}"
    )


def _grade_url(org_id, homework_id, student_id) -> str:
    return (
        f"/api/v1/homework/{homework_id}/submissions/{student_id}"
        f"?organization_id={org_id}"
    )


def _mat_url(org_id: uuid.UUID) -> str:
    return f"/api/v1/learning-materials?organization_id={org_id}"


def _segments_url(org_id, material_id) -> str:
    return (
        f"/api/v1/learning-materials/{material_id}/watch-segments"
        f"?organization_id={org_id}"
    )


def _progress_url(org_id, material_id, student_id=None) -> str:
    q = f"?organization_id={org_id}"
    if student_id:
        q += f"&student_id={student_id}"
    return f"/api/v1/learning-materials/{material_id}/watch-progress{q}"


def _future(days: int = 7) -> str:
    return (date.today() + timedelta(days=days)).isoformat()


async def _enroll(client, tokens, org_id, group_id, student_id):
    r = await client.post(
        f"/api/v1/groups/{group_id}/enrollments?organization_id={org_id}",
        json={"student_id": str(student_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text


async def _link_student(client, tokens, org_id, student_id, user_id):
    r = await client.post(
        f"/api/v1/students/{student_id}/student-link?organization_id={org_id}",
        json={"user_id": str(user_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text


async def _link_guardian(client, tokens, org_id, student_id, parent_id):
    r = await client.post(
        f"/api/v1/students/{student_id}/guardians?organization_id={org_id}",
        json={"parent_user_id": str(parent_id)},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text


async def _setup(client, session):
    """Org with a teacher group + enrolled student (linked) + parent,
    and a second org for isolation proofs."""
    setup = await org_with_roles(session, client)
    org = setup["org"]
    branch = await make_branch(session, org=org, name="Manty")
    group = await make_group_via_api(
        client,
        setup["tokens"],
        org.id,
        teacher_user_id=str(setup["users"]["TEACHER"].id),
        branch_id=str(branch.id),
    )
    s1 = await make_student_via_api(client, setup["tokens"], org.id)
    await _enroll(client, setup["tokens"], org.id, group["id"], s1["id"])
    await _link_student(
        client, setup["tokens"], org.id, s1["id"],
        setup["users"]["STUDENT"].id,
    )
    await _link_guardian(
        client, setup["tokens"], org.id, s1["id"],
        setup["users"]["PARENT"].id,
    )
    other = await org_with_roles(session, client)
    setup.update({"group": group, "s1": s1, "other": other})
    return setup


async def _create_homework(client, tokens, org_id, group_id):
    r = await client.post(
        _hw_url(org_id),
        json={
            "group_id": group_id,
            "title": "Write 10 sentences",
            "description": "Use the present simple.",
            "due_date": _future(),
            "total_marks": 10,
        },
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 201, r.text
    return r.json()


async def _upload_file(client, tokens, org_id, hw_id, *, role="STUDENT",
                       filename="homework.png", mime="image/png",
                       data=PNG_BYTES):
    return await client.post(
        _file_url(org_id, hw_id),
        files={"file": (filename, io.BytesIO(data), mime)},
        headers=auth_headers(tokens[role]),
    )


async def _create_link(client, tokens, org_id, *, role="ORGANIZATION_OWNER",
                       source_type="youtube",
                       source_url="https://www.youtube.com/watch?v=dQw4w9WgXcQ",
                       group_id=None, title="Lesson link"):
    payload = {"title": title, "source_type": source_type,
               "source_url": source_url}
    if group_id:
        payload["group_id"] = group_id
    return await client.post(
        f"/api/v1/learning-materials/link?organization_id={org_id}",
        json=payload,
        headers=auth_headers(tokens[role]),
    )


async def _upload_video(client, tokens, org_id, group_id=None):
    files = {"file": ("lesson1.mp4", io.BytesIO(make_test_video_bytes()),
                      "video/mp4")}
    data = {"title": "Lesson 1"}
    if group_id:
        data["group_id"] = group_id
    return await client.post(
        f"/api/v1/learning-materials/upload?organization_id={org_id}",
        files=files, data=data,
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )


# --- URL parsers (unit, no DB) -----------------------------------------------


def test_youtube_url_parsing():
    assert _parse_youtube_url(
        "https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert _parse_youtube_url(
        "https://youtu.be/dQw4w9WgXcQ?t=30") == "dQw4w9WgXcQ"
    assert _parse_youtube_url(
        "https://www.youtube.com/embed/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert _parse_youtube_url(
        "https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert _parse_youtube_url("https://www.youtube.com/watch?v=short") is None
    assert _parse_youtube_url("https://example.com/watch?v=dQw4w9WgXcQ") is None
    assert _parse_youtube_url("not a url") is None
    embed = _embed_url_for(
        "youtube", "https://www.youtube.com/watch?v=dQw4w9WgXcQ")
    assert embed == (
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
        "?rel=0&modestbranding=1"
    )


def test_drive_url_parsing():
    assert _parse_drive_url(
        "https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOp/view?usp=sharing"
    ) == "1AbC2dEfGhIjKlMnOp"
    assert _parse_drive_url(
        "https://drive.google.com/open?id=1AbC2dEfGhIjKlMnOp") == "1AbC2dEfGhIjKlMnOp"
    assert _parse_drive_url("https://drive.google.com/drive/folders/xyz") is None
    assert _parse_drive_url("https://example.com/file/d/abc") is None
    assert _embed_url_for(
        "drive",
        "https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOp/view",
    ) == "https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOp/preview"
    assert _embed_url_for("upload", None) is None


def test_watch_union_seconds():
    # Overlapping plays count once; skipped parts never count.
    assert _watch_union_seconds([(0, 1), (0.5, 1.5)]) == pytest.approx(1.5)
    assert _watch_union_seconds([(0, 0.5), (1.5, 2.0)]) == pytest.approx(1.0)
    assert _watch_union_seconds([(0, 2), (0.5, 1)]) == pytest.approx(2.0)
    assert _watch_union_seconds([]) == 0.0
    assert _watch_union_seconds([(2, 3), (0, 1)]) == pytest.approx(2.0)


# --- homework file uploads ---------------------------------------------------


@pytest.mark.asyncio
async def test_homework_file_upload_download_grade_and_student_file(
    session, client
):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    hw = await _create_homework(client, tokens, org.id, setup["group"]["id"])
    st = auth_headers(tokens["STUDENT"])
    teacher = auth_headers(tokens["TEACHER"])

    # Text submission first, then a photo ADDS to it (text is kept).
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "My ten sentences."},
        headers=st,
    )
    assert r.status_code == 201, r.text
    assert r.json()["file_available"] is False

    r = await _upload_file(client, tokens, org.id, hw["id"])
    assert r.status_code == 201, r.text
    sub = r.json()
    assert sub["file_available"] is True
    assert sub["file_mime_type"] == "image/png"
    assert sub["file_original_name"] == "homework.png"
    assert sub["file_size_bytes"] == len(PNG_BYTES)
    assert sub["content"] == "My ten sentences."
    assert sub["status"] == "submitted"

    # Teacher opens the image inline and grades it.
    r = await client.get(
        _download_url(org.id, hw["id"], setup["s1"]["id"]), headers=teacher
    )
    assert r.status_code == 200, r.text
    assert r.content == PNG_BYTES
    assert r.headers["content-type"].startswith("image/png")
    assert "inline" in r.headers["content-disposition"]

    # Gap wave: a second upload APPENDS (same submission row, both
    # files kept); the legacy download serves the latest file.
    r = await _upload_file(
        client, tokens, org.id, hw["id"], filename="hw.pdf",
        mime="application/pdf", data=PDF_BYTES,
    )
    assert r.status_code == 201, r.text
    assert r.json()["id"] == sub["id"]
    assert [f["mime_type"] for f in r.json()["files"]] == [
        "image/png", "application/pdf",
    ]
    r = await client.get(
        _download_url(org.id, hw["id"], setup["s1"]["id"]), headers=teacher
    )
    assert r.content == PDF_BYTES

    # Grade is final; the grade + file flag land in the student file.
    r = await client.patch(
        _grade_url(org.id, hw["id"], setup["s1"]["id"]),
        json={"grade": 9, "feedback": "Good handwriting."},
        headers=teacher,
    )
    assert r.status_code == 200, r.text
    assert r.json()["status"] == "graded"
    assert r.json()["file_available"] is True

    r = await client.get(
        f"/api/v1/teacher/students/{setup['s1']['id']}/file"
        f"?organization_id={org.id}",
        headers=teacher,
    )
    assert r.status_code == 200, r.text
    hw_entries = r.json()["homework"]
    assert len(hw_entries) == 1
    assert hw_entries[0]["grade"] == 9
    assert hw_entries[0]["status"] == "graded"
    assert hw_entries[0]["file_available"] is True
    assert hw_entries[0]["file_mime_type"] == "application/pdf"

    # A graded submission cannot be re-submitted — text or file.
    r = await _upload_file(client, tokens, org.id, hw["id"])
    assert r.status_code == 422, r.text
    r = await client.post(
        _subs_url(org.id, hw["id"]),
        json={"content": "try again"},
        headers=st,
    )
    assert r.status_code == 422, r.text


@pytest.mark.asyncio
async def test_homework_file_validation_and_rbac(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    hw = await _create_homework(client, tokens, org.id, setup["group"]["id"])

    # Only photos + PDF: a text file is refused.
    r = await _upload_file(
        client, tokens, org.id, hw["id"], filename="notes.txt",
        mime="text/plain", data=b"hello",
    )
    assert r.status_code == 422, r.text
    # Empty file refused.
    r = await _upload_file(
        client, tokens, org.id, hw["id"], data=b"",
    )
    assert r.status_code == 422, r.text
    # Over 10 MB refused.
    r = await _upload_file(
        client, tokens, org.id, hw["id"],
        data=b"x" * (10 * 1024 * 1024 + 1),
    )
    assert r.status_code == 422, r.text
    # Teacher / assistant may not submit a file as a student.
    r = await _upload_file(client, tokens, org.id, hw["id"], role="TEACHER")
    assert r.status_code == 403, r.text
    r = await _upload_file(client, tokens, org.id, hw["id"], role="ASSISTANT")
    assert r.status_code == 403, r.text

    # Valid upload, then download scoping: parent of the child may
    # open it, a student may open only their own, org B may not.
    r = await _upload_file(client, tokens, org.id, hw["id"])
    assert r.status_code == 201, r.text
    dl = _download_url(org.id, hw["id"], setup["s1"]["id"])
    r = await client.get(dl, headers=auth_headers(tokens["PARENT"]))
    assert r.status_code == 200, r.text
    r = await client.get(dl, headers=auth_headers(tokens["STUDENT"]))
    assert r.status_code == 200, r.text
    r = await client.get(
        dl, headers=auth_headers(setup["other"]["tokens"]["ORGANIZATION_OWNER"])
    )
    assert r.status_code == 403, r.text
    # No file yet for a missing submission is 404 (org B's student
    # id in org A is a 404, not a leak — but the row truly is absent).
    r = await client.get(
        _download_url(org.id, hw["id"], str(uuid.uuid4())),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 404, r.text

    # Org B cannot submit a file to org A's homework at all.
    r = await client.post(
        _file_url(org.id, hw["id"]),
        files={"file": ("h.png", io.BytesIO(PNG_BYTES), "image/png")},
        headers=auth_headers(setup["other"]["tokens"]["STUDENT"]),
    )
    assert r.status_code == 403, r.text


# --- lesson links ------------------------------------------------------------


@pytest.mark.asyncio
async def test_lesson_links_create_validate_and_watch_refused(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]

    # YouTube link: embed URL is the nocookie player.
    r = await _create_link(client, tokens, org.id)
    assert r.status_code == 201, r.text
    mat = r.json()
    assert mat["source_type"] == "youtube"
    assert mat["embed_url"] == (
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
        "?rel=0&modestbranding=1"
    )
    assert mat["mime_type"] is None
    assert mat["file_size_bytes"] is None
    assert mat["duration_seconds"] is None

    # Drive link: /preview embed.
    r = await _create_link(
        client, tokens, org.id, source_type="drive",
        source_url="https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOp/view",
        title="Drive lesson",
    )
    assert r.status_code == 201, r.text
    assert r.json()["embed_url"] == (
        "https://drive.google.com/file/d/1AbC2dEfGhIjKlMnOp/preview"
    )

    # Bad links are 422, not stored.
    r = await _create_link(
        client, tokens, org.id, source_type="youtube",
        source_url="https://www.youtube.com/watch?v=nope",
    )
    assert r.status_code == 422, r.text
    r = await _create_link(
        client, tokens, org.id, source_type="drive",
        source_url="https://example.com/file/d/abc",
    )
    assert r.status_code == 422, r.text
    r = await _create_link(client, tokens, org.id, source_type="upload",
                           source_url="https://example.com/x")
    assert r.status_code == 422, r.text

    # A signed watch URL is refused for link lessons (no file to sign).
    r = await client.get(
        f"/api/v1/learning-materials/{mat['id']}/watch"
        f"?organization_id={org.id}",
        headers=auth_headers(tokens["STUDENT"]),
    )
    assert r.status_code == 422, r.text

    # Students may not create links; org B may not list org A's.
    r = await _create_link(client, tokens, org.id, role="STUDENT")
    assert r.status_code == 403, r.text
    r = await client.get(
        _mat_url(org.id),
        headers=auth_headers(setup["other"]["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 403, r.text

    # Delete a link lesson works (no file on disk to remove).
    r = await client.delete(
        f"/api/v1/learning-materials/{mat['id']}?organization_id={org.id}",
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 200, r.text


@pytest.mark.asyncio
async def test_lesson_link_teacher_group_scope(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    teacher2 = await make_user(session, email=unique_email("teacher2"))
    await make_member(session, org=org, user=teacher2, role="TEACHER")
    tokens2 = await login(client, teacher2.email)
    group_b = await make_group_via_api(
        client, tokens, org.id,
        name="Prep 2 — other", grade_level="prep2",
        teacher_user_id=str(teacher2.id),
    )
    # Teacher 1 cannot add a link to teacher 2's group.
    r = await _create_link(
        client, tokens, org.id, role="TEACHER",
        group_id=group_b["id"],
    )
    assert r.status_code == 403, r.text
    # Teacher 2 can add to their own group.
    r = await client.post(
        f"/api/v1/learning-materials/link?organization_id={org.id}",
        json={"title": "T2 lesson", "source_type": "youtube",
              "source_url": "https://youtu.be/dQw4w9WgXcQ",
              "group_id": group_b["id"]},
        headers=auth_headers(tokens2),
    )
    assert r.status_code == 201, r.text


# --- watch tracking ----------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.skipif(not ffmpeg_available(), reason="ffmpeg not installed")
async def test_watch_tracking_union_high_speed_and_scoping(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    r = await _upload_video(
        client, tokens, org.id, group_id=setup["group"]["id"]
    )
    assert r.status_code == 201, r.text
    material = r.json()
    assert material["source_type"] == "upload"
    assert material["duration_seconds"] == 2
    st = auth_headers(tokens["STUDENT"])

    # Overlapping segments count once: [0,1] + [0.5,1.5] = 1.5s of 2s.
    r = await client.post(
        _segments_url(org.id, material["id"]),
        json={"segments": [
            {"start": 0, "end": 1, "playback_rate": 1},
            {"start": 0.5, "end": 1.5, "playback_rate": 1},
        ]},
        headers=st,
    )
    assert r.status_code == 200, r.text
    prog = r.json()
    assert prog["watched_seconds"] == pytest.approx(1.5)
    assert prog["watch_pct"] == pytest.approx(75.0)
    assert prog["segments_count"] == 2
    assert prog["high_speed"] is False

    # A skipped middle never counts: add [1.5,2] → total 2.0s = 100%.
    r = await client.post(
        _segments_url(org.id, material["id"]),
        json={"segments": [{"start": 1.5, "end": 2, "playback_rate": 1}]},
        headers=st,
    )
    assert r.json()["watched_seconds"] == pytest.approx(2.0)
    assert r.json()["watch_pct"] == pytest.approx(100.0)

    # 2x playback is flagged high speed.
    r = await client.post(
        _segments_url(org.id, material["id"]),
        json={"segments": [{"start": 0, "end": 0.5, "playback_rate": 2}]},
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert r.json()["high_speed"] is True

    # Progress scoping: student sees own; parent sees linked child;
    # teacher sees the student by id; another org gets 403.
    r = await client.get(
        _progress_url(org.id, material["id"]), headers=st
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        _progress_url(org.id, material["id"], setup["s1"]["id"]),
        headers=auth_headers(tokens["PARENT"]),
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        _progress_url(org.id, material["id"], setup["s1"]["id"]),
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    r = await client.get(
        _progress_url(org.id, material["id"], setup["s1"]["id"]),
        headers=auth_headers(setup["other"]["tokens"]["ORGANIZATION_OWNER"]),
    )
    assert r.status_code == 403, r.text
    # Teacher may not report segments for a student.
    r = await client.post(
        _segments_url(org.id, material["id"]),
        json={"segments": [{"start": 0, "end": 1}]},
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 403, r.text


@pytest.mark.asyncio
async def test_watch_tracking_validation_and_link_no_duration(session, client):
    setup = await _setup(client, session)
    org = setup["org"]
    tokens = setup["tokens"]
    st = auth_headers(tokens["STUDENT"])
    r = await _create_link(client, tokens, org.id)
    assert r.status_code == 201, r.text
    material = r.json()

    # Link lessons have no known duration: % is null, seconds real.
    r = await client.post(
        _segments_url(org.id, material["id"]),
        json={"segments": [{"start": 0, "end": 30, "playback_rate": 1}]},
        headers=st,
    )
    assert r.status_code == 200, r.text
    assert r.json()["watched_seconds"] == pytest.approx(30.0)
    assert r.json()["watch_pct"] is None
    assert r.json()["duration_seconds"] is None

    # Validation: end <= start, end past duration, bad rate, empty.
    for bad in (
        {"segments": [{"start": 1, "end": 1}]},
        {"segments": [{"start": 2, "end": 1}]},
        {"segments": [{"start": -1, "end": 1}]},
        {"segments": [{"start": 0, "end": 1, "playback_rate": 5}]},
        {"segments": [{"start": 0, "end": 1, "playback_rate": 0.1}]},
        {"segments": []},
        {"segments": [{"start": 0, "end": 4000}]},
    ):
        r = await client.post(
            _segments_url(org.id, material["id"]), json=bad, headers=st
        )
        assert r.status_code == 422, (bad, r.text)
    # Too many segments in one report.
    r = await client.post(
        _segments_url(org.id, material["id"]),
        json={"segments": [
            {"start": i, "end": i + 0.5} for i in range(201)
        ]},
        headers=st,
    )
    assert r.status_code == 422, r.text

"""Video upload feature flag + Drive/YouTube link lessons.

Owner decision (Dec 13, 2026): direct video UPLOAD is disabled by
default (env VIDEO_UPLOAD_ENABLED, default off); nothing is deleted
and already-uploaded videos keep playing. New lessons are Drive /
YouTube links with strict external_url validation + embed info, and
watch tracking (segments / union seconds / percent / high-speed
flag) keeps working for both sources.

tests/conftest.py enables the flag for the TEST environment so the
legacy upload tests keep exercising that path; these tests flip the
live setting with monkeypatch to prove both states.
"""

import io

import pytest

from app.config import Settings, settings
from app.video_links import VideoLinkError, validate_video_link
from tests.helpers import (
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,  # noqa: F401
    ffmpeg_available,
    login,  # noqa: F401
    make_branch,
    make_group_via_api,
    make_student_via_api,
    make_test_video_bytes,
    org_with_roles,
)

YT = "https://www.youtube.com/watch?v=dQw4w9WgXcQ"
DRIVE_ID = "1AbC2dEfGhIjKlMnOpQrStUv"
DRIVE = f"https://drive.google.com/file/d/{DRIVE_ID}/view?usp=sharing"


# --- flag default / env parsing (unit, no DB) --------------------------------


def test_video_upload_flag_defaults_off_and_parses_env(monkeypatch):
    assert Settings.model_fields["video_upload_enabled"].default is False
    monkeypatch.setenv("VIDEO_UPLOAD_ENABLED", "false")
    assert Settings(_env_file=None).video_upload_enabled is False
    monkeypatch.setenv("VIDEO_UPLOAD_ENABLED", "true")
    assert Settings(_env_file=None).video_upload_enabled is True
    monkeypatch.delenv("VIDEO_UPLOAD_ENABLED")
    assert Settings(_env_file=None).video_upload_enabled is False


# --- external_url validation (unit, no DB) -----------------------------------


@pytest.mark.parametrize(
    "url",
    [
        YT,
        "https://youtube.com/watch?v=dQw4w9WgXcQ&t=42",
        "https://m.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://music.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://youtu.be/dQw4w9WgXcQ?si=abc",
        "https://www.youtube.com/shorts/dQw4w9WgXcQ",
        "https://www.youtube.com/live/dQw4w9WgXcQ",
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ",
    ],
)
def test_youtube_links_validate_with_nocookie_embed(url):
    link = validate_video_link(url)
    assert link.provider == "youtube"
    assert link.external_id == "dQw4w9WgXcQ"
    assert link.embed_url == (
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
        "?rel=0&modestbranding=1"
    )


@pytest.mark.parametrize(
    "url",
    [
        DRIVE,
        f"https://drive.google.com/file/d/{DRIVE_ID}",
        f"https://drive.google.com/open?id={DRIVE_ID}",
        f"https://drive.google.com/uc?id={DRIVE_ID}&export=download",
    ],
)
def test_drive_links_validate_with_preview_embed(url):
    link = validate_video_link(url)
    assert link.provider == "drive"
    assert link.external_id == DRIVE_ID
    assert link.embed_url == (
        f"https://drive.google.com/file/d/{DRIVE_ID}/preview"
    )


@pytest.mark.parametrize(
    "url",
    [
        # not https / not a real video-or-file link
        "http://www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com/watch?v=short",
        "https://www.youtube.com/playlist?list=PL1234567890",
        "https://www.youtube.com/@somechannel",
        "https://youtu.be/",
        f"https://drive.google.com/drive/folders/{DRIVE_ID}",
        "https://drive.google.com/file/d/x/view",
        "https://example.com/watch?v=dQw4w9WgXcQ",
        "javascript:alert(1)",
        "",
        "not a url",
        # lookalike / spoofed hosts
        "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
        "https://evil-youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com@evil.example/watch?v=dQw4w9WgXcQ",
        f"https://drive.google.com.evil.example/file/d/{DRIVE_ID}/view",
        # credentials / non-standard port
        "https://user:pass@www.youtube.com/watch?v=dQw4w9WgXcQ",
        "https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ",
    ],
)
def test_bad_external_urls_are_rejected(url):
    with pytest.raises(VideoLinkError):
        validate_video_link(url)


def test_source_type_must_match_link_provider():
    with pytest.raises(VideoLinkError):
        validate_video_link(YT, "drive")
    with pytest.raises(VideoLinkError):
        validate_video_link(DRIVE, "youtube")
    assert validate_video_link(YT, "youtube").provider == "youtube"
    assert validate_video_link(DRIVE, "drive").provider == "drive"


# --- API: flag off / on, links, existing uploads, watch tracking -------------


async def _setup(client, session):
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
    student = await make_student_via_api(client, setup["tokens"], org.id)
    owner = auth_headers(setup["tokens"]["ORGANIZATION_OWNER"])
    r = await client.post(
        f"/api/v1/groups/{group['id']}/enrollments?organization_id={org.id}",
        json={"student_id": student["id"]},
        headers=owner,
    )
    assert r.status_code == 201, r.text
    r = await client.post(
        f"/api/v1/students/{student['id']}/student-link"
        f"?organization_id={org.id}",
        json={"user_id": str(setup["users"]["STUDENT"].id)},
        headers=owner,
    )
    assert r.status_code == 201, r.text
    setup.update({"group": group, "student": student})
    return setup


def _upload_url(org_id):
    return f"/api/v1/learning-materials/upload?organization_id={org_id}"


async def _upload(client, tokens, org_id):
    return await client.post(
        _upload_url(org_id),
        files={
            "file": (
                "lesson1.mp4",
                io.BytesIO(make_test_video_bytes()),
                "video/mp4",
            )
        },
        data={"title": "Uploaded lesson"},
        headers=auth_headers(tokens["ORGANIZATION_OWNER"]),
    )


@pytest.mark.asyncio
@pytest.mark.skipif(not ffmpeg_available(), reason="ffmpeg not installed")
async def test_flag_off_blocks_upload_but_links_and_existing_play(
    session, client, monkeypatch
):
    setup = await _setup(client, session)
    org, tokens = setup["org"], setup["tokens"]
    owner = auth_headers(tokens["ORGANIZATION_OWNER"])
    student = auth_headers(tokens["STUDENT"])

    # Flag ON (test-env default): legacy upload still works.
    monkeypatch.setattr(settings, "video_upload_enabled", True)
    r = await _upload(client, tokens, org.id)
    assert r.status_code == 201, r.text
    uploaded = r.json()
    assert uploaded["source_type"] == "upload"
    assert uploaded["external_url"] is None
    assert uploaded["embed_provider"] is None
    assert uploaded["embed_url"] is None

    # Flag OFF: upload is refused with a clear Arabic-friendly error,
    # before any spooling/transcoding happens.
    monkeypatch.setattr(settings, "video_upload_enabled", False)
    r = await _upload(client, tokens, org.id)
    assert r.status_code == 403, r.text
    error = r.json()["error"]
    assert error["code"] == "video_upload_disabled"
    assert "رفع الفيديو متوقف" in error["message"]
    assert "Google Drive" in error["message"]
    # The gate runs before body validation: even a file-less upload
    # attempt gets the clear flag error, not a 422.
    r = await client.post(_upload_url(org.id), headers=owner)
    assert r.status_code == 403, r.text
    assert r.json()["error"]["code"] == "video_upload_disabled"
    # Authentication still comes first for anonymous callers.
    r = await client.post(_upload_url(org.id))
    assert r.status_code == 401, r.text

    # The already-uploaded video keeps playing: list, get, signed
    # watch URL and the stream itself are untouched by the flag.
    r = await client.get(
        f"/api/v1/learning-materials?organization_id={org.id}",
        headers=student,
    )
    assert r.status_code == 200, r.text
    assert uploaded["id"] in [i["id"] for i in r.json()["items"]]
    r = await client.get(
        f"/api/v1/learning-materials/{uploaded['id']}/watch"
        f"?organization_id={org.id}",
        headers=student,
    )
    assert r.status_code == 200, r.text
    r = await client.get(r.json()["watch_url"], headers=student)
    assert r.status_code == 200, r.text
    assert len(r.content) > 0

    # Link lessons are the active path while upload is off:
    # external_url alone infers the provider (YouTube here).
    r = await client.post(
        f"/api/v1/learning-materials/link?organization_id={org.id}",
        json={"title": "YT lesson", "external_url": YT},
        headers=owner,
    )
    assert r.status_code == 201, r.text
    yt = r.json()
    assert yt["source_type"] == "youtube"
    assert yt["external_url"] == YT
    assert yt["source_url"] == YT
    assert yt["embed_provider"] == "youtube"
    assert yt["embed_url"] == (
        "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"
        "?rel=0&modestbranding=1"
    )

    # Legacy source_type + source_url pair still works (Drive), and
    # embed info shows up on get/list too.
    r = await client.post(
        f"/api/v1/learning-materials/link?organization_id={org.id}",
        json={
            "title": "Drive lesson",
            "source_type": "drive",
            "source_url": DRIVE,
        },
        headers=owner,
    )
    assert r.status_code == 201, r.text
    drive = r.json()
    assert drive["embed_provider"] == "drive"
    assert drive["embed_url"] == (
        f"https://drive.google.com/file/d/{DRIVE_ID}/preview"
    )
    r = await client.get(
        f"/api/v1/learning-materials/{drive['id']}"
        f"?organization_id={org.id}",
        headers=student,
    )
    assert r.status_code == 200, r.text
    assert r.json()["external_url"] == DRIVE
    assert r.json()["embed_provider"] == "drive"

    # Bad links are refused at the API too (lookalike host, http,
    # provider mismatch, missing/conflicting URL fields).
    for payload in (
        {"title": "x", "external_url":
         "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ"},
        {"title": "x", "external_url":
         "http://www.youtube.com/watch?v=dQw4w9WgXcQ"},
        {"title": "x", "source_type": "drive", "external_url": YT},
        {"title": "x"},
        {"title": "x", "external_url": YT, "source_url": DRIVE},
        {"title": "x", "source_type": "vimeo", "external_url": YT},
    ):
        r = await client.post(
            f"/api/v1/learning-materials/link?organization_id={org.id}",
            json=payload,
            headers=owner,
        )
        assert r.status_code == 422, (payload, r.text)

    # Watch tracking on the link lesson: union of segments (skips
    # never count), percent null (duration unknown for links),
    # high-speed flag above 1.5x.
    segments_url = (
        f"/api/v1/learning-materials/{yt['id']}/watch-segments"
        f"?organization_id={org.id}"
    )
    r = await client.post(
        segments_url,
        json={"segments": [
            {"start": 0, "end": 30, "playback_rate": 1},
            {"start": 20, "end": 45, "playback_rate": 1},
            {"start": 100, "end": 110, "playback_rate": 2},
        ]},
        headers=student,
    )
    assert r.status_code == 200, r.text
    prog = r.json()
    assert prog["watched_seconds"] == pytest.approx(55.0)  # 45 + 10
    assert prog["watch_pct"] is None
    assert prog["duration_seconds"] is None
    assert prog["segments_count"] == 3
    assert prog["high_speed"] is True

    # Teacher reads the same progress back by student id.
    r = await client.get(
        f"/api/v1/learning-materials/{yt['id']}/watch-progress"
        f"?organization_id={org.id}&student_id={setup['student']['id']}",
        headers=auth_headers(tokens["TEACHER"]),
    )
    assert r.status_code == 200, r.text
    assert r.json()["watched_seconds"] == pytest.approx(55.0)
    assert r.json()["high_speed"] is True

"""Phase C core.py split — characterization tests for the FIRST extracted
domain: video/storage helpers (_storage_root, YouTube/Drive URL parsing,
embed URLs, _material_out, _watch_union_seconds).

Written BEFORE the move, importing from app.core, pinning current
behavior exactly (including quirks). After the move the same names must
still resolve through app.core (re-export shim) and be the identical
objects defined in app.video_helpers.
"""

import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest

from app import core
from app.core import (
    _VIDEO_MIME_TYPES,
    _embed_url_for,
    _material_out,
    _parse_drive_url,
    _parse_youtube_url,
    _storage_root,
    _watch_union_seconds,
)

YT_ID = "dQw4w9WgXcQ"


def test_video_mime_types_pinned():
    expected = {"video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"}
    assert expected == _VIDEO_MIME_TYPES


def test_storage_root_is_backend_storage_dir_and_exists():
    root = _storage_root()
    assert isinstance(root, Path)
    assert root.is_dir()
    # backend/ is two levels above app/; storage_dir defaults to "storage".
    assert root.name == "storage"
    assert root.parent.name == "backend"


@pytest.mark.parametrize(
    "url",
    [
        f"https://www.youtube.com/watch?v={YT_ID}",
        f"https://youtube.com/watch?v={YT_ID}&t=42s",
        f"https://m.youtube.com/watch?v={YT_ID}",
        f"https://youtu.be/{YT_ID}",
        f"https://youtu.be/{YT_ID}?si=abc",
        f"https://www.youtube.com/embed/{YT_ID}",
        f"https://www.youtube.com/shorts/{YT_ID}",
        f"https://www.youtube-nocookie.com/embed/{YT_ID}",
        f"  https://youtu.be/{YT_ID}  ",
    ],
)
def test_parse_youtube_url_accepted_forms(url):
    assert _parse_youtube_url(url) == YT_ID


@pytest.mark.parametrize(
    "url",
    [
        "https://www.youtube.com/watch?v=short",
        "https://www.youtube.com/watch",
        "https://www.youtube.com/embed/",
        "https://example.com/watch?v=" + YT_ID,
        "https://youtube.com.evil.example/watch?v=" + YT_ID,
        "not a url",
        "",
    ],
)
def test_parse_youtube_url_rejected_forms(url):
    assert _parse_youtube_url(url) is None


@pytest.mark.parametrize(
    "url,expected",
    [
        ("https://drive.google.com/file/d/abc123XYZ_-/view?usp=sharing", "abc123XYZ_-"),
        ("https://drive.google.com/open?id=abc123", "abc123"),
        ("https://drive.google.com/uc?id=abc123&export=download", "abc123"),
        ("https://docs.google.com/file/d/abc123/view", "abc123"),
    ],
)
def test_parse_drive_url_accepted_forms(url, expected):
    assert _parse_drive_url(url) == expected


@pytest.mark.parametrize(
    "url",
    [
        "https://drive.google.com/drive/folders/xyz",
        "https://example.com/file/d/abc",
        "https://drive.google.com/open",
        "not a url",
        "",
    ],
)
def test_parse_drive_url_rejected_forms(url):
    assert _parse_drive_url(url) is None


def test_embed_url_for_each_source_type():
    assert _embed_url_for("youtube", f"https://youtu.be/{YT_ID}") == (
        f"https://www.youtube-nocookie.com/embed/{YT_ID}"
        "?rel=0&modestbranding=1"
    )
    assert _embed_url_for(
        "drive", "https://drive.google.com/file/d/abc123/view"
    ) == "https://drive.google.com/file/d/abc123/preview"
    assert _embed_url_for("upload", None) is None
    assert _embed_url_for("youtube", None) is None
    assert _embed_url_for("drive", "https://example.com/file/d/abc") is None
    assert _embed_url_for("unknown-type", f"https://youtu.be/{YT_ID}") is None


def test_material_out_shape_and_embed_derivation():
    material = SimpleNamespace(
        id=uuid.uuid4(),
        organization_id=uuid.uuid4(),
        group_id=uuid.uuid4(),
        title="Lesson 1",
        source_type="youtube",
        source_url=f"https://youtu.be/{YT_ID}",
        mime_type=None,
        file_size_bytes=None,
        duration_seconds=600,
        created_by=uuid.uuid4(),
        created_at="2026-12-14T00:00:00Z",
        updated_at="2026-12-14T01:00:00Z",
    )
    out = _material_out(material, group_name="Prep 1 A")
    assert out == {
        "id": material.id,
        "organization_id": material.organization_id,
        "group_id": material.group_id,
        "group_name": "Prep 1 A",
        "title": "Lesson 1",
        "source_type": "youtube",
        "source_url": f"https://youtu.be/{YT_ID}",
        "embed_url": (
            f"https://www.youtube-nocookie.com/embed/{YT_ID}"
            "?rel=0&modestbranding=1"
        ),
        "mime_type": None,
        "file_size_bytes": None,
        "duration_seconds": 600,
        "created_by": material.created_by,
        "created_at": "2026-12-14T00:00:00Z",
        "updated_at": "2026-12-14T01:00:00Z",
    }
    # group_name defaults to None.
    assert _material_out(material)["group_name"] is None


@pytest.mark.parametrize(
    "segments,expected",
    [
        ([], 0.0),
        ([(0, 10)], 10.0),
        ([(0, 1), (0.5, 1.5)], 1.5),  # overlap counts once
        ([(0, 0.5), (1.5, 2.0)], 1.0),  # disjoint
        ([(0, 2), (0.5, 1)], 2.0),  # nested
        ([(2, 3), (0, 1)], 2.0),  # unsorted input
        ([(0, 1), (1, 2)], 2.0),  # touching intervals merge
        ([(0, 1), (0, 1), (0, 1)], 1.0),  # exact repeats
    ],
)
def test_watch_union_seconds_pinned(segments, expected):
    assert _watch_union_seconds(segments) == pytest.approx(expected)


def test_core_reexports_are_video_helpers_objects():
    """Post-move shim contract: app.core.<name> IS app.video_helpers.<name>."""
    from app import video_helpers

    for name in (
        "_VIDEO_MIME_TYPES",
        "_YOUTUBE_ID_RE",
        "_storage_root",
        "_embed_url_for",
        "_parse_youtube_url",
        "_parse_drive_url",
        "_material_out",
        "_watch_union_seconds",
    ):
        assert getattr(core, name) is getattr(video_helpers, name), name

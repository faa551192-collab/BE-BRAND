"""Video/storage helpers extracted from app.core (Phase C core split,
Dec 14 2026) — the first, least-coupled domain: these functions depend
only on settings/models, never on anything defined in app.core, so the
extraction cannot create a circular import.

app.core re-exports every name here, so existing imports
(``from app.core import _storage_root`` etc.) keep working unchanged.
Code below is verbatim from core.py; behavior is pinned by
tests/test_core_split_video_helpers.py.
"""

import re
from pathlib import Path
from urllib.parse import urlparse

from app.config import settings
from app.models import LearningMaterial

_VIDEO_MIME_TYPES = {"video/mp4", "video/webm", "video/quicktime", "video/x-msvideo"}


def _storage_root() -> Path:
    """Local file store for learning materials. Never served directly."""
    root = Path(__file__).resolve().parent.parent / settings.storage_dir
    root.mkdir(parents=True, exist_ok=True)
    return root


def _embed_url_for(source_type: str, source_url: str | None) -> str | None:
    """The in-app embed URL for a link material, or None for uploads
    (uploads play through the signed /stream URL instead). Drive
    uses the /preview player; YouTube uses the youtube-nocookie
    embed with rel=0 + modestbranding=1, so the player shows no
    related-video wall and no youtube.com chrome. This does NOT
    fully block click-through to YouTube — the honest limit is
    stated in docs/PHASE20C_HOMEWORK_VIDEOS.md and in the UI copy:
    a lesson that must not leak should be an upload."""
    if source_url is None:
        return None
    if source_type == "drive":
        file_id = _parse_drive_url(source_url)
        return (
            f"https://drive.google.com/file/d/{file_id}/preview"
            if file_id
            else None
        )
    if source_type == "youtube":
        video_id = _parse_youtube_url(source_url)
        return (
            "https://www.youtube-nocookie.com/embed/"
            f"{video_id}?rel=0&modestbranding=1"
            if video_id
            else None
        )
    return None


_YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")


def _parse_youtube_url(url: str) -> str | None:
    """Extract the 11-char video id from a YouTube URL (watch,
    youtu.be, embed, shorts), or None when it is not one."""
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return None
    host = (parsed.hostname or "").lower().removeprefix("www.")
    if host == "youtu.be":
        candidate = parsed.path.strip("/").split("/")[0]
        return candidate if _YOUTUBE_ID_RE.match(candidate) else None
    if host in ("youtube.com", "m.youtube.com", "youtube-nocookie.com"):
        if parsed.path.startswith("/embed/"):
            candidate = parsed.path.split("/")[2] if len(parsed.path.split("/")) > 2 else ""
            return candidate if _YOUTUBE_ID_RE.match(candidate) else None
        if parsed.path.startswith("/shorts/"):
            candidate = parsed.path.split("/")[2] if len(parsed.path.split("/")) > 2 else ""
            return candidate if _YOUTUBE_ID_RE.match(candidate) else None
        if parsed.path == "/watch":
            from urllib.parse import parse_qs

            values = parse_qs(parsed.query).get("v", [])
            if values and _YOUTUBE_ID_RE.match(values[0]):
                return values[0]
    return None


def _parse_drive_url(url: str) -> str | None:
    """Extract the file id from a Google Drive link (/file/d/<id>/,
    open?id=<id>, or /uc?id=<id>), or None when it is not one."""
    try:
        parsed = urlparse(url.strip())
    except ValueError:
        return None
    host = (parsed.hostname or "").lower().removeprefix("www.")
    if host not in ("drive.google.com", "docs.google.com"):
        return None
    match = re.search(r"/file/d/([A-Za-z0-9_-]+)", parsed.path)
    if match:
        return match.group(1)
    from urllib.parse import parse_qs

    values = parse_qs(parsed.query).get("id", [])
    if values and re.match(r"^[A-Za-z0-9_-]+$", values[0]):
        return values[0]
    return None


def _material_out(material: LearningMaterial, group_name: str | None = None) -> dict:
    return {
        "id": material.id,
        "organization_id": material.organization_id,
        "group_id": material.group_id,
        "group_name": group_name,
        "title": material.title,
        # Phase 20C: three sources. Link materials have no file:
        # mime_type / file_size_bytes are NULL for them.
        "source_type": material.source_type,
        "source_url": material.source_url,
        "embed_url": _embed_url_for(material.source_type, material.source_url),
        "mime_type": material.mime_type,
        "file_size_bytes": material.file_size_bytes,
        "duration_seconds": material.duration_seconds,
        "created_by": material.created_by,
        "created_at": material.created_at,
        "updated_at": material.updated_at,
    }


def _watch_union_seconds(segments: list[tuple[float, float]]) -> float:
    """Total seconds covered by the UNION of [start, end) intervals.
    Overlapping / repeated plays count once — re-watching a part
    does not inflate the total, and skipped parts never appear."""
    if not segments:
        return 0.0
    ordered = sorted(segments)
    total = 0.0
    cur_start, cur_end = ordered[0]
    for start, end in ordered[1:]:
        if start <= cur_end:
            cur_end = max(cur_end, end)
        else:
            total += cur_end - cur_start
            cur_start, cur_end = start, end
    total += cur_end - cur_start
    return total

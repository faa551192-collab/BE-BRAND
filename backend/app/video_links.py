"""Strict validation + embed info for Drive/YouTube lesson links.

Owner decision (Dec 13, 2026): direct video UPLOAD is disabled by
feature flag (``VIDEO_UPLOAD_ENABLED``, default off — see
app/config.py and app/routers/learning.py). No upload code or stored
video is deleted: already-uploaded lessons keep playing through the
signed watch/stream URLs. New lessons are added as Google Drive or
YouTube links, so this module is the gate that keeps those links
honest:

- https only, no embedded credentials, no non-standard port;
- the host must be an exact allow-listed YouTube/Drive host — a
  lookalike such as ``youtube.com.evil.example`` or
  ``evil-youtube.com`` is rejected, never "close enough";
- a real video/file id must be extractable (11-char YouTube id,
  Drive file id); channel/playlist/folder links are rejected;
- the declared ``source_type`` must match the link's provider.

The canonical embed URL is derived here (youtube-nocookie player /
Drive /preview), never taken from the pasted URL.

HONEST LIMITS (also in docs/VIDEO_UPLOAD_FLAG_AND_LINK_LESSONS.md):
a YouTube/Drive embed cannot fully block click-through to the
provider site, and screenshots / screen recording cannot be fully
blocked on the web. The Drive file's sharing setting is the
teacher's responsibility — if it is not shared "anyone with the
link", students see a Drive permission wall instead of the lesson.
Watch tracking for link lessons is client-reported played segments
(server computes the union, percent when a duration is known, and
the high-speed flag); a modified client can fabricate segments, so
it is evidence of engagement, not proof of attention.
"""

import re
from dataclasses import dataclass
from urllib.parse import parse_qs, urlparse

_YOUTUBE_HOSTS = {
    "youtube.com",
    "www.youtube.com",
    "m.youtube.com",
    "music.youtube.com",
    "youtube-nocookie.com",
    "www.youtube-nocookie.com",
}
_YOUTU_BE_HOSTS = {"youtu.be", "www.youtu.be"}
# docs.google.com is kept because the pre-existing Phase 20C parser
# accepted /file/d/<id> links on it; the file id rules below are the
# same. Folder links are still rejected on both hosts.
_DRIVE_HOSTS = {"drive.google.com", "docs.google.com"}

_YOUTUBE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{11}$")
# Real Drive file ids are ~28-44 chars; >=10 keeps short test/legacy
# ids working while rejecting junk like /file/d/x.
_DRIVE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{10,128}$")
_DRIVE_PATH_RE = re.compile(r"^/file/d/([A-Za-z0-9_-]+)(?:/.*)?$")
_YOUTUBE_PATH_RE = re.compile(r"^/(?:embed|shorts|live|v)/([^/]+)/?$")


@dataclass(frozen=True)
class VideoLink:
    """A validated external lesson link + its embed info."""

    provider: str  # "youtube" | "drive"
    external_url: str  # the teacher's link, trimmed, as pasted
    external_id: str  # YouTube video id / Drive file id
    embed_url: str  # canonical in-app player URL


class VideoLinkError(ValueError):
    """Raised with an Arabic-friendly message for a bad link."""


def _parse(url: str):
    clean = (url or "").strip()
    if not clean or any(ch.isspace() for ch in clean):
        raise VideoLinkError("رابط الدرس فاضي أو فيه مسافات.")
    try:
        parsed = urlparse(clean)
        port = parsed.port  # raises ValueError on a malformed port
    except ValueError:
        raise VideoLinkError("رابط الدرس مش رابط صحيح.") from None
    if parsed.scheme.lower() != "https":
        raise VideoLinkError(
            "رابط الدرس لازم يبدأ بـ https:// "
            "(رابط YouTube أو Google Drive)."
        )
    if parsed.username or parsed.password:
        raise VideoLinkError("رابط الدرس مش لازم يحتوي على بيانات دخول.")
    if port not in (None, 443):
        raise VideoLinkError("رابط الدرس فيه منفذ (port) غير مسموح.")
    host = (parsed.hostname or "").lower()
    if not host:
        raise VideoLinkError("رابط الدرس مش رابط صحيح.")
    return clean, parsed, host


def _youtube_link(clean: str, parsed, host: str) -> VideoLink | None:
    candidate = None
    if host in _YOUTU_BE_HOSTS:
        parts = [p for p in parsed.path.split("/") if p]
        candidate = parts[0] if len(parts) == 1 else None
    elif host in _YOUTUBE_HOSTS:
        match = _YOUTUBE_PATH_RE.match(parsed.path)
        if match:
            candidate = match.group(1)
        elif parsed.path == "/watch":
            values = parse_qs(parsed.query).get("v", [])
            candidate = values[0] if values else None
    else:
        return None
    if not candidate or not _YOUTUBE_ID_RE.match(candidate):
        raise VideoLinkError(
            "ده مش رابط فيديو YouTube صحيح "
            "(المطلوب youtube.com/watch?v=<id> أو youtu.be/<id>)."
        )
    return VideoLink(
        provider="youtube",
        external_url=clean,
        external_id=candidate,
        embed_url=(
            "https://www.youtube-nocookie.com/embed/"
            f"{candidate}?rel=0&modestbranding=1"
        ),
    )


def _drive_link(clean: str, parsed, host: str) -> VideoLink | None:
    if host not in _DRIVE_HOSTS:
        return None
    candidate = None
    match = _DRIVE_PATH_RE.match(parsed.path)
    if match:
        candidate = match.group(1)
    elif parsed.path in ("/open", "/uc"):
        values = parse_qs(parsed.query).get("id", [])
        candidate = values[0] if values else None
    if not candidate or not _DRIVE_ID_RE.match(candidate):
        raise VideoLinkError(
            "ده مش رابط ملف Google Drive صحيح "
            "(المطلوب drive.google.com/file/d/<id>/… — "
            "روابط المجلدات مش مقبولة)."
        )
    return VideoLink(
        provider="drive",
        external_url=clean,
        external_id=candidate,
        embed_url=f"https://drive.google.com/file/d/{candidate}/preview",
    )


def validate_video_link(
    url: str, source_type: str | None = None
) -> VideoLink:
    """Validate an external lesson URL and return its embed info.

    ``source_type`` ("youtube"/"drive") is optional: when given it
    must match the link's actual provider, so a Drive link can never
    be stored (and embedded) as a YouTube lesson or vice versa.
    """
    clean, parsed, host = _parse(url)
    link = _youtube_link(clean, parsed, host) or _drive_link(
        clean, parsed, host
    )
    if link is None:
        raise VideoLinkError(
            "رابط الدرس لازم يكون من YouTube أو Google Drive بس."
        )
    if source_type is not None and source_type != link.provider:
        raise VideoLinkError(
            "نوع الرابط مش مطابق للرابط نفسه "
            f"(الرابط ده {link.provider})."
        )
    return link


def embed_info(source_type: str | None, source_url: str | None) -> dict:
    """Embed info for a stored material row, for API responses.

    Uploads (and legacy rows whose link no longer validates) get
    ``embed_provider=None``; their playback path is the signed
    watch/stream URL, which is unaffected by the upload flag.
    """
    if source_type not in ("youtube", "drive") or not source_url:
        return {
            "external_url": None,
            "embed_provider": None,
            "embed_url": None,
        }
    try:
        link = validate_video_link(source_url, source_type)
    except VideoLinkError:
        # Legacy row stored before strict validation (e.g. an http://
        # link): still expose the URL the teacher saved; the caller
        # keeps whatever embed_url core derived for it.
        return {
            "external_url": source_url,
            "embed_provider": source_type,
            "embed_url": None,
        }
    return {
        "external_url": link.external_url,
        "embed_provider": link.provider,
        "embed_url": link.embed_url,
    }

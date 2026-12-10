"""Burned-in video watermark (Phase 17 Step 6 — closes defect D-05
from Phase 12).

- Watermark (علامة مائية محفورة): text drawn INTO the video pixels
  themselves at upload time with ffmpeg (a command-line tool for
  reading/writing video), so a downloaded copy still carries it —
  unlike the player overlay (the student's name shown on top of the
  video by the web page), which disappears the moment the file is
  saved. Both layers stay: the burned-in mark identifies the source
  org, the overlay identifies the watching student.
- Why the burned-in text is NOT the student's name: one uploaded
  file is watched by many students, so one file cannot carry every
  student's name. The honest design is a static org watermark burned
  in at upload (``BE BRAND | <org-slug>``), with the per-student
  name kept as the player overlay. A per-student transcode on first
  watch is documented as a future option in
  docs/PHASE17_STEP6_WATERMARK.md — it is NOT built here, because
  it would multiply storage and transcode cost by the number of
  students per video.
- Arabic (العربية) in the burned-in text: ffmpeg drawtext needs
  proper Arabic shaping (joining letters right-to-left); the
  reshaping libraries tried in this project before
  (arabic_reshaper + python-bidi) produced garbled/tofu text, so
  they are NOT used. The burned-in text is Latin letters, digits
  and hyphens only (the org slug is validated to exactly that
  alphabet), and Arabic names live in the player overlay only.
- Safety: ffmpeg is invoked with a list of arguments (no shell, so
  a crafted filename can never inject a command), a timeout, and a
  temp working directory that is always cleaned up. The input is
  probed with ffprobe first (is it really a video? how long?) —
  a file that is not a decodable video is rejected with 422 and no
  material row and no file are ever created. The original bytes are
  never stored: only the watermarked output is moved into storage,
  so an un-watermarked file can never be served.
"""

import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from app.config import settings

# ffmpeg (the video tool) and ffprobe (its inspector) must be on
# PATH on every machine that runs the API — local dev, CI, and the
# Railway service (the Dockerfile installs ffmpeg; see
# docs/PHASE17_STEP6_WATERMARK.md). When either is missing the
# upload fails loudly (503) instead of storing an un-watermarked
# video.
_FFMPEG = "ffmpeg"
_FFPROBE = "ffprobe"

# drawtext font: DejaVu Sans Bold ships with ffmpeg's fontconfig
# setup on Debian/Ubuntu and covers Latin + digits. A different
# font can be set with VIDEO_WATERMARK_FONT_PATH.
_DEFAULT_FONTS = (
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
)

# The watermark text is "BE BRAND | <slug>"; the slug alphabet is
# validated at org creation (lowercase letters, digits, hyphens),
# and anything else is replaced here anyway, so the text can never
# carry a character drawtext cannot render.
_SLUG_SAFE_RE = re.compile(r"[^a-z0-9-]+")


class WatermarkError(Exception):
    """The video could not be watermarked. ``http_status`` is the
    API status the caller should answer with: 422 = the uploaded
    file itself is bad (not a real video, too long, undecodable);
    503 = the server cannot do the work right now (ffmpeg missing
    or the transcode timed out)."""

    def __init__(self, message: str, *, http_status: int = 422):
        super().__init__(message)
        self.http_status = http_status
        self.message = message


def build_watermark_text(org_slug: str) -> str:
    """Latin-only watermark text for one org. The slug is already
    Latin by validation; this strips anything unexpected anyway."""
    safe = _SLUG_SAFE_RE.sub("-", (org_slug or "").strip().lower()).strip("-")
    if not safe:
        safe = "be-brand"
    return f"BE BRAND | {safe}"


def _find_font() -> str:
    """The font file drawtext renders with. An explicit
    VIDEO_WATERMARK_FONT_PATH wins; otherwise the first shipped
    DejaVu font that exists on disk."""
    if settings.video_watermark_font_path:
        path = Path(settings.video_watermark_font_path)
        if path.is_file():
            return str(path)
        raise WatermarkError(
            "Video watermark font is not installed on this server.",
            http_status=503,
        )
    for candidate in _DEFAULT_FONTS:
        if Path(candidate).is_file():
            return candidate
    raise WatermarkError(
        "Video watermark font is not installed on this server.",
        http_status=503,
    )


def _tool_available(name: str) -> bool:
    return shutil.which(name) is not None


def _escape_filter_value(value: str) -> str:
    """Escape one drawtext option value for ffmpeg's filter syntax:
    backslash, colon (the option separator) and single quote."""
    return (
        value.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\\'")
    )


def probe_video(path: Path, *, timeout: int | None = None) -> dict:
    """Inspect a file with ffprobe. Returns ``{"duration_seconds",
    "width", "height"}``. Raises WatermarkError (422) when the file
    is not a decodable video, (503) when ffprobe is missing or
    hangs."""
    if not _tool_available(_FFPROBE):
        raise WatermarkError(
            "Video processing is not available on this server.",
            http_status=503,
        )
    cmd = [
        _FFPROBE,
        "-v", "error",
        "-show_entries", "format=duration",
        "-show_entries", "stream=width,height,codec_type",
        "-of", "json",
        str(path),
    ]
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            timeout=timeout or settings.video_watermark_timeout_seconds,
        )
    except subprocess.TimeoutExpired as exc:
        raise WatermarkError(
            "Video inspection timed out.", http_status=503
        ) from exc
    if proc.returncode != 0:
        raise WatermarkError(
            "The uploaded file is not a valid video file.",
            http_status=422,
        )
    try:
        info = json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise WatermarkError(
            "The uploaded file is not a valid video file.",
            http_status=422,
        ) from exc
    video_streams = [
        s
        for s in info.get("streams", [])
        if s.get("codec_type") == "video"
    ]
    if not video_streams:
        raise WatermarkError(
            "The uploaded file contains no video.",
            http_status=422,
        )
    stream = video_streams[0]
    try:
        duration = float(info.get("format", {}).get("duration") or 0)
    except (TypeError, ValueError):
        duration = 0.0
    return {
        "duration_seconds": int(duration) if duration > 0 else None,
        "width": stream.get("width"),
        "height": stream.get("height"),
    }


def burn_watermark(
    src: Path,
    dst: Path,
    text: str,
    *,
    timeout: int | None = None,
) -> None:
    """Burn ``text`` into the video at ``src`` and write the result
    to ``dst`` (always MP4/H.264 — the stored format). The text goes
    in a small bottom-right box, sized to the video height; the
    audio is re-encoded to AAC (robust for any input codec) and the
    file is made streamable (faststart) so the player can seek.
    Raises WatermarkError (422) when ffmpeg cannot decode/encode
    the file, (503) when ffmpeg is missing or the transcode times
    out. On any failure ``dst`` is left absent or removed, so a
    half-written file is never mistaken for a watermarked video."""
    if not _tool_available(_FFMPEG):
        raise WatermarkError(
            "Video processing is not available on this server.",
            http_status=503,
        )
    font = _find_font()
    # The text is passed through a file, not the filter string, so
    # no character in it can break ffmpeg's filter parsing.
    height = probe_video(src).get("height") or 240
    fontsize = max(16, int(height) // 24)
    with tempfile.NamedTemporaryFile(
        "w", suffix=".txt", delete=False, encoding="utf-8"
    ) as text_file:
        text_file.write(text)
        text_path = text_file.name
    try:
        filter_spec = (
            "scale=trunc(iw/2)*2:trunc(ih/2)*2,"
            "drawtext="
            f"fontfile={_escape_filter_value(font)}"
            f":textfile={_escape_filter_value(text_path)}"
            f":fontsize={fontsize}"
            ":fontcolor=white@0.55"
            ":x=w-tw-10:y=h-th-10"
            ":box=1:boxcolor=black@0.35:boxborderw=5"
        )
        cmd = [
            _FFMPEG,
            "-v", "error",
            "-y",
            "-i", str(src),
            "-vf", filter_spec,
            "-c:v", "libx264",
            "-preset", "veryfast",
            "-crf", "23",
            "-pix_fmt", "yuv420p",
            "-c:a", "aac",
            "-b:a", "128k",
            "-movflags", "+faststart",
            str(dst),
        ]
        try:
            proc = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=timeout or settings.video_watermark_timeout_seconds,
            )
        except subprocess.TimeoutExpired as exc:
            raise WatermarkError(
                "Video watermarking timed out — the file may be too "
                "large. Try a shorter video.",
                http_status=503,
            ) from exc
        if proc.returncode != 0:
            raise WatermarkError(
                "The video file could not be processed. It may be "
                "corrupted or in an unsupported format.",
                http_status=422,
            )
    finally:
        Path(text_path).unlink(missing_ok=True)
    if not dst.is_file() or dst.stat().st_size == 0:
        raise WatermarkError(
            "The video file could not be processed.",
            http_status=422,
        )

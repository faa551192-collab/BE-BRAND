# Phase 17 Step 6 — Burned-in video watermark (ffmpeg) + flaky video-test fix

**Status:** DONE (local only — NOT pushed to GitHub, live Railway deployment untouched).
**Closes:** defect D-05 (open since Phase 12).

## What D-05 was

Phase 12 built video protection as signed expiring watch URLs, a
scope re-check at stream time, no-download delivery headers, and a
player overlay showing the student's name. What it did NOT build
was the server-side burned-in watermark: the student's/org's mark
inside the video pixels themselves, so a downloaded copy still
carries it. The Phase 12 doc said so honestly ("Not claimed as
complete"). This step makes it real.

## Design decision: what is burned in, and why not the student's name

**Burned in at upload:** `BE BRAND | <org-slug>` — one static
line, bottom-right corner, white at 55% opacity in a dark box,
sized to the video height. It identifies the **source org** and
deters re-upload: any copy of the file, wherever it is shared,
says which org it came from.

**Why not the student's name:** one uploaded file is watched by
many students, so one file cannot carry every student's name.
Burning a name at upload time is impossible without one file per
student. The per-student name stays where it can actually be
per-student: the **player overlay** (Phase 12, `WatchLesson.tsx`),
which shows the watching student's own name on top of the video.
The two layers do different jobs — org identity (burned in) and
student identity (overlay) — and both stay.

**Future option, NOT built:** transcode per-student on first
watch (a cached copy per student with their name burned in).
Cost at this scale: one transcode + one stored copy per
student-per-video (e.g. 30 students × 20 lessons = 600
transcodes and 600 files for one group), plus a watch-time wait
on first view. Not worth it while the overlay already names the
student on screen. Revisit only if re-uploaded copies become a
real problem and a worker service exists.

**Inline at upload, NOT a background job — on purpose.** A
transcode of a real lesson takes seconds to minutes, so a job
queue is the textbook answer — but no worker process exists in
production (the Railway deployment runs API + Postgres +
frontend only; there is no arq worker service), and Redis is not
installed in this sandbox either. A queued transcode job would
sit unprocessed forever and the video would never become
watchable. So the upload request itself runs ffmpeg (in a worker
thread, so the event loop stays responsive) and only the
watermarked file is ever stored. When a worker service exists,
this step can move to a job — `app/video_watermark.py` is
already a plain function a job can call, and the Step 5 job
machinery (retry, dead-letter, reaper) is the place to wire it.

## Arabic in the burned-in text

**Latin only.** ffmpeg drawtext needs proper Arabic shaping
(letters joining right-to-left); the reshaping libraries tried
in this project before (arabic_reshaper + python-bidi) produced
garbled/tofu text, so they are **NOT used**. The burned-in text
is `BE BRAND | <slug>` and the org slug is validated at creation
to lowercase letters, digits and hyphens only
(`app/organizations.py: validate_slug`), with a defensive strip
in `build_watermark_text` anyway. Arabic names live in the
player overlay only, where the browser renders them correctly.

## How it works

`backend/app/video_watermark.py` (new) + `core.upload_material`
(changed). No database migration — no schema change was needed.

1. Upload validation as before (role, group, plan gates, title,
   video MIME, 500 MB cap, non-empty).
2. The bytes are written to a scratch directory
   (`storage/.tmp/<material_id>/`, never the served location).
3. `ffprobe` inspects the file: is it really a decodable video?
   How long, how big? A file with no video stream, or that
   ffprobe cannot read, is rejected with **422
   `video_processing_error`** — no material row, no file.
   A video longer than `video_max_duration_seconds` (1 hour) is
   rejected with 422.
4. `ffmpeg` burns the text and writes MP4/H.264 to the scratch
   directory. The stored file is **always MP4** (`mime_type`
   becomes `video/mp4`, `duration_seconds` is set from the probe)
   whatever container was uploaded, and the storage key is
   `<organization_id>/<material_id>.mp4`.
5. Only on success is the watermarked file moved into storage
   and the row created. The scratch directory is removed in all
   cases. The original bytes are never stored and can never be
   served.

The exact ffmpeg command (list arguments, no shell — a crafted
filename can never inject a command):

```
ffmpeg -v error -y -i <input>
  -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2,
       drawtext=fontfile=<DejaVuSans-Bold.ttf>
                :textfile=<text file holding 'BE BRAND | <slug>'>
                :fontsize=<max(16, height//24)>
                :fontcolor=white@0.55
                :x=w-tw-10:y=h-th-10
                :box=1:boxcolor=black@0.35:boxborderw=5"
  -c:v libx264 -preset veryfast -crf 23 -pix_fmt yuv420p
  -c:a aac -b:a 128k -movflags +faststart <output.mp4>
```

Notes on the choices: the text goes through a **text file**,
not the filter string, so no character in it can break ffmpeg's
filter parsing; `scale` first forces even dimensions (H.264
needs them); audio is re-encoded to AAC (robust for any input
codec — a webm/mov/avi upload still works); `faststart` makes
the file streamable/seekable; the timeout
(`video_watermark_timeout_seconds`, 600 s) kills a hung
transcode and the upload fails loudly (503) instead of hanging.

## Failure handling

| Situation | Answer | What is stored |
|---|---|---|
| Not a video / no video stream / undecodable | 422 `video_processing_error` | Nothing — no row, no file |
| Video longer than 1 hour | 422 `validation_error` | Nothing |
| ffmpeg/ffprobe missing on the server | 503 `video_processing_error` | Nothing |
| Transcode times out | 503 `video_processing_error` | Nothing (scratch removed) |
| ffmpeg crashes mid-transcode | 422 `video_processing_error` | Nothing (partial output discarded) |

Files uploaded **before** this step (e.g. the Railway demo
data) have no burned-in watermark — they keep working under the
Phase 12 protections (signed URLs + overlay). Re-uploading a
video burns the mark in. No backfill is attempted: re-transcoding
old files would need the worker service that does not exist yet.

## Deployment note (open item for the parent)

ffmpeg + ffprobe must be on PATH wherever the API runs, or
**every** upload fails with 503. Done in this step:
`backend/Dockerfile` installs ffmpeg, and CI installs it when
absent (`.github/workflows/ci.yml`). **Not verified:** whether
the live Railway API service builds from this Dockerfile or from
Nixpacks — if Nixpacks, ffmpeg must be added to the Railway
service's packages before this step is deployed, or uploads will
503 in production. Do not deploy Step 6 to Railway until that is
confirmed.

## Verification evidence (real runs, this sandbox)

- ffmpeg 8.1.2 + ffprobe present; DejaVuSans-Bold.ttf present.
- Proof-of-concept transcode of a real 2 s test video: output
  is valid MP4/H.264 (320×240, 2.000 s), differs from the input.
  Pixel check on the first frame (raw RGB24, pure-Python
  comparison): bottom-right watermark region mean absolute
  difference **36.96** vs top-left control region **0.52**
  (re-encode noise) — the text is really in the pixels, ~70×
  above the noise floor.
- The same pixel check is automated in
  `backend/tests/test_video_watermark.py::_assert_watermarked`
  (watermark region > 10, control region < 3, ratio > 10×).

## The flaky test fix (P1, from Step 5)

`test_tampered_token_rejected` flipped the **last** character
of the base64url signature. Root cause: the 32-byte HMAC
signature encodes to 43 base64url chars, so the last char
carries 2 padding bits — flipping `A`↔`B` changes only those
bits and decodes to identical bytes ~6% of the time. The
production check was fine; the test's tamper method was flawed.
Reproduced standalone before the fix (200 trials each):
old signature-last-char method **11/200 tampered tokens
ACCEPTED (5.5%)**; the same flaw in the stream test's
`token[:-1] + "X"` **13/200 (6.5%)**; the fixed method (flip a
**middle** signature character) **0/200**.

Fix: both spots now tamper a middle character
(`_tamper_middle` in `test_video_protection.py`). No production
code changed. Evidence: the fixed test run **10× in a row, 10/10
passed**, plus `test_tampered_signature_rejected_repeatedly`
(50 in-process trials) in the new test file.

## Tests

New file `backend/tests/test_video_watermark.py` (8 tests):
unit — watermark text building (incl. Arabic never burned in),
ffprobe on a real video, ffprobe rejecting fake bytes, burn
output really watermarked (pixel check), burn rejecting a bad
video; repetition — tampered signature rejected 50×; integration
— upload burns the watermark end-to-end (stored file pixel
check + stream serves exactly the stored bytes), upload of
undecodable bytes rejected with no row and no file.

Updated: `test_video_protection.py` (flaky-test fix; uploads now
use a real 2 s ffmpeg test video — fake bytes are rejected by
design — stream asserts against the stored watermarked file);
`test_subscriptions.py` (video-limit test uploads a real video).
Shared helper: `tests/helpers.py::make_test_video_bytes`
(cached ffmpeg testsrc generation) + `ffmpeg_available()` skip
guard (tests needing ffmpeg skip, rather than fail, where it is
absent).

Full backend suite: **388 passed, 1 skipped, 0 failed** on real
PostgreSQL (380 baseline after Step 5 + 8 new in
`tests/test_video_watermark.py`; the 1 skip is the pre-existing
Redis live test — Redis is not installed in this VM; 708.84 s).
Frontend untouched — no frontend suite run needed.

## Files changed

- `backend/app/video_watermark.py` — **new**: probe + burn +
  text + font + `WatermarkError` (with HTTP status).
- `backend/app/core.py` — `upload_material` watermarks inline,
  stores only the MP4 output, sets `duration_seconds`;
  `_safe_filename` removed (unused — keys are now
  `<org>/<material_id>.mp4`); `asyncio`/`shutil` imports,
  `Organization` import.
- `backend/app/config.py` — `video_max_duration_seconds` (3600),
  `video_watermark_timeout_seconds` (600),
  `video_watermark_font_path` (optional override).
- `backend/app/routers/stream.py`, `backend/app/routers/learning.py`
  — docstrings updated (burned-in watermark is now real).
- `backend/Dockerfile` — installs ffmpeg.
- `.github/workflows/ci.yml` — installs ffmpeg when absent.
- `backend/tests/helpers.py` — `make_test_video_bytes`,
  `ffmpeg_available`.
- `backend/tests/test_video_watermark.py` — **new**, 8 tests.
- `backend/tests/test_video_protection.py` — flaky-test fix +
  real-video uploads.
- `backend/tests/test_subscriptions.py` — real-video upload.
- `docs/PHASE17_STEP6_WATERMARK.md` — **this file**.
- `docs/PHASE12_STUDENT_PARENT_EXPERIENCE.md` — D-05 marked fixed.
- `PROJECT_STATUS.md` — Step 6 recorded.

No Alembic migration (no schema change). No frontend change.

# Phase 20C — Homework file uploads + lesson videos (three sources) + watch tracking

**Status:** COMPLETE (local only, NOT pushed — continuous-work protocol;
nothing goes to GitHub until the owner says "ابعت").
**Date:** 2026-12-10. **Workstream C** of Phase 20 (plan items 11, 12).
**Migration:** `14e2d999611b` (revises `78dde795d522`), upgrade + downgrade
round-tripped on the dev DB.

## What was built

### 1. Homework uploads (photo / PDF)

- `POST /homework/{id}/submissions/file` (multipart) — STUDENT only, own
  linked record, enrolled in the group. Accepts JPEG / PNG / WebP and
  PDF only, max 10 MB (`homework_max_upload_bytes` in `app/config.py`),
  empty files rejected. The file ADDS to the submission — a text answer
  already submitted is kept. Re-uploading replaces the previous file
  (old bytes deleted). A graded submission is final: re-submit (text
  or file) is 422, same as before.
- `GET /homework/{id}/submissions/{student_id}/file` — auth-checked
  inline download (image/PDF opens in the browser) so the teacher
  opens the file and grades it with the existing
  `PATCH .../submissions/{student_id}` (grade is FINAL; assistants
  still cannot grade — `_homework_manage_scope` unchanged).
- Files live under `backend/storage/homework_submissions/<org>/<uuid><ext>`
  and are served only through that endpoint; the storage key is never
  exposed (the API returns `file_available` + mime / original name /
  size). Deleting a homework deletes its files too.
- Every grade still lands in the student file: the student-file
  homework entries now also carry `file_available`, `file_mime_type`,
  `file_original_name` (verified by test — grade 9 on a file
  submission appears in the file with `file_available: true`).
- Frontend (`Homework.tsx`): student file picker (photo/PDF) + upload
  button per homework, attached-file open button for student/parent/
  teacher; teacher grading dialog shows the attached file with an
  open button. Arabic + English i18n keys added with parity.

### 2. Lesson videos — three sources

- **Upload (exists, unchanged):** file upload, ffmpeg watermark,
  signed 15-min watch URL, protected player.
- **Google Drive (new):** `POST /learning-materials/link` with
  `source_type: "drive"` + a Drive link. The backend extracts the
  file id (`/file/d/<id>/` or `open?id=<id>`) and derives the
  `/preview` embed URL server-side; bad links are 422.
- **YouTube (new):** same endpoint with `source_type: "youtube"`.
  The backend extracts the 11-char video id (watch / youtu.be /
  embed / shorts) and derives a `youtube-nocookie` embed URL with
  `rel=0&modestbranding=1`.
- Link creation has the same writers as uploads (OWNER/ADMIN or the
  group's own teacher) and counts against the plan's video-lesson
  limit. Link materials have no file: `storage_key` / `mime_type` /
  `file_size_bytes` are NULL for them (migration makes the columns
  nullable; upload rows always set them). `GET .../watch` is 422 for
  links — there is no file to sign. Deleting a link lesson removes
  its watch segments too.
- Frontend (`Lessons.tsx`): source selector (upload / Drive / YouTube),
  URL field for links, per-row source badge, honest-limit note under
  the form. (`WatchLesson.tsx`): uploads play the signed video;
  YouTube/Drive play the server-derived embed in an iframe; the
  student-name watermark overlay stays on all three.

### 3. Watch tracking (real)

- `POST /learning-materials/{id}/watch-segments` — STUDENT only, own
  record. The player reports actually-played `[start, end)` intervals
  with `playback_rate`. Validation: `0 <= start < end`, segment at
  most 1 hour, end within the known duration (uploads) or 24 h (links),
  rate 0.25–4, at most 200 segments per report. Rate > 1.5 is flagged
  `high_speed`.
- `GET /learning-materials/{id}/watch-progress` — student sees own,
  parent sees a linked child's, staff pass `student_id`. Response:
  `watched_seconds` (UNION of segments — overlapping/repeated plays
  count once, skips never count), `watch_pct` (null when the lesson
  has no known duration — Drive/YouTube links), `segments_count`,
  `high_speed`.
- Frontend tracking: the `<video>` player reports segments on
  play/pause/seek/ended + a 10 s heartbeat (seeks close the open
  segment, so skipped parts never count). YouTube uses the IFrame API
  (1 s poll for currentTime/playbackRate + 15 s heartbeat) on the
  nocookie embed with `enablejsapi=1`. **Drive has no playback API,
  so no segments are reported for Drive links** — the UI says so
  instead of inventing watch time. Watch progress (seconds + % bar +
  high-speed flag) is shown to the student under the player.

## Honest limits (also stated in the UI copy where relevant)

1. **YouTube click-through cannot be fully blocked.** The nocookie
   embed with `rel=0`/`modestbranding=1` removes the related-video
   wall, and the watermark overlay sits on top, but the player itself
   can still open YouTube. A lesson that must not leak should be an
   upload. (`lessonLinkWatchNote`, `youtubeWatchNote` in the UI.)
2. **Screenshots / screen recording cannot be 100% blocked on the
   web.** The student-name watermark (burned-in for uploads, overlay
   for all sources) is the real traceability/deterrent.
3. **Uploaded files live on ephemeral container disk and vanish on
   redeploy** — homework files exactly like video uploads. Stated in
   the homework UI (`homeworkFileEphemeralNote`) and here.
4. **Watch % needs a known duration.** Uploads have one (ffprobe);
   Drive/YouTube links do not, so they report watched seconds only
   (YouTube) or nothing (Drive — no playback API).
5. A failed watch heartbeat is dropped, not retried — the next
   heartbeat reports the segments played after it; the lost seconds
   are the honest cost of a dropped request.

## Files created / modified (relative to the workstream copy root)

Created:
- `backend/alembic/versions/14e2d999611b_phase_20c_homework_uploads_lesson_sources.py`
- `backend/tests/test_phase20c.py` (9 tests)
- `admin-dashboard/src/__tests__/phase20c.test.tsx` (4 tests)
- `docs/PHASE20C_HOMEWORK_VIDEOS.md` (this file)

Modified:
- `backend/app/models.py` — file fields on `HomeworkSubmission`;
  `source_type`/`source_url` + nullable file columns on
  `LearningMaterial`; new `LessonWatchSegment` model.
- `backend/app/config.py` — `homework_max_upload_bytes` (10 MB).
- `backend/app/core.py` — `submit_homework_file`,
  `get_submission_file`, file cleanup in `delete_homework`,
  `_submission_out` file fields, Drive/YouTube URL parsers +
  `_embed_url_for`, `create_material_link`, watch-URL guard for
  links, segment cleanup + null-file guard in `delete_material`,
  `report_watch_segments` / `get_watch_progress` /
  `_watch_union_seconds`.
- `backend/app/teacher.py` — student-file homework entries carry
  file info.
- `backend/app/routers/homework.py` — `POST .../submissions/file`,
  `GET .../submissions/{student_id}/file`, `SubmissionOut` file fields.
- `backend/app/routers/learning.py` — `POST /learning-materials/link`,
  `POST .../watch-segments`, `GET .../watch-progress`,
  `MaterialOut` source/embed fields.
- `backend/tests/test_rls.py` — `lesson_watch_segments` in
  `TENANT_TABLES`.
- `admin-dashboard/src/lib/types.ts` — `MaterialSource`,
  `LearningMaterial.source_type/source_url/embed_url` (nullable file
  fields), `HomeworkSubmission` file fields, `WatchProgress`.
- `admin-dashboard/src/lib/i18n.tsx` — Phase 20C keys, AR + EN parity.
- `admin-dashboard/src/pages/Homework.tsx` — file upload + download.
- `admin-dashboard/src/pages/Lessons.tsx` — three-source creation form
  + source badges.
- `admin-dashboard/src/pages/WatchLesson.tsx` — three sources, watch
  tracker (upload + YouTube IFrame API), progress display, honest-limit copy. Cinema black/red look kept.
- `admin-dashboard/src/pages/StudentHome.tsx` — null-guard on
  `file_size_bytes` (now nullable for link lessons).

## Tests

- Backend `tests/test_phase20c.py`: 9 passed (parsers, union math,
  file upload/download/grade/student-file, validation + RBAC,
  link create/validate/scope, watch union/high-speed/scoping,
  validation + link no-duration).
- FULL backend suite (bebrand_test_c): **466 passed, 1 skipped,
  0 failed** (30:47; the 1 skip is pre-existing). First full run
  caught 1 failure — `test_migration_downgrade_upgrade_round_trip`
  failed because the downgrade re-added NOT NULL on
  `learning_materials` file columns while link rows held NULLs;
  fixed by deleting link rows in downgrade (with the platform
  sentinel RLS context) and re-verified: combined
  `test_phase20c + test_rls` 20 passed, then the full suite green.
- FULL frontend Vitest: **133 passed, 0 failed** (129 pre-existing
  + 4 new Phase 20C). Note: two earlier full runs showed varying
  failures (2, then 7) in UNRELATED tests while the backend suite
  was running concurrently on this 1.5-CPU VM — each failing test
  passes in isolation; with no competing load the full suite is
  green. That is CPU-starvation flakiness, not a code failure.
- `npx tsc --noEmit`: clean (exit 0).
- `npm run build`: passes (vite build + PWA precache; the
  >500 kB chunk warning is pre-existing).

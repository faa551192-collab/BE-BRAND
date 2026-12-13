# Video upload flag + Drive/YouTube link lessons

Owner decision (Dec 13, 2026): **direct video upload is disabled by
feature flag; lessons are added as Google Drive / YouTube links.**
Nothing was deleted — no upload code, no stored video, no rows.

## The flag

- Env: `VIDEO_UPLOAD_ENABLED` (default **false** / unset = off).
  Read in `backend/app/config.py` (`settings.video_upload_enabled`),
  enforced as a dependency on `POST /api/v1/learning-materials/upload`
  in `backend/app/routers/learning.py`, before any file bytes are
  spooled or transcoded.
- While off, upload returns **403** with error code
  `video_upload_disabled` and an Arabic-first message telling the
  teacher to add the lesson as a Drive/YouTube link instead.
- To re-enable uploads: set `VIDEO_UPLOAD_ENABLED=true` and restart
  the backend. No migration, no code change.
- The flag gates **only** the upload endpoint. Already-uploaded
  lessons keep listing, minting signed watch URLs
  (`GET /learning-materials/{id}/watch`) and streaming
  (`GET /api/v1/stream/{token}`) exactly as before, and watch
  tracking keeps working for them.

## Link lessons (the active path)

`POST /api/v1/learning-materials/link?organization_id=…` with either:

```json
{"title": "…", "external_url": "https://youtu.be/<id>"}
```

(provider inferred) or the legacy pair
`{"title": "…", "source_type": "drive"|"youtube", "source_url": "…"}`.
If both URL fields are sent they must agree.

Validation (`backend/app/video_links.py`, strict, before storage):

- `https://` only; no embedded credentials; no non-standard port.
- Exact allow-listed hosts only — YouTube: `youtube.com`,
  `www`/`m`/`music.youtube.com`, `youtube-nocookie.com` (+www),
  `youtu.be` (+www); Drive: `drive.google.com` (and
  `docs.google.com/file/d/…`, kept from Phase 20C). Lookalikes such
  as `youtube.com.evil.example` or `evil-youtube.com` are rejected.
- A real id must be extractable: 11-char YouTube id
  (`/watch?v=`, `youtu.be/`, `/embed/`, `/shorts/`, `/live/`, `/v/`)
  or a Drive file id (`/file/d/<id>/…`, `/open?id=`, `/uc?id=`).
  Channel, playlist and Drive **folder** links are rejected.
- `source_type`, when sent, must match the link's actual provider.

API responses for materials now carry embed info:
`external_url` (the teacher's link), `embed_provider`
(`"youtube"`/`"drive"`), and the canonical server-derived
`embed_url` (`youtube-nocookie.com/embed/<id>?rel=0&modestbranding=1`
or `drive.google.com/file/d/<id>/preview`). Uploads return all three
as `null` and play via the signed watch URL. `source_type` /
`source_url` are unchanged for backward compatibility.

## Watch tracking

Existing Phase 20C endpoints, unchanged, work for both sources:

- `POST /learning-materials/{id}/watch-segments` (STUDENT only):
  actually-played `{start, end, playback_rate}` intervals, stored in
  `lesson_watch_segments`.
- `GET /learning-materials/{id}/watch-progress`: `watched_seconds`
  (union of segments — overlaps/replays count once, skips never
  count), `watch_pct`, `segments_count`, `high_speed` (any segment
  above 1.5x), `duration_seconds`.

## Honest limits

- A YouTube/Drive embed **cannot fully block click-through** to the
  provider site, and screenshots / screen recording **cannot be
  fully blocked** on the web. The student-name overlay is
  traceability/deterrence, not prevention.
- Drive sharing is the teacher's responsibility: if the file is not
  shared "anyone with the link", students hit a Drive permission
  wall. Anyone who obtains that Drive link can open it outside the
  app — link lessons are not access-controlled the way signed
  upload streams are.
- Watch tracking is **client-reported**: the server validates
  ranges/rates and computes the union/percent/speed flag itself, but
  a modified client can fabricate segments. It is evidence of
  engagement, not proof of attention.
- Link lessons have no known duration, so `watch_pct` and
  `duration_seconds` are `null` for them; `watched_seconds` is the
  real number. (Uploaded lessons keep their probed duration and a
  real percent.)

## Tests

`backend/tests/test_video_upload_flag.py` — flag default/env parsing,
YouTube/Drive validation (good + lookalike/spoofed/mismatch cases),
flag-off 403 + Arabic error, flag-on upload, existing upload still
playing while the flag is off, link embed info on create/get, and
watch tracking (union, null percent, high-speed) on a link lesson.
`tests/conftest.py` enables the flag for the test environment only,
so the legacy upload/watermark/stream tests keep exercising that
path; production default stays off.

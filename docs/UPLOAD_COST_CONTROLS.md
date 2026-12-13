# Upload cost controls (Dec 13, 2026)

Owner decision: uploads must not force a server upgrade. Video
upload is flag-disabled (Drive/YouTube links instead — see
`VIDEO_UPLOAD_FLAG_AND_LINK_LESSONS.md`). This doc covers the
remaining uploads: student photos, logo, signature, payment
screenshots, homework photos/PDFs — all stored as bytes in
Postgres `stored_files` via `app/storage.py:put_stored_file`,
the single choke point every upload kind passes through.

## What is enforced now

1. **Auto image compression/resize** (`compress_image` in
   `app/storage.py`, Pillow): every JPEG/PNG/WebP is resized to a
   per-kind max dimension (student photo 800px, logo/signature
   1024px, payment screenshot 1600px, homework 1920px) and
   re-encoded (JPEG q80; alpha PNGs stay PNG). EXIF is stripped
   (privacy + bytes). Never stores more bytes than uploaded;
   undecodable/animated files pass through unchanged. PDFs are
   untouched. A 3000×2000 phone photo stored as a student photo
   drops by >50% in tests (typically far more for real photos).
2. **Per-file size caps** (pre-existing, kept): images 2 MB,
   homework 10 MB, DB CHECK 10 MB/row, max 10 files/homework.
3. **Plan storage budget**: `subscription_plans.max_storage_mb`
   (migration `stor00000001`, NULL = unlimited; all existing
   plans stay unlimited until the owner sets values). Enforced
   byte-accurately in `subscriptions.check_storage_limit` on every
   `put_stored_file` (replacement counts only the delta).
   **Trial is unlimited** (owner decision Dec 13). Usage shows as
   the `storage_mb` dimension in plan usage. SUPER_ADMIN sets it
   via plan create/update (`max_storage_mb`).
4. **Homework retention hook**: `purge_expired_homework_files`
   deletes homework file *bytes* older than
   `HOMEWORK_FILE_RETENTION_DAYS` (default **0 = keep forever**;
   nothing auto-deletes until the owner opts in). Submission
   rows/marks/feedback stay; the download then 404s gracefully.
   Month-close archiving of homework already exists in-app.

## Roadmap: object storage (step 7, money stage)

Long-term home for file bytes is cheap S3-compatible object
storage (e.g. Cloudflare R2 / Backblaze B2 — egress-cheap),
outside the app server and the database:

- `app/storage.py` is the swap point: `put/get/delete_stored_file`
  keep their signatures; only the byte backend changes
  (DB bytea → object store), plus a one-time backfill of existing
  `stored_files` rows.
- Serving stays auth-checked through the API (or short-lived
  signed URLs), so tenant isolation and finance privacy are
  unchanged.
- Trigger to build it: when stored bytes meaningfully grow DB
  size/backups (rule of thumb: >1–2 GB) or when paid hosting
  starts — whichever comes first. Until then compression + caps
  + plan budgets keep the bill flat.
- Videos stay link-only (Drive/YouTube) unless the owner
  re-enables upload; if re-enabled, they go straight to object
  storage, never the DB/disk.

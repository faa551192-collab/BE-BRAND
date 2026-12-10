# PHASE E — Notifications / WhatsApp

**Date:** 2026-12-09
**Status:** COMPLETE (local only — NOT pushed; owner decision: no pushes until he says "ابعت")
**Tests:** backend **258 passed, 7 skipped (pre-existing environment skips, e.g. the restore test needs a superuser-created database), 0 failed** — 265 total (249 baseline + 16 new), frontend **40/40** Vitest pass, `tsc` clean, `npm run build` passes (315.99 kB JS / 85.83 kB gzip, unchanged), smoke check **7/7** on a real backend (port 8001).

Terms, one line each at first use:
- **Provider (مزود):** an outside service that delivers a message to a parent's phone. The app talks to providers only through one interface (`NotificationProvider`), so WhatsApp can be swapped for SMS or email later without touching the rest of the code.
- **WhatsApp Business Cloud API:** Meta's official API for businesses to send WhatsApp messages. The app sends **template messages** (pre-written, Meta-approved texts with placeholders) — WhatsApp forbids free-form marketing messages to people who did not opt in.
- **Template (قالب):** a named, Meta-approved message with placeholders such as `{{1}}` (student name). The three templates below must be created AND approved in Meta's WhatsApp Manager before any real message can be sent; the code only references their names.
- **Opt-in (موافقة مسبقة):** a parent must explicitly agree to receive WhatsApp messages before anything is sent to them — enforced in the delivery job, never in the provider.
- **Cron job (مهمة دورية):** a job that runs on a schedule (here: every 15 minutes) and enqueues the individual delivery jobs.
- **Dead letter (رسالة ميتة):** a job that failed all 3 attempts — its row is marked `failed` with the error kept (Phase D).

## 1) What was done
- **Provider interface + two providers (`backend/app/messaging.py`):**
  - `NotificationProvider` — one `send(to, template, params)` method returning `{"provider_message_id": ...}` or raising `ProviderError`.
  - `LogOnlyProvider` (the default) — writes the message to the log and returns a fake id. Nothing leaves the server. Used when WhatsApp is not configured.
  - `WhatsAppCloudProvider` — the real Meta adapter: `POST https://graph.facebook.com/v19.0/{phone_number_id}/messages` with `Authorization: Bearer <token>` (token from env only, never logged), template payload with ordered body parameters. Unknown template / missing param → `ProviderError` before any HTTP call. HTTP ≥ 400 → `ProviderError` with the status and the (truncated) error body.
  - `get_provider()` picks WhatsApp only when BOTH `WHATSAPP_PHONE_NUMBER_ID` and `WHATSAPP_ACCESS_TOKEN` are set; otherwise log-only.
- **Three templates** (names prefixed `be_`): `be_attendance_reminder` (student_name, group_name, session_date), `be_late_fee_reminder` (student_name, amount_egp, due_date), `be_exam_result` (student_name, exam_title, marks, total_marks). `template_for_notification_type()` maps in-app types to templates: absence → attendance reminder, fee_due → late fee reminder, grade_posted → exam result. Other types (exam_created, payment_received, ...) have NO template and are never sent.
- **Parent opt-in (`notification_preferences` table):** one row per (user, org, channel). No row = opted OUT. Endpoints `GET /api/v1/me/notification-preferences?organization_id=` and `PUT /api/v1/me/notification-preferences` (upsert; the user id always comes from the token — a caller can never change anyone else's preference; non-members get 403).
- **Delivery job (`app/jobs.py`):** `deliver_notification(session, notification_id, provider=None)` — directly testable core; `deliver_notification_job` — arq wrapper with the shared retry/dead-letter bookkeeping (Phase D). Enforcement, in order: type must have a template → notification must name a student → recipient must have a phone number → recipient must have opted in. Any miss is recorded as `skipped` on the `notification_deliveries` row (with the reason), never silently dropped. A provider refusal is recorded as `failed` and re-raised so arq retries / dead-letters it. Params come from the real rows (exam/fee/group/student), never by parsing text — the one exception is the absence date, parsed from the notification title in our own fixed format (`غياب — YYYY-MM-DD`) with a fallback to the notification date.
- **Cron job:** `deliver_pending_whatsapp_job` every 15 minutes (`WorkerSettings.cron_jobs`) finds templated notifications with no delivery row yet (`find_pending_whatsapp_notifications`) and enqueues one delivery job per notification. Skipped notifications are recorded by the delivery job, so the cron never re-enqueues them.
- **Schema (Alembic migration `7f3e2a1b9c4d`, down_revision `6e7c55bf6c2b`):** new `notification_preferences` + `notification_deliveries` tables (both RLS + FORCE RLS, same pattern as Phase 15) and `notifications.student_id` (nullable, composite FK to students — the delivery job needs to know WHICH student a notification is about). `notifications.student_id` is now also set by `_notify_student_and_parents` (Phase 13 helper) for every new notification.
- **Config:** `WHATSAPP_PHONE_NUMBER_ID` / `WHATSAPP_ACCESS_TOKEN` in `app/config.py` (both optional, default None) + documented in `backend/.env.example`.

## 2) What was tested (real evidence)
- **Backend pytest (full suite): 258 passed, 7 skipped (pre-existing environment skips), 0 failed** on real PostgreSQL (249 baseline + 16 new in `tests/test_notifications_phase_e.py`).
- **Frontend: 40/40 Vitest pass**, `tsc` clean, `npm run build` passes (unchanged — no frontend code changed).
- **New tests:** WhatsApp adapter request shape (URL, Bearer header, template name/language/ordered params) against a fake HTTP transport — no real Meta call; HTTP 401 → `ProviderError`; unknown template / missing param → `ProviderError` with NO HTTP call; log-only provider returns a fake id; template mapping (3 mapped, 2 unmapped); opt-in GET/PUT round-trip + opt-out + non-member 403; delivery sends the exam result (correct template + params, delivery row `sent` + provider id) when opted in; delivery `skipped` when not opted in / no phone / no template; delivery `failed` + error kept when the provider refuses; pending finder returns only undelivered templated notifications.
- **RLS tests updated:** `TENANT_TABLES` now lists 19 tables (16 + `background_jobs` (Phase D — it was missing, which is why the first full post-D run failed 2 RLS tests) + the 2 new Phase E tables). All RLS tests pass.
- **Migration verified on the real dev DB:** both new tables exist with FORCE RLS = True; `notifications.student_id` column present.
- Real bugs found + fixed during the work (not hidden):
  1. The `notification_deliveries` FK could not reference `notifications.id` alone — the notifications table has no single-column PK (Phase 13 created only the composite UNIQUE (id, organization_id)). Fixed with a composite FK [notification_id, organization_id] (D-006 pattern).
  2. Test parents all shared one phone number — `users.phone` is UNIQUE, so later tests failed with UniqueViolationError. Fixed with a per-test unique phone generator.
  3. `NUMERIC(8,2)` marks come back as `Decimal("9.00")` — the WhatsApp param now strips trailing zeros (`9` not `9.00`).

## 3) Result
- All green: **backend 258 passed + 7 pre-existing skips, 0 failed; frontend 40/40, build OK.**
- One schema change (migration `7f3e2a1b9c4d`, tested on the real DB).
- **Nothing was pushed to GitHub** (continuous-work protocol).

## 4) Files changed (local only — NOT pushed)
| File | Change |
|---|---|
| `backend/app/messaging.py` | NEW — provider interface, WhatsApp adapter, templates |
| `backend/app/models.py` | NEW `NotificationPreference` + `NotificationDelivery`; `Notification.student_id` + composite FK |
| `backend/alembic/versions/7f3e2a1b9c4d_phase_e_notification_preferences_and_.py` | NEW migration (+ RLS + FORCE RLS) |
| `backend/app/jobs.py` | Delivery core + arq wrapper + pending finder + cron job (every 15 min) |
| `backend/app/routers/notification_preferences.py` | NEW — GET/PUT /me/notification-preferences |
| `backend/app/main.py` | Router registered |
| `backend/app/core.py` | `student_id` on new notifications; get/set_notification_preference |
| `backend/app/config.py` | `whatsapp_phone_number_id` / `whatsapp_access_token` |
| `backend/.env.example` | WhatsApp vars documented |
| `backend/tests/test_notifications_phase_e.py` | NEW — 16 tests |
| `backend/tests/test_rls.py` | TENANT_TABLES 16 → 19 (background_jobs + 2 Phase E tables) |
| `docs/PHASE_E_NOTIFICATIONS.md` | This file |
| `PROJECT_STATUS.md` | Phase E COMPLETE |

## 5) Open items / decisions for the owner
- **WhatsApp Business setup is an OWNER decision (still open):** the WhatsApp Business number, the access token, and the three templates must be created and APPROVED in Meta's WhatsApp Manager before any real message can be sent. Until then the app uses the log-only provider and nothing is sent. No credentials exist in code or Git.
- **Hosted Redis** is a Phase 16 decision (from Phase D).
- **npm audit** still could not run in the sandbox (from Phase C).
- **Sentry real DSN** still needed (from Phase B).
- **Phase E is NOT pushed** (continuous-work protocol).
- Known limitation: the delivery job sends to the recipient user's `phone`. If a parent's account has no phone, the message is skipped (recorded) — the student's `parent_phone` is NOT used as a fallback.
  - **FIXED in Phase 17 Step 3** (see `docs/PHASE17_STEP3_WHATSAPP.md`): one validated resolver (`app/contacts.py`) now falls back to `students.parent_phone` (with its own consent flag `parent_whatsapp_opted_in`), a student recipient's own phone is never used, and ambiguous contacts are rejected instead of guessed. The LogOnly provider is also dev-only now — it fails loudly outside development instead of recording fake deliveries.

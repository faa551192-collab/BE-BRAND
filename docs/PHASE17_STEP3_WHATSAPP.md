# PHASE 17 STEP 3 — WhatsApp contact resolution + delivery integrity

**Date:** 2026-12-09
**Status:** COMPLETE (local only — NOT pushed; owner decision: no pushes until he says "ابعت")
**Tests:** backend **331 passed, 1 skipped, 0 failed** (304 passed + 2 skipped baseline after Step 2, + 26 new Step 3 tests, + 1 previously-skipped test now passing); frontend untouched (no frontend code changed).
**Migration:** `d4e2cea3b2f9` (down_revision `f05435a18077`, applied + downgrade/upgrade round-trip tested on the real dev DB).

Terms, one line each at first use:
- **Provider (مزود):** an outside service that delivers a message to a parent's phone. The app talks to providers only through one interface (`NotificationProvider`).
- **Log-only provider:** a fake provider that writes the message to the server log and returns a made-up delivery id. Nothing is ever sent. Dev-only since this step.
- **Contact resolution (تحديد جهة الاتصال):** deciding, for one notification, WHICH phone number the WhatsApp message goes to. One resolver, one policy — no code path may pick a number on its own.
- **E.164:** the international phone format WhatsApp requires: `+` + country code + number, e.g. `+201012345678` (`20` = Egypt).
- **Opt-in (موافقة مسبقة):** a parent must explicitly agree to receive WhatsApp messages before anything is sent to them — checked at send time against the person (or the recorded consent) that owns the resolved number.
- **Idempotency key (مفتاح منع التكرار):** a fixed key per notification (`whatsapp:<notification-id>`) so a retried job recognises a send that already happened instead of sending the same message twice.
- **Dead letter (رسالة ميتة):** a job that failed all its attempts — its row is marked `failed` with the error kept (Phase D).
- **Backoff (تأخير متزايد):** waiting longer before each retry, so a failing provider is not hammered.
- **Webhook:** a URL Meta calls to tell the app something happened later (e.g. "the message was delivered to the phone"). Not built yet.

## 1) What the audit flagged (and what was actually true)

1. **The LogOnly default silently pretended delivery.** True. `get_provider()` returned the log-only provider whenever WhatsApp credentials were missing — in ANY environment — and `deliver_notification` recorded the fake id (`log-only-be_exam_result`) with status `sent`. In production without credentials, every message would have looked delivered while nothing was sent.
2. **Contact resolution had no validated policy, including a reported `parent_phone` fallback issue.** True, and the issue was precise (Phase E doc §5 already named it): the delivery job sent to the recipient user's `users.phone` ONLY and never looked at `students.parent_phone`. Two real consequences: (a) a parent who never created a login account — the common case, the teacher records the number at enrollment — could never receive WhatsApp even though the number was on file; (b) a notification addressed to the student's own account was sent to the STUDENT's phone, although all three templates are written to the parent ("أهلاً {parent_name}…").
3. **Delivery status / retry / duplicates / opt-in.** Partly true. Opt-in WAS checked (against the recipient user) and failures WERE recorded — but: a `failed` delivery was never retried by the cron (the finder only picked notifications with NO delivery row); there was no attempt count and no cap; a re-run after a successful send would have sent the same message twice (no idempotency); and there was no `queued`/`delivered` state.

## 2) What was done

### a. Provider honesty (`backend/app/config.py`, `backend/app/messaging.py`, `backend/app/main.py`)

- New settings: `APP_ENVIRONMENT` (default `development`) and `MESSAGING_ALLOW_LOG_ONLY` (default `false`).
- `get_provider()` now: real WhatsApp credentials → `WhatsAppCloudProvider`; one of the two credentials set without the other → `ProviderMisconfigured` ("half-configured", loud); no credentials → `LogOnlyProvider` ONLY in development or with the explicit flag, otherwise `ProviderMisconfigured` ("No WhatsApp provider is configured…").
- `LogOnlyProvider.send` refuses at send time too (defense in depth) when log-only is not allowed in this environment.
- `deliver_notification` records a `ProviderMisconfigured` as `failed` with the loud error and re-raises — the job dead-letters and the admin sees it. It is never recorded as `sent`, and its `provider_message_id` stays empty.
- Startup log: the app logs one line at boot stating the active messaging provider (`log_only`, `whatsapp_cloud`, or `MISCONFIGURED: …` as an ERROR). A misconfiguration does not stop boot — the API still works; WhatsApp sends fail loudly instead.
- The fake provider used in tests is injected directly into `deliver_notification(provider=…)` by tests ONLY; production code never passes a provider, so a fake is unreachable from production config.

### b. Contact-resolution policy (`backend/app/contacts.py` — NEW, single resolver)

`resolve_whatsapp_contact(session, notification, student)` — the ONLY place a WhatsApp number is chosen. Order, first usable number wins:

1. **The recipient parent's own account phone** — when the recipient is a parent linked to this student (`guardian_links`), use that parent's `users.phone`.
2. **A linked guardian's phone** — when the recipient is the STUDENT's own account, use a linked guardian's `users.phone`. Exactly ONE distinct usable number must exist: two guardians with different numbers is AMBIGUOUS and the message is rejected, never guessed. (Another guardian's phone is NOT used for a parent recipient's row: that guardian gets their own notification row, and sending this row to them would deliver the same message twice.)
3. **The student's `parent_phone`** — the parent number recorded at enrollment. Used only when no account phone above is usable. This is the fix for the reported fallback issue: `parent_phone` is now a real fallback instead of ignored.

Rules:
- Every number is normalized to E.164 and validated before use (`normalize_phone`): `01012345678` / `010 1234 5678` / `201012345678` / `00201012345678` → `+201012345678`; an Egyptian number must match a mobile prefix (010/011/012/015) — landlines and short numbers are rejected; a non-Egyptian number must be valid E.164. An invalid number is treated as if it did not exist (the error names the source), never sent to as typed.
- A student account's own phone is NEVER used for WhatsApp (templates are parent-facing).
- Unresolvable or ambiguous contacts raise `ContactResolutionError` with a clear reason — the delivery job records it as `skipped` with that reason. Nothing is guessed.
- **Opt-in for `parent_phone`:** a bare number belongs to no user account, so no `NotificationPreference` row can cover it. Consent is recorded on the student row itself — new column `students.parent_whatsapp_opted_in` (default false, set by org staff via the student create/update API when the parent agrees in person / at the center). No consent on file = no WhatsApp to that number, ever. A parent's own opt-in row governs only messages to that parent's own account phone — it does NOT authorize the bare `parent_phone` number, which may belong to the other parent.

### c. Delivery integrity (`backend/app/jobs.py`, `backend/app/models.py`)

- Every send attempt is counted on the delivery row (`attempts`, `last_attempt_at`) — incremented BEFORE the send, so a crash mid-send still counts.
- **Retry cap:** `MAX_DELIVERY_ATTEMPTS = 3` in total (across arq retries AND cron re-enqueues). A failed delivery at the cap stays `failed` with the error kept and is never attempted again; the cron finder excludes it.
- **Cron retries failures:** `find_pending_whatsapp_notifications` now also returns `failed` deliveries with attempts left (the 15-minute cron spacing is their backoff); sent / skipped / queued / delivered / capped-failed are never re-enqueued.
- **Idempotency:** each delivery row carries a fixed `idempotency_key` (`whatsapp:<notification-id>`, unique). A delivery already `sent` returns `already_sent` without calling the provider again — a retried job can never duplicate a message.
- **Queued state:** the cron marks the delivery row `queued` when its job is enqueued (and restores the previous state / removes the fresh row if enqueueing fails), so one notification gets exactly one job and a second cron run never double-enqueues.
- **Opt-in at send time:** checked against the owner of the resolved number (that user's preference row, or the student flag for `parent_phone`). No opt-in = `skipped` (skipped-opt-out), never sent.
- Status vocabulary grew: `pending`, `queued`, `sent`, `delivered`, `failed`, `skipped`. `delivered` is reserved for the future WhatsApp delivery webhook (not built — no real WhatsApp setup yet); `mark_notification_delivered()` is the hook it will call, and it only moves a `sent` row.
- Schema (migration `d4e2cea3b2f9`): `students.parent_whatsapp_opted_in` (BOOLEAN NOT NULL DEFAULT false); `notification_deliveries.attempts` (INT NOT NULL DEFAULT 0), `idempotency_key` (TEXT, unique, backfilled `whatsapp:<id>` for existing rows), `last_attempt_at`; status check extended with `queued` + `delivered`. No new table, so no RLS change.

### d. API surface (small)

- `POST /students` and `PATCH /students/{id}` accept `parent_whatsapp_opted_in` (create defaults false; update: omitted = no change); `StudentOut` returns it. No frontend code changed.

## 3) What was tested (real evidence)

- **Backend pytest (full suite): 331 passed, 1 skipped, 0 failed** on real PostgreSQL (304 passed + 2 skipped baseline after Step 2; +26 new Step 3 tests, +1 previously-skipped test now passing). Frontend untouched — no frontend run (no frontend code changed).
- **New tests** (`tests/test_whatsapp_phase17_step3.py`, 26 tests): Egyptian normalization (local / spaced / dashed / `20…` / `0020…` forms → E.164) + rejection of short/long/landline/wrong-prefix numbers + non-Egyptian E.164 accepted; provider guard (raises outside dev without credentials; raises when half-configured; log-only allowed in dev and with the explicit flag; `LogOnlyProvider.send` refuses outside dev; startup description reports MISCONFIGURED); contact resolution (parent account phone used + normalized; `parent_phone` fallback sends once the flag is set; `parent_phone` without consent skips with the opt-in reason; invalid `parent_phone` skips as "no usable phone"; student recipient uses the guardian's phone, never the student's own; two guardians with different numbers skip as ambiguous; no-guardian student recipient uses `parent_phone` + flag; guardian phone without guardian opt-in skips); delivery integrity (re-send returns `already_sent`, provider called once, attempts stay 1; retry cap — 3 failures then the 4th call never touches the provider and returns `max_attempts_reached`; failed delivery is re-found by the finder, sent one is not; `mark_notification_delivered` moves `sent` → `delivered` and is a no-op afterwards; cron marks the delivery `queued` and never double-enqueues); misconfigured provider in production fails loudly (`ProviderMisconfigured` raised, delivery `failed`, no provider id); student API sets/toggles the consent flag.
- **Existing Phase E tests still pass** (16 tests) — one helper fix was needed: the shared test phone generator produced an 11-digit-after-+20 number, invalid under the new strict Egyptian validation; it now generates valid `+2010…` numbers.
- **Migration verified on the real dev DB:** upgrade → head `d4e2cea3b2f9`, downgrade → `f05435a18077`, upgrade again → head; columns + new status check confirmed by querying the live schema.

## 4) Result

- Provider honesty, contact resolution, and delivery integrity are all implemented, tested, and green: **backend 331 passed + 1 pre-existing skip, 0 failed**.
- The `parent_phone` fallback issue is fixed (see §2b) — with its own consent flag, so the fix cannot become a spam channel.
- **Nothing was pushed to GitHub** (continuous-work protocol).

## 5) Files changed (local only — NOT pushed)

| File | Change |
|---|---|
| `backend/app/contacts.py` | NEW — `normalize_phone`, `resolve_whatsapp_contact`, `ContactResolutionError`, `ResolvedContact` |
| `backend/app/messaging.py` | `ProviderMisconfigured`, `log_only_allowed()`, guard in `get_provider()` + `LogOnlyProvider.send`, half-configured check, `describe_active_provider()` |
| `backend/app/config.py` | `app_environment`, `messaging_allow_log_only` |
| `backend/app/models.py` | `Student.parent_whatsapp_opted_in`; `NotificationDelivery.attempts` / `idempotency_key` / `last_attempt_at`; status check +`queued`/`delivered` |
| `backend/alembic/versions/d4e2cea3b2f9_phase_17_step_3_whatsapp_contact_resolution_.py` | NEW migration |
| `backend/app/jobs.py` | `MAX_DELIVERY_ATTEMPTS`, idempotency + retry cap + attempt counting in `deliver_notification`, opt-in against the resolved number's owner, `ProviderMisconfigured` recorded as failed, finder retries failed deliveries, cron marks `queued`, `mark_notification_delivered()` |
| `backend/app/core.py` | `parent_whatsapp_opted_in` in `create_student` / `update_student` |
| `backend/app/routers/students.py` | `parent_whatsapp_opted_in` in create/update request + `StudentOut` |
| `backend/app/main.py` | Startup log line stating the active messaging provider (lifespan) |
| `backend/.env.example` | `APP_ENVIRONMENT`, `MESSAGING_ALLOW_LOG_ONLY` documented |
| `backend/tests/test_whatsapp_phase17_step3.py` | NEW — 26 tests |
| `backend/tests/test_notifications_phase_e.py` | Test phone generator now yields valid Egyptian E.164 numbers |
| `docs/PHASE17_STEP3_WHATSAPP.md` | This file |
| `docs/PHASE_E_NOTIFICATIONS.md` | §5 limitation (parent_phone fallback) marked FIXED |
| `PROJECT_STATUS.md` | Phase 17 Step 3 COMPLETE |
| `DECISION_LOG.md` | D-014 |

## 6) Open items / decisions for the owner

- **WhatsApp Business setup is STILL an owner decision (open):** nothing real can be sent until the owner creates, in Meta's WhatsApp Manager / Meta Business Suite — (1) a WhatsApp Business account + a business phone number, (2) the phone number ID (`WHATSAPP_PHONE_NUMBER_ID`), (3) a permanent access token (`WHATSAPP_ACCESS_TOKEN`), (4) the three templates created AND approved: `be_attendance_reminder`, `be_late_fee_reminder`, `be_exam_result` (Arabic, with the exact placeholders the code sends). Then the two values go into the server environment ONLY (Railway variables for the live app) — never in code or Git. No account was created and no key was requested in this step.
- **Delivery confirmation webhook (not built):** Meta can call back when a message is actually delivered; the `delivered` status and `mark_notification_delivered()` are ready for it, but the webhook endpoint itself is future work — it needs the real WhatsApp setup first.
- **Consent collection:** for parents without app accounts, staff must record `parent_whatsapp_opted_in` on the student record when the parent agrees (in person / at the center). The CSV student import does not set this flag yet — imported students default to no consent.
- **Sentry real DSN** still needed (from Phase B). **Paymob keys** still needed (Phase F). **Playwright browser download approval** still open (Phase H5). **Plan prices** were decided (130/150 EGP, Step 1).
- **Phase 17 Step 3 is NOT pushed** (continuous-work protocol).

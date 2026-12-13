# WhatsApp templates + OTP — ready, keys pending owner

**Status:** backend ready locally, NOT pushed, NOT live. Real sending
is **OFF** until the owner provides WhatsApp Business keys. Nothing
in this wave pretends otherwise: with no keys outside development,
utility sends fail loudly (`ProviderMisconfigured`) with a manual
wa.me fallback payload for staff, and OTP codes are not minted at
all. `GET /api/v1/auth/whatsapp-otp/status` reports the honest
state (`off_no_keys` / `misconfigured_half_configured` /
`log_only_dev` / `whatsapp_cloud`) without exposing keys.

Terms, one line each:
- **Template (قالب):** a pre-written message Meta must approve before
  the platform may send it; `{{1}}` etc. are filled per message.
- **Utility template:** transactional update the parent asked for
  (absence, fee reminder, receipt, grade). Needs recorded opt-in.
- **Authentication template:** Meta's one-time-code format with a
  copy-code button. User-initiated; no marketing opt-in needed.
- **OTP:** a 6-digit one-time code, valid 10 minutes, single-use.
- **Manual fallback:** a ready wa.me link staff tap to send from
  their own WhatsApp. It is `not_sent` until tapped — never a
  delivery record.

## 1) Audit findings (what was true before this wave)

1. Only 3 templates existed, and **absence mapped to
   `be_attendance_reminder` whose body says "your child has a
   session today"** — the opposite of an absence alert. Fixed:
   `be_absence_alert` is the absence template; the reminder stays
   in the catalog for pre-session reminders.
2. `payment_received` notifications had **no WhatsApp template**, so
   the digital receipt (owner spec) could never send. Fixed:
   `be_payment_receipt`, wired into the delivery job with amount,
   date, and remaining balance from the real payment/fee rows.
3. **No OTP existed** (forgot-password was email-token only, and
   that token had no delivery channel). Built: `app/otp.py`.
4. The homework «بلّغ ولي الأمر» wa.me link was handed out
   **without checking WhatsApp opt-in**. Fixed: withheld until
   consent is recorded (`whatsapp_opted_in` in the response).
5. Guardian-consent WhatsApp opt-in (`guardian_consents`) was
   recorded but **never consulted** by the delivery job. Fixed: an
   active (not withdrawn) consent covering the exact number counts
   for the `parent_phone` source, alongside the student-row flag.
6. Already correct and kept: provider honesty (log-only dev-only,
   half-configured fails loudly), single contact-resolution policy,
   opt-in at send time, idempotency, retry cap, queued state.

## 2) Template catalog (submit these in Meta WhatsApp Manager)

Source of truth: `app/messaging.py` `TEMPLATES` /
`template_catalog()`. Language `ar` for all.

| Name | Category | Body | Params |
|---|---|---|---|
| `be_absence_alert` | utility | السلام عليكم، نبلغكم أن الطالب {{1}} كان غائبًا عن حصة {{2}} يوم {{3}}. برجاء المتابعة معنا إذا كان هناك عذر. | student, group, date |
| `be_attendance_reminder` | utility | السلام عليكم، نذكّركم أن الطالب {{1}} لديه حصة {{2}} يوم {{3}}. | student, group, date |
| `be_late_fee_reminder` | utility | السلام عليكم، نذكّركم أن رسوم الطالب {{1}} بمبلغ {{2}} جنيه مستحقة يوم {{3}}. برجاء السداد في أقرب وقت. | student, amount EGP, due date |
| `be_payment_receipt` | utility | السلام عليكم، تم استلام مبلغ {{2}} جنيه عن الطالب {{1}} بتاريخ {{3}}. المتبقي من الرسوم: {{4}} جنيه. شكرًا لكم. | student, amount, date, remaining |
| `be_exam_result` | utility | السلام عليكم، نتيجة الطالب {{1}} في {{2}}: {{3}} من {{4}}. | student, exam, marks, total |
| `be_otp_password_reset` | authentication | {{1}} هو رمز التحقق الخاص بك لإعادة تعيين كلمة المرور. لأمانك، لا تشارك هذا الرمز مع أي شخص. + copy-code button | code |
| `be_otp_account_activation` | authentication | {{1}} هو رمز تفعيل حسابك. لأمانك، لا تشارك هذا الرمز مع أي شخص. + copy-code button | code |

Examples for Meta submission are in the catalog (`examples` per
template). Approval lives in Meta; the code cannot see it and never
claims it (`templates_must_be_approved_in_meta: true` in status).

## 3) OTP service (`app/otp.py`, endpoints in `routers/auth.py`)

- `POST /auth/otp/password-reset/request {phone}` →
  `POST /auth/otp/password-reset/confirm {phone, code, new_password}`
- `POST /auth/otp/account-activation/request {phone}` →
  `POST /auth/otp/account-activation/confirm {phone, code}`
  (sets `users.phone` normalized + `users.phone_verified_at`;
  deliberately does **not** flip `is_active`).
- **Uniform response:** request endpoints return the identical body
  for existing account / unknown number / rate-limited / provider
  off; dispatch runs in a background task after the response so
  Meta latency cannot enumerate accounts.
- **Hashed:** only HMAC-SHA256 (server-secret keyed, bound to
  purpose+user+phone) is stored; the code is never logged (the
  log-only provider redacts code params too).
- **Expiry/single-use/attempts:** 10 minutes, consumed on success,
  5 wrong tries burn it, a new code burns earlier ones.
- **Rate limits counted in the DB** (`whatsapp_otp_requests`,
  phone/IP stored only as HMAC hashes): 3 requests/phone+purpose
  per 15 min, 60s resend cooldown, 10 requests/IP/hour, 10 failed
  verifications/phone+purpose per 15 min. Refused requests do not
  extend the victim's lockout.
- **Opt-in:** OTP is user-initiated authentication — requesting a
  code to your own linked number is the consent for that message.
  Utility templates keep separate opt-in enforcement. There is no
  manual wa.me fallback for OTPs (a code in a link would leak).
- **Honest delivery state** per code: `pending → sent` only when
  Meta accepts; `log_only` / `failed` / `provider_off` otherwise.
- Password-reset confirm revokes all sessions and audit-logs;
  a weak new password is refused before the code is consumed.

Migration `waotp0000001`: `users.phone_verified_at`,
`whatsapp_otp_codes`, `whatsapp_otp_requests` (platform tables like
`password_resets`, no RLS). It chains after the parallel Dec 13
billing migration `bill00000001`; if pushed without that batch,
rebase `down_revision` to `stor00000001`.

## 4) Manual wa.me fallback (`manual_fallback_payload`)

For staff while keys are pending: `{status:
manual_action_required, delivery: not_sent, whatsapp_url, message}`.
Without recorded opt-in it returns `blocked_opt_out` with **no link
and no message text**; an unusable number returns
`blocked_invalid_phone`; OTP templates are refused outright. When
the delivery job hits a misconfigured provider, the raised error
carries this payload (`exc.manual_fallback`) and the delivery row
stays `failed` — never `sent`.

## 5) Owner steps to go live (keys pending)

1. Meta Business Suite → WhatsApp Business account + business number.
2. Create + get approval for the 7 templates above (exact names).
3. Put `WHATSAPP_PHONE_NUMBER_ID` + `WHATSAPP_ACCESS_TOKEN` (and
   optionally `OTP_HMAC_SECRET`) in the server environment only.
4. Record parent WhatsApp consent (student flag, guardian consent,
   or parent preference) — no consent, no utility message, by design.

Not built (unchanged): Meta delivery webhook (`delivered` status
hook exists), frontend screens for OTP entry (backend endpoints are
ready), automatic payment-reminder scheduling (fee_due notifications
already flow through the same job when created).

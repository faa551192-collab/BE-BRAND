# Environment variables — names only

> **Names only. Never put a value in this file, in git, in chat, or in a
> screenshot.** Values live in the host's variable store (Railway) or in a
> local, git-ignored `.env`. Template files: `backend/.env.example`,
> `admin-dashboard/.env.example` (copy locally, fill locally, never commit
> the filled copy).

Source of truth for backend names: `backend/app/config.py` (`Settings`,
pydantic-settings, reads `backend/.env` locally) plus
`backend/.env.example`. Frontend names are build-time `VITE_*` variables —
anything prefixed `VITE_` is shipped to the browser, so **no secret may
ever use that prefix**.

## Required in production (backend)

| Name | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection for the API/worker |
| `JWT_SECRET_KEY` | Signing key for access/refresh tokens |
| `APP_ENVIRONMENT` | `production` on the live services (shown by `/health`) |
| `CORS_ALLOW_ORIGINS` | Allowed frontend origins |
| `COOKIE_SECURE` / `COOKIE_SAMESITE` / `COOKIE_DOMAIN` | Session cookie hardening behind HTTPS |

## Required for specific features (backend)

| Name | Needed when |
|---|---|
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT` | Error reporting (live in production; `/health` reports `sentry: true/false` only) |
| `REDIS_URL` | Background worker / queue (`backend/worker.py`) |
| `RATE_LIMIT_BACKEND` | Rate-limit store selection |
| `OTP_HMAC_SECRET` | Phone OTP hashing |
| `TOTP_ENCRYPTION_SECRET` | Encrypting TOTP enrollments at rest |
| `WHATSAPP_ENCRYPTION_SECRET` | Encrypting per-teacher WhatsApp credentials |
| `META_APP_ID`, `META_APP_SECRET`, `META_EMBEDDED_SIGNUP_CONFIG_ID`, `META_WEBHOOK_VERIFY_TOKEN` | Meta/WhatsApp embedded signup + webhooks |
| `VIDEO_SIGNING_SECRET` | Signed lesson-video links (`VIDEO_UPLOAD_ENABLED` stays off until the owner re-enables uploads) |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web push (not yet live) |
| `PLATFORM_VODAFONE_CASH_NUMBER`, `PLATFORM_INSTAPAY_HANDLE`, `PLATFORM_INSTAPAY_LINK` | Platform collection destinations (Vodafone Cash / InstaPay only) |
| `ALERT_WEBHOOK_URL` | Optional degraded-health alert webhook (URL itself is secret) |
| `BACKUP_AGE_RECIPIENT` | Public age key for encrypted backups — public key only, never the private key (see `docs/BACKUP_AND_RESTORE.md`) |

## Dormant / do not enable without an owner decision

| Name | State |
|---|---|
| `CARD_PAYMENTS_ENABLED` | Off. Card code is dormant; payments are Vodafone Cash and/or InstaPay only |
| `PAYMOB_API_KEY`, `PAYMOB_INTEGRATION_ID`, `PAYMOB_IFRAME_ID`, `PAYMOB_HMAC_SECRET` | Dormant card-gateway settings; leave unset |
| `VIDEO_UPLOAD_ENABLED` | Off until the owner re-activates lesson-video upload |
| `MESSAGING_ALLOW_LOG_ONLY`, `PAYMENTS_ALLOW_LOG_ONLY` | Local/dev escape hatches; must be off in production |
| `DEBUG` | Must be off in production |

## Tuning (safe defaults exist in `backend/app/config.py`)

`APP_NAME`, `APP_VERSION`, `LOG_LEVEL`, `TRUST_PROXY_HEADERS`,
`ACCESS_TOKEN_EXPIRE_MINUTES`, `REFRESH_TOKEN_EXPIRE_DAYS`,
`PASSWORD_RESET_EXPIRE_MINUTES`, `LOGIN_MAX_FAILURES_PER_ACCOUNT`,
`LOGIN_MAX_FAILURES_PER_IP`, `LOGIN_LOCKOUT_MINUTES`,
`API_RATE_LIMIT_PER_MINUTE`, `API_RATE_LIMIT_WINDOW_SECONDS`,
`SUPPORT_MAX_DURATION_MINUTES`, `ARGON2_TIME_COST`,
`ARGON2_MEMORY_COST`, `ARGON2_PARALLELISM`, `OTP_EXPIRE_MINUTES`,
`OTP_MAX_VERIFY_ATTEMPTS`, `OTP_MAX_REQUESTS_PER_PHONE`,
`OTP_REQUEST_WINDOW_MINUTES`, `OTP_RESEND_COOLDOWN_SECONDS`,
`OTP_MAX_REQUESTS_PER_IP`, `OTP_IP_WINDOW_MINUTES`,
`BILLING_PERIOD_DAYS`, `BILLING_GRACE_DAYS`,
`WHATSAPP_ADDON_PRICE_PIASTERS`, `WHATSAPP_ADDON_PERIOD_DAYS`,
`WHATSAPP_ADDON_INCLUDED_MESSAGES`, `WHATSAPP_MAX_PENDING_PER_CRON`,
`STORAGE_DIR`, `VIDEO_MAX_UPLOAD_BYTES`, `VIDEO_MAX_DURATION_SECONDS`,
`VIDEO_WATCH_TTL_SECONDS`, `VIDEO_WATERMARK_TIMEOUT_SECONDS`,
`VIDEO_WATERMARK_FONT_PATH`, `HOMEWORK_MAX_UPLOAD_BYTES`,
`HOMEWORK_FILE_RETENTION_DAYS`.

## Frontend (build-time, public by definition)

| Name | Purpose |
|---|---|
| `VITE_API_URL` | API base URL baked into the build (defaults to the local API in dev) |

## Local/test only

| Name | Purpose |
|---|---|
| `TEST_DATABASE_URL` | Separate database for the backend test suite — never point it at production |

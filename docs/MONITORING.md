# Monitoring & alerting — runbook (launch blocker, Dec 13)

Status: code wiring verified locally; **Sentry DSN + uptime monitor
are owner steps** (below). Nothing here needs a code change to turn
on — only env vars on Railway.

## What exists in code (verified 2026-12-13)

- **Sentry** (`backend/app/sentry_config.py`): initialized in BOTH
  the API (`app/main.py`) and the worker (`backend/worker.py`)
  from `SENTRY_DSN` / `SENTRY_ENVIRONMENT`. OFF when no DSN
  (honest: `/health` reports `"sentry": false`). Errors only
  (`traces_sample_rate=0`), no PII by default. Every init outcome
  is logged (`sentry: active/off/FAILED`) and the DSN value never
  appears in logs — including inside exception messages.
- **Liveness** `GET /health`: status, app, version, environment,
  integration booleans (`sentry`, `web_push`, `ai_generation`,
  `alert_webhook`) —
  booleans only, never key material. Use it after setting any env
  var to prove it took effect on that service.
- **Readiness** `GET /health/db`: 200 only when the DB answers;
  **503 `{"status":"degraded","database":"unreachable"}`** when it
  does not (no internals/credentials in body or log), including a
  hung DB — the probe times out after 5s instead of hanging with
  it. This is the URL an uptime monitor should poll.
- **Alert webhook (optional)** `ALERT_WEBHOOK_URL`
  (`backend/app/alerting.py`): when set, a degraded `/health/db`
  POSTs a small JSON alert to it, at most once per 15 min
  (in-process cooldown, resets on restart), fire-and-forget so it
  never delays the 503. OFF when unset; `/health` reports only
  `"alert_webhook": true/false`, never the URL (it embeds a secret
  token). Extra channel only — Sentry email + uptime monitor stay
  primary.
- **Logs**: structured JSON, request IDs, sensitive keys redacted
  (`dsn`, `token`, `secret`, … — `app/logging_config.py`).
  Startup logs state the messaging provider and Sentry state, so
  a misconfiguration is visible in the first deploy lines.

## Owner steps — Sentry (free tier, ~10 min, phone-ok)

1. sentry.io → sign up (GitHub/Google login) → Create Project →
   platform **Python / FastAPI** → name it `be-brand-api`.
2. Copy the **DSN** it shows (starts `https://…@…ingest.sentry.io/…`).
   Treat it like a password; never paste it in chat/Git.
3. Railway → project `hopeful-abundance` → API service →
   Variables → add `SENTRY_DSN` = the DSN and
   `SENTRY_ENVIRONMENT` = `production`. Repeat on the worker
   service if/when it runs separately.
4. Redeploy, then open `https://<api-domain>/health` — expect
   `"environment": "production"` and `"sentry": true`. If false,
   the variable landed on the wrong service or the deploy is old.
5. In Sentry → Settings → Alerts: keep the default "new issue"
   email alert to the owner's email. That email IS the alert
   channel until WhatsApp Business (step 7).

## Owner steps — uptime monitor (free, ~5 min)

1. Any free uptime service (e.g. UptimeRobot) → Add monitor →
   HTTP(s), URL `https://<api-domain>/health/db`, interval 5 min.
2. Alert contact: owner's email (same as Sentry).
3. A 503 or timeout = API or DB down. `/health` alone would stay
   green with a dead database, which is why the monitor polls
   `/health/db`.

## Honest limits

- No DSN = no error reports; the app runs normally and `/health`
  says so. Monitoring is not "on" until step 4 above shows true.
- Sentry free tier has event quotas; errors-only config keeps us
  far under them at current scale.
- No metrics/APM (traces off on purpose — cost + student-data
  surface). Add only if a real performance question appears.
- Backup freshness is NOT monitored by the app (it cannot see
  Railway's backup list). Monthly restore drill
  (`docs/BACKUP_AND_RESTORE.md`) is the check.

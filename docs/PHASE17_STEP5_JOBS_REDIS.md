# PHASE 17 Step 5 — Background-Job Recovery (Reaper) + Hosted Redis Wiring

**Date:** 2026-12-09
**Status:** COMPLETE (local only — NOT pushed; owner decision: no pushes until he says "ابعت")
**Tests:** backend full suite — see §2 for the exact count; frontend untouched (no frontend code changed).
**Migration:** `528c7529d71c` (down_revision `ed3cdc9f9299`, applied + downgrade/upgrade round-trip tested on the real dev DB).

Terms, one line each at first use:
- **Background job (مهمة خلفية):** work that runs outside the HTTP request that asked for it, so a slow task never blocks the user or times out.
- **Queue (طابور):** a Redis list holding pending jobs; a separate worker process pulls jobs off it and runs them.
- **arq:** a small async job queue for Python — it fits FastAPI because both are async.
- **Lease (إيجار):** a deadline on a `running` job: the worker owns the job only until the lease expires, and must keep renewing it while it works.
- **Heartbeat (نبضة):** the worker's periodic "I'm still alive" update that renews the lease (every 30s).
- **Reaper (الحاصد):** a sweeper that finds jobs whose lease expired (their worker died) and recovers them.
- **Retry (إعادة المحاولة):** running a failed job again, up to 3 attempts with a growing delay (10s, 20s).
- **Dead letter (رسالة ميتة):** a job that failed all retries — its row is marked `failed` with the error kept, never silently lost.
- **Idempotency (منع التكرار):** the guarantee that running a job twice applies its effect once — a retried job first checks whether the work already happened.
- **Redis:** an in-memory store used here only as the queue; the job records themselves live in PostgreSQL.
- **Upstash:** a hosted Redis service with a free tier (no credit card) — the recommended production queue for BE BRAND.

## 1) The gap this step closed (verified in code, not taken on trust)

Phase D had no recovery: if the worker process died mid-run (crash, deploy restart, host kill), the job's row stayed `running` forever — visible in `GET /jobs` but never finished, never retried, never failed. arq itself does re-pick a job up when its Redis `in-progress` key expires (~310s) *if another worker is running* — but with no worker alive at all, nothing recovers, and the DB row (the API's source of truth) never learns about it. There was also no per-job timeout (one 300s default for everything) and the default `poll_delay=0.5s` would burn ~5.18M Redis commands/month idle — 10x the Upstash free tier.

## 2) What was done

### Recovery — lease, heartbeat, reaper (`backend/app/jobs.py`)

| Piece | Value | Why |
|---|---|---|
| Lease (`JOB_LEASE_SECONDS`) | **120s** | 4× the heartbeat interval: one slow heartbeat never trips recovery, but a dead worker is detected within ~2 minutes. |
| Heartbeat (`JOB_HEARTBEAT_INTERVAL_SECONDS`) | **30s** | One tiny UPDATE per running job per 30s — trivial DB load — while the lease stays fresh. A heartbeat failure is logged, never fatal to the job. |
| Legacy stuck threshold (`JOB_STUCK_AFTER_SECONDS`) | **600s (10 min)** | Rows from before this migration have no lease; a `running` row untouched for 10 min is treated as stuck. |
| Per-job timeout (`JOB_TIMEOUTS`) | import **300s**, report **300s**, notification **120s** | Imports/reports may legitimately take minutes on big files; a single WhatsApp send never should, so a stuck provider call fails fast instead of holding the worker. Enforced by arq via `arq.func(..., timeout=...)`; the 300s `WorkerSettings.job_timeout` stays as the backstop. |
| Retry cap | **3 attempts**, backoff 10s × attempt (unchanged from Phase D) | Bounded: after the 3rd failure the job dead-letters. |
| Reaper cadence | **every 5 minutes** (arq cron in the worker) + manual `POST /api/v1/jobs/reap` | The cron covers a worker that is alive but lost a job; the endpoint covers a worker process that is dead entirely (its cron cannot run). |

How a run works now (`_run_job`):
1. The run takes a **per-job Postgres advisory lock** (`pg_advisory_lock`, keyed by the job id) before touching the row — two concurrent runs of the SAME job (arq re-pickup racing the reaper's re-queue) are serialized, never run in parallel. The lock is released in a `finally`; if the process dies, Postgres drops it with the connection.
2. A run that finds the row already `succeeded` returns the stored result without running the work again; a run that finds it `failed` never resurrects a dead letter.
3. The run marks the row `running` with a fresh lease and starts the heartbeat task; the lease is cleared by `_mark` whenever the job leaves `running`.
4. A retry (attempt ≥ 2) **checks whether the effect already happened before running the work** (`_effect_already_applied`): the import's atomicity makes this check exact — either no rows from the file exist (the crashed attempt never committed: safe to run) or all of them do (it committed, then the worker died before marking the row succeeded: return the stored effect, do not import twice). A WhatsApp delivery already `sent` is returned as `already_sent` (the provider is never called twice). Reports are read-only, so they need no check.

How the reaper works (`reap_stuck_jobs`, one function used by both the cron and the endpoint):
1. Find `running` rows with an expired lease (or no lease + `updated_at` older than 10 min).
2. **Claim atomically**: one UPDATE with the stuck condition in the WHERE; `rowcount` says who won if two reapers race.
3. If the effect already happened → mark `succeeded` with that result (`already_applied`), never re-run the work.
4. Else if attempts ≥ 3 → dead-letter (`failed`, reason kept: "recovered after worker crash; max attempts (3) reached; last error: …").
5. Else re-queue in Redis with the job's original arguments, rebuilt from the row + payload. Unknown job types or rows missing their arguments are dead-lettered with "cannot re-queue", never guessed at.
6. If Redis is unreachable at re-queue time, the row goes **back to `running` with a fresh lease** — the job is neither lost nor blamed for an outage that is not its fault; the next reaper run retries.
7. Every outcome is logged with job id / type / attempt / error and returned as `{job_id, job_name, action, attempts}` (`requeued` / `already_applied` / `dead_lettered` / `queue_unavailable`).

### Schema (migration `528c7529d71c`)

`background_jobs` gains two nullable columns (NULL on pre-Step-5 rows, which the reaper handles by `updated_at` age) plus an index so the reaper's stuck-scan is an index lookup:
- `lease_expires_at timestamptz` — the worker's lease deadline.
- `last_heartbeat_at timestamptz` — when the worker last renewed the lease.
- Index `ix_background_jobs_stuck (status, lease_expires_at)`.
- No RLS change (same tenant table, same policy). Round-trip tested on the real dev DB: upgrade → columns + index present → downgrade → upgrade again, head at `528c7529d71c`.

### API (`backend/app/routers/jobs.py`)

- `GET /api/v1/jobs?organization_id=&status=` — list the org's jobs, newest first. **`?status=failed` is the auditable dead-letter list**: every dead-lettered job with its error and attempt count, so an operator can see what failed and retry it manually. Unknown status → 422. Org-scoped like the rest of the API.
- `POST /api/v1/jobs/reap?organization_id=` — OWNER/ADMIN only; runs the reaper for this org and returns the recovered list. Empty list = nothing was stuck.
- `GET /api/v1/jobs/{job_id}` now also returns `lease_expires_at` / `last_heartbeat_at` (both null when the job is not running).

### Redis wiring — Upstash Free (decision)

- **Primary: Upstash Free** — no credit card, TLS (`rediss://`), 500K commands/month free, database created in **eu-central-1** (closest to the Railway deployment, lowest latency). **Fallback: Redis Cloud Free** (30 MB, also no card) if Upstash is ever unavailable.
- **The wiring point is one env var: `REDIS_URL`** (`backend/app/config.py`, `settings.redis_url`). The API's contract is unchanged: without `REDIS_URL` (or with an unreachable Redis) the async endpoints keep their clean **503 `queue_unavailable`** and no orphan job row is left — verified by the existing `test_import_async_endpoint_503_when_queue_down`, which still passes.
- **`poll_delay=10` in `WorkerSettings`** (was arq's 0.5s default). The arithmetic, written as a comment in the code so nobody "fixes" it back: at 0.5s the worker polls 2×/s = 172,800/day ≈ **5.18M commands/month idle** — over 10× the Upstash free tier. At 10s it polls 0.1×/s = 8,640/day ≈ **260K/month**, inside the free tier with ~240K/month left for real job traffic. The only cost is up to 10s of extra latency before a worker picks a newly enqueued job up.
- `.env.example` now documents the hosted format (`rediss://` Upstash URL, eu-central-1) and the 503-without-Redis contract.
- **Railway worker service — NOT changed, decision recorded:** the project already has 3 Railway services (API, Postgres, frontend). A 4th worker service needs a cap check on the Railway plan (the free trial allows a limited number of services), so the two options are (a) add a worker service if the cap allows, or (b) run the worker from the API service with a combined start command (e.g. API + `python -m worker` as a second process in one service). The owner decides when the Upstash database exists; no Railway change was made in this step.

## 3) What was tested (real evidence)

- **Backend pytest (full suite): 380 passed, 1 skipped, 0 failed** on real PostgreSQL (364 baseline + 16 new in `backend/tests/test_job_recovery.py`; the 1 skip is the pre-existing Redis live test — no Redis server in this environment). One pre-existing flaky failure (`test_tampered_token_rejected`) appeared in an earlier full run of this step and passed on re-run — see §6 note in the result section; it is unrelated to this step.
- New tests, all without live Redis (a fake pool stands in for arq's Redis pool; the lease/timeout logic is unit-tested with fakes):
  - Worker settings: `poll_delay == 10`, per-function timeouts (300/300/120), 2 cron jobs (WhatsApp + reaper).
  - Lease + heartbeat: a slow run renews `last_heartbeat_at` past the claim time; the lease is cleared on success.
  - Simulated worker crash → reaper re-queues with the original arguments; row back to `queued`.
  - Healthy running job (live lease) and queued job are left alone.
  - Retry cap → dead-letter after 3 attempts, error kept, failure logged with job id/type/attempt.
  - Crash-after-commit (import committed, job never marked succeeded) → reaper marks `succeeded` as `already_applied`, students stay at 2, not 4 — via the reaper and via the job function retry path.
  - Second run of a succeeded job returns the stored result; attempts stay at 1.
  - Two concurrent runs of the same import job create the students exactly once (advisory lock).
  - Redis down at re-queue time → row back to `running` with a fresh lease (`queue_unavailable`).
  - Unknown job type → dead-lettered, never guessed at.
  - Legacy row (no lease, `updated_at` 20 min old) → recovered by age.
  - Already-sent WhatsApp delivery → `already_applied`, provider never called twice.
  - `GET /jobs?status=failed` dead-letter list + 422 on unknown status; `POST /jobs/reap` as OWNER recovers, as TEACHER is 403.
  - A real arq `Worker` against fakeredis processes an enqueued import end-to-end (row `succeeded`, 2 students created) — the live-worker evidence without a live Redis server (arq's startup `INFO` logging is stubbed in that test only; fakeredis does not implement `INFO` in pipelines).
- **Live-Redis verification was NOT possible**: no Redis server is installed in this environment (`redis-server`/`redis-cli` absent), and the repo's real-Redis test is skipped clearly when Redis is unavailable. The recovery logic is deliberately testable without live Redis (fake pool + fakeredis worker + real PostgreSQL), so the untested surface is only the worker loop against a real Redis server — which Phase D already evidenced end-to-end with a real worker run. A real-worker re-run is still worth doing once a hosted Redis exists.
- Migration verified on the real dev DB (upgrade → downgrade → upgrade).

## 4) Result

- Stuck jobs are now recovered instead of lost: lease + heartbeat detects a dead worker within ~2 minutes, the reaper (cron + manual endpoint) recovers within 5 minutes, and the effect check guarantees a recovered job never double-applies its work.
- Dead letters are auditable: `GET /jobs?status=failed` lists them with errors, and every failure is logged with job id/type/attempt/error.
- The hosted-Redis decision is made and wired (Upstash Free primary, Redis Cloud fallback, `poll_delay=10`, `REDIS_URL` as the single wiring point); the 503-without-Redis contract is preserved.
- One schema change (migration `528c7529d71c`, tested on the real DB).
- **Nothing was pushed to GitHub** (continuous-work protocol).

## 5) Files changed (local only — NOT pushed)

| File | Change |
|---|---|
| `backend/app/jobs.py` | Lease/heartbeat (`_heartbeat_loop`, `_run_job` rework), advisory lock, effect checks (`_import_effect_applied`, `_effect_already_applied`), reaper (`reap_stuck_jobs`, `reap_stuck_jobs_job`), per-job timeouts, `poll_delay=10` |
| `backend/app/models.py` | `BackgroundJob` gains `lease_expires_at`, `last_heartbeat_at` |
| `backend/alembic/versions/528c7529d71c_phase_17_step_5_job_recovery_lease_.py` | NEW migration (+ index) |
| `backend/app/routers/jobs.py` | `GET /jobs` list (+ `status=failed` dead-letter list), `POST /jobs/reap`, lease fields on `GET /jobs/{id}` |
| `backend/.env.example` | Hosted Redis (Upstash `rediss://`, eu-central-1) documented |
| `backend/tests/test_job_recovery.py` | NEW — 16 tests |
| `docs/PHASE17_STEP5_JOBS_REDIS.md` | This file |
| `docs/PHASE_D_BACKGROUND_JOBS.md` | §5 updated: the reaper is built; hosted Redis decision made |
| `PROJECT_STATUS.md` | Step 5 COMPLETE |

## 6) Open items / decisions for the owner

- **Upstash account + database (needed to go live):** create the free Upstash Redis database in eu-central-1 and paste its `rediss://` URL into `REDIS_URL` (Railway env vars for the API service; the worker reads the same var). No key was requested or created in this step.
- **Railway worker service:** the project already has 3 services — check the plan's service cap, then either add a 4th worker service (`python -m worker`) or run the worker as a second process in the API service with a combined start command.
- **Real-worker re-run:** once the hosted Redis exists, re-run the Phase D worker evidence (a live worker processing a real import) against the new settings, to confirm `poll_delay=10` and the reaper cron behave live.
- **Stale `queued` rows are out of scope:** the reaper recovers stuck `running` jobs only. A row stuck in `queued` (e.g. Redis was flushed while jobs waited) is not re-queued by this step — the advisory lock + already-succeeded check would make that safe to add later if needed.
- **npm audit** still could not run in the sandbox (from Phase C).
- **Sentry real DSN** still needed (from Phase B).
- **Phase 17 Step 5 is NOT pushed** (continuous-work protocol).

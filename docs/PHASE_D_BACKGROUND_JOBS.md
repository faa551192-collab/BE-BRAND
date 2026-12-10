# PHASE D — Background Jobs (Redis Queue)

**Date:** 2026-12-09
**Status:** COMPLETE (local only — NOT pushed; owner decision: no pushes until he says "ابعت")
**Tests:** backend **249/249** pytest pass (242 baseline + 7 new), frontend **40/40** Vitest pass, `tsc` clean, `npm run build` passes (315.99 kB JS / 85.83 kB gzip, unchanged), real-worker evidence run: a live `arq` worker processed a real import job end-to-end (succeeded, 2 students created).

Terms, one line each at first use:
- **Background job (مهمة خلفية):** work that runs outside the HTTP request that asked for it, so a slow task never blocks the user or times out.
- **Queue (طابور):** a Redis list holding pending jobs; a separate worker process pulls jobs off it and runs them.
- **arq:** a small async job queue for Python — it fits FastAPI because both are async.
- **Retry (إعادة المحاولة):** running a failed job again, up to 3 attempts with a growing delay (10s, 20s).
- **Dead letter (رسالة ميتة):** a job that failed all retries — its row is marked `failed` with the error kept, never silently lost.
- **Redis:** an in-memory store used here only as the queue; the job records themselves live in PostgreSQL.

## 1) What was done
- **Queue library: arq 0.28.0 + redis-py 5.3.1** (pinned in `backend/requirements.txt`). The first attempt (arq 0.12.0) could not even build — it is a 2020 release depending on dead `aioredis` with an invalid wheel tag; the modern 0.28 was used instead. Local Redis 7.0.15 installed and running on :6379 for dev (no persistence — `--save ''`); **hosted Redis is a Phase 16 decision** (`REDIS_URL` env var).
- **New `background_jobs` table** (Alembic migration `6e7c55bf6c2b`, down_revision `c4d8f2a91b63`): id, organization_id (nullable, FK), requested_by_user_id, job_name, status (`queued`/`running`/`succeeded`/`failed`), payload (JSONB), result (JSONB), error, attempts, timestamps. It is a tenant table: same RLS policy pattern as Phase 15 (org = session org, or platform sentinel) + `FORCE ROW LEVEL SECURITY`.
- **Job engine (`backend/app/jobs.py`):** `create_job_row`, `enqueue_job` (raises `QueueUnavailable` when Redis is down), `job_session` (one bound connection + RLS org context + committed clear, same rules as a request — Phase 15 B-01), shared `_run_job` wrapper (marks running, counts attempts, retries via `arq.Retry` until 3 attempts, then marks `failed` = dead-letter and stops), and two job functions:
  - `import_students_job` — reuses the synchronous import logic (`core.import_students`: same validation, atomicity, audit event). The staged file is deleted after success and kept after failure (for diagnosis).
  - `export_group_report_job` — builds the group report (`core.group_report`) and stores it JSON-encoded in the job row's `result`.
- **Worker entrypoint (`backend/worker.py`):** `python -m worker` (or `arq app.jobs.WorkerSettings`), `max_tries=3`, `job_timeout=300s`.
- **New endpoints:**
  - `POST /api/v1/students/import-async` (202 + job_id) — OWNER/ADMIN only; same file guards as the sync import (≤5 MB, CSV/XLSX); stages the file under `storage/jobs/<job_id>/`; if Redis is down → 503 `queue_unavailable` and no orphan job row is left. The sync `POST /import` is unchanged.
  - `POST /api/v1/reports/groups/{group_id}/export` (202 + job_id) — membership is verified up front (this also sets the RLS org context, without which the `background_jobs` INSERT is rejected by its WITH CHECK policy); the finished report lands in the job's `result`.
  - `GET /api/v1/jobs/{job_id}?organization_id=` — status + result + error + attempts (org-scoped via `require_org_member` + `load_org_row`).
- **New tenancy helper** `require_org_role` (`app/tenancy.py`): membership with one of the given roles, else generic 403.

## 2) What was tested (real evidence)
- **Backend pytest (full suite): 249/249 pass, 0 fail** on real PostgreSQL (242 baseline + 7 new in `tests/test_background_jobs.py`).
- **Frontend: 40/40 Vitest pass**, `tsc` clean, `npm run build` passes (unchanged — no frontend code changed).
- **New tests:** direct job-function runs (import creates 2 students, row `succeeded`, staged file deleted); dead-letter after 3 attempts on a bad file (row `failed`, error kept, 0 students created, staged file kept); report job returns the report in `result`; async endpoints 202 + status flow (`queued` → `succeeded`); 503 + no orphan row when the queue is down; real-Redis enqueue (skipped clearly when Redis is unavailable).
- **Real worker evidence (script `workspace/be-brand-platform/worker_evidence.py`):** a live `arq` worker (`python -m worker`, test DB) picked up a real enqueued import job: `final status: succeeded result={'created': 2, ...}`, `students created in org: 2`.
- **Migration verified on the real dev DB:** `background_jobs` table exists, `FORCE RLS: True`; test DB migrates via the conftest fixture.
- Real bugs found + fixed during the work (not hidden):
  1. arq 0.12.0 cannot build (see above) → arq 0.28.0.
  2. `session.expire_all()` is synchronous — awaiting it raises `TypeError`.
  3. Touching an expired ORM attribute (`org.id` after `expire_all()`) raises `MissingGreenlet` — plain ids are now captured before expiring.
  4. `pool.close()` is deprecated in redis-py 5.x → `pool.aclose()`.
  5. arq's queue is a sorted set (`arq:queue`), not a list — the test uses `zcard`, not `llen`.
  6. The report-export endpoint inserted the job row with no RLS org context → `InsufficientPrivilegeError` (WITH CHECK) — membership is now verified first.
  7. The smoke-server runner needed `sys.path` fixed (python puts the script's dir, not the cwd, on `sys.path`) — fixed in Phase C's follow-up.

## 3) Result
- All green: **backend 249/249, frontend 40/40, build OK, real worker run succeeded.**
- One schema change (migration `6e7c55bf6c2b`, tested on the real DB).
- **Nothing was pushed to GitHub** (continuous-work protocol).

## 4) Files changed (local only — NOT pushed)
| File | Change |
|---|---|
| `backend/app/models.py` | NEW `BackgroundJob` model |
| `backend/alembic/versions/6e7c55bf6c2b_phase_d_background_jobs_table.py` | NEW migration (+ RLS + FORCE RLS) |
| `backend/app/jobs.py` | NEW — queue, worker settings, job functions, dead-letter |
| `backend/app/routers/jobs.py` | NEW — GET /jobs/{id} |
| `backend/app/routers/students.py` | POST /students/import-async (202) |
| `backend/app/routers/reports.py` | POST /reports/groups/{id}/export (202) |
| `backend/app/tenancy.py` | NEW `require_org_role` helper |
| `backend/app/main.py` | Jobs router registered |
| `backend/app/config.py` | `redis_url` setting |
| `backend/.env.example` | `REDIS_URL` documented |
| `backend/requirements.txt` | arq 0.28.0, redis 5.3.1, fakeredis 2.31.1 |
| `backend/worker.py` | NEW — worker entrypoint |
| `backend/tests/test_background_jobs.py` | NEW — 7 tests |
| `docs/PHASE_D_BACKGROUND_JOBS.md` | This file |
| `PROJECT_STATUS.md` | Phase D COMPLETE |
| `workspace/be-brand-platform/worker_evidence.py` | NEW — local worker evidence script (not in repo) |

## 5) Open items / decisions for the owner
- **Hosted Redis — DECIDED in Phase 17 Step 5** (see `docs/PHASE17_STEP5_JOBS_REDIS.md`): Upstash Free is primary (no card, TLS `rediss://`, 500K cmds/mo, eu-central-1), Redis Cloud Free is the fallback; `REDIS_URL` is the single wiring point and the worker runs at `poll_delay=10` (~260K cmds/mo idle). Still needs the owner: create the Upstash database and paste its URL into `REDIS_URL`; decide the Railway worker service (project already has 3 services — cap check, or a combined start command).
- **Stuck-job recovery — BUILT in Phase 17 Step 5**: lease (120s) + heartbeat (30s) + reaper (5-min cron + `POST /jobs/reap`), per-job timeouts, idempotent reprocessing, dead-letter list at `GET /jobs?status=failed`. The Phase D limitation (a job whose worker dies stays `running` forever) is closed.
- **npm audit** still could not run in the sandbox (from Phase C).
- **Sentry real DSN** still needed (from Phase B).
- **Phase D is NOT pushed** (continuous-work protocol).

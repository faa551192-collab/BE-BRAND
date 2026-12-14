# Railway worker + Redis — exact setup (owner steps, no live changes made)

Status: **documented, not created.** Nothing in this file has been
applied to the Railway account. Creating services costs money and is
the owner's call; this is the checklist for that sitting.

## Why

Two things need Redis + a worker process in production:

1. **Background jobs** (imports, notifications, scheduled messages):
   the API only enqueues into Redis (arq); `backend/worker.py` must
   run as its own process or jobs are queued and never executed.
2. **Rate limits** (login lockout, heavy-operation, general API):
   counters now live in Redis (`backend/app/rate_limit_store.py`),
   shared across API instances. Until Redis exists in production the
   limiters honestly fall back to per-instance in-memory counters
   (logged as `rate limits: Redis unavailable ... falling back`) —
   correct for one instance, multiplied by N if the API ever scales
   past one instance without Redis. **Do not scale the API past one
   instance before this Redis exists.**

One Redis service serves both (arq queue + rate-limit keys
`bebrand:rl:v1:*`).

## Steps (Railway dashboard)

1. Project → **New → Database → Redis**. Name it e.g. `be-brand-redis`.
   Keep it in the same region as the API service (rate-limit checks
   are on the request path; same-region keeps them ~1ms).
2. Project → **New → GitHub Repo** (same repo) for the worker:
   - Root directory: `backend`
   - Start command: `python -m worker`
   - No public networking / no domain — the worker only pulls jobs.
   - One replica is enough at current scale.
3. Environment variables:
   - **Worker service:** copy the API service's variables
     (`DATABASE_URL`, `JWT_SECRET_KEY`, and the rest of
     `backend/.env.example` that production sets), plus
     `REDIS_URL=${{be-brand-redis.REDIS_URL}}` (Railway reference
     variable — use the actual Redis service name from step 1).
   - **API service:** add the same
     `REDIS_URL=${{be-brand-redis.REDIS_URL}}` and
     `RATE_LIMIT_BACKEND=redis` (so a Redis outage logs at ERROR
     instead of warning; fallback to memory still protects traffic).
     `auto` also works; `redis` is the honest "we expect it" mode.
4. Deploy both. The worker has no health endpoint; its logs are the
   proof (arq startup banner, then job executions).

## Verify (all four, in order)

1. Worker logs show arq started against the Redis queue, no
   connection errors.
2. API logs show `rate limits: counting in Redis (shared across
   instances)` after the first request, and no fallback warnings.
3. Enqueue a real job (e.g. schedule a message 1 minute out, or run
   a student import) and confirm the worker logs execute it and the
   job row reaches `done`.
4. Restart the API service, then confirm a login lockout survives
   the restart (5 failed logins → restart → still locked). That is
   the shared-counter proof; before Redis a restart reset it.

## Rollback

Remove `REDIS_URL`/`RATE_LIMIT_BACKEND` from the API (limiters fall
back to memory automatically) and stop/delete the worker + Redis
services. Queued-but-unexecuted jobs stay as rows in Postgres and
the job reaper re-queues them when a worker returns; nothing is
silently lost, but nothing executes while the worker is gone.

## Costs (honest)

A Railway Redis + a second always-on worker service are paid usage
on top of the API + Postgres. Exact price depends on the plan and
usage at creation time — check the estimate Railway shows before
confirming; do not trust a number written here later. The worker
polls Redis every 10s (`poll_delay=10` in `app/jobs.py`) to keep
idle command volume low.

## Render equivalent

`render.yaml` deliberately defines no worker/Redis (Render has no
free worker tier; adding one silently would bill the owner). The
commented template at the bottom of `render.yaml` is the starting
point if deployment ever moves there.

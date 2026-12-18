"""Background-job worker entrypoint (Phase D).

Run with:  python -m worker
(or:        arq app.jobs.WorkerSettings)

The worker pulls jobs off the Redis queue (``REDIS_URL`` env var,
default redis://localhost:6379/0) and runs them. It is a separate
process from the API server — the API only enqueues. Keep it running
in production (e.g. as a second process on the host, or a worker
dyno/service next to the API).
"""

from arq import run_worker

from app.config import settings
from app.jobs import WorkerSettings
from app.sentry_config import init_sentry

# Gap-audit fix: worker errors were invisible to Sentry (only the
# API initialized it). Same DSN/env as the API; off without a DSN.
init_sentry(settings.sentry_dsn, settings.sentry_environment, settings.app_version)


def main() -> None:
    # arq 0.28 run_worker is synchronous (it owns the event loop);
    # wrapping it in asyncio.run raised ValueError at boot
    # (found by Backend Fix Round 3 worker-boot proof).
    run_worker(WorkerSettings)


if __name__ == "__main__":
    main()

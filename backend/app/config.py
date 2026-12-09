"""Application configuration — everything comes from the environment.

No secret is ever hard-coded here. Local dev values live in backend/.env
(git-ignored); backend/.env.example shows placeholders only.
"""

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8")

    app_name: str = "BE BRAND SaaS"
    debug: bool = False
    # Overridden by DATABASE_URL in the environment or in backend/.env.
    database_url: str = "postgresql+asyncpg://bebrand@localhost:5432/bebrand"
    test_database_url: str = (
        "postgresql+asyncpg://bebrand@localhost:5432/bebrand_test"
    )

    @field_validator("database_url", mode="before")
    @classmethod
    def _normalize_database_url(cls, value: str) -> str:
        # Render/Heroku-style DATABASE_URLs arrive as postgres://... —
        # SQLAlchemy needs an explicit async driver (asyncpg is installed;
        # psycopg2 is not), so normalize to postgresql+asyncpg://.
        if isinstance(value, str):
            if value.startswith("postgres://"):
                return "postgresql+asyncpg://" + value[len("postgres://") :]
            if value.startswith("postgresql://"):
                return "postgresql+asyncpg://" + value[len("postgresql://") :]
        return value

    # --- Auth (Phase 4) ---
    # JWT secret MUST come from the environment in production (JWT_SECRET_KEY).
    # The default below is a dev/test placeholder only — never use it in prod.
    jwt_secret_key: str = "dev-only-insecure-secret-change-me-in-production"
    # Access tokens are short-lived (SEC-AUTH-02: <= 15 minutes).
    access_token_expire_minutes: int = 15
    # Refresh tokens rotate on every use and expire (SEC-AUTH-03).
    refresh_token_expire_days: int = 30
    # Password reset tokens are single-use, short-lived (SEC-AUTH-06: <= 1h).
    password_reset_expire_minutes: int = 60
    # Argon2id parameters (SEC-AUTH-01): memory-hard, never weak values.
    argon2_time_cost: int = 3
    argon2_memory_cost: int = 65536  # 64 MiB
    argon2_parallelism: int = 4
    # Login rate limiting / temporary lockout (SEC-AUTH-04).
    login_max_failures_per_account: int = 5
    login_max_failures_per_ip: int = 20
    login_lockout_minutes: int = 15
    # General API rate limiting (Phase C / SEC-API-05): fixed window
    # per client IP for every API request. /health is exempt.
    api_rate_limit_per_minute: int = 600
    api_rate_limit_window_seconds: int = 60
    # SUPER_ADMIN support mode: maximum grant length (RBAC rule 5).
    support_max_duration_minutes: int = 480  # 8 hours

    # --- Video protection (Phase 12) ---
    # HMAC secret for signed watch URLs. If unset, it is derived from the
    # JWT secret with a domain separator, so a video token can never be
    # mistaken for (or forged into) a JWT. Set VIDEO_SIGNING_SECRET in
    # production for a dedicated secret.
    video_signing_secret: str | None = None
    # How long a signed watch URL stays valid (SEC: short-lived, like access
    # tokens). 15 minutes.
    video_watch_ttl_seconds: int = 900
    # Where uploaded learning-material files live, relative to backend/.
    # Never served directly — only through the signed /stream endpoint.
    storage_dir: str = "storage"
    # Largest single video upload (500 MB).
    video_max_upload_bytes: int = 500 * 1024 * 1024

    # --- Deployment / CORS ---
    # The hosted frontend lives on a different origin than the API, so
    # browsers need explicit permission to call it. Comma-separated list
    # of allowed origins, e.g.
    # "https://be-brand.onrender.com,https://be-brand.vercel.app".
    # Empty = no cross-origin access (same-origin / dev-proxy only).
    # Set CORS_ALLOW_ORIGINS in production; never "*".
    cors_allow_origins: str = ""

    # --- Phase B: reliability / observability ---
    # App version reported by /health (bump on releases).
    app_version: str = "0.1.0"
    # Sentry DSN (error tracking). Empty = Sentry OFF. Set SENTRY_DSN
    # in production from the Sentry project; never commit a real DSN.
    sentry_dsn: str | None = None
    # Environment name reported to Sentry (development/staging/production).
    sentry_environment: str = "development"
    # Log level for the JSON structured logs (DEBUG/INFO/WARNING/ERROR).
    log_level: str = "INFO"

    # --- Phase D: background jobs (Redis queue) ---
    # Redis URL for the job queue (arq). Local dev runs redis-server
    # on localhost:6379; production uses a hosted Redis (Phase 16
    # decision) via the REDIS_URL env var.
    redis_url: str = "redis://localhost:6379/0"

    # --- Phase E: WhatsApp notifications ---
    # Meta WhatsApp Business Cloud API credentials. BOTH must be set
    # for real sending; when either is empty the app uses the log-only
    # provider and nothing leaves the server. The owner must create
    # the WhatsApp Business number + access token in Meta's dashboard
    # (open decision); the token lives ONLY in the environment.
    whatsapp_phone_number_id: str | None = None
    whatsapp_access_token: str | None = None

    # --- Phase F: Paymob online payments ---
    # ALL FOUR must be set for real online payments; when any is
    # missing the app uses the log-only gateway and no real money
    # moves. The owner must create the Paymob merchant account and
    # copy these four values from the Paymob dashboard (open
    # decision); secrets live ONLY in the environment.
    paymob_api_key: str | None = None
    paymob_integration_id: str | None = None
    paymob_iframe_id: str | None = None
    paymob_hmac_secret: str | None = None


settings = Settings()

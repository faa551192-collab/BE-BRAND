"""Application configuration — everything comes from the environment.

No secret is ever hard-coded here. Local dev values live in backend/.env
(git-ignored); backend/.env.example shows placeholders only.
"""

from pydantic import field_validator, model_validator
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
    # Recovery delivery provider (Phase 3.5 Batch D): empty = none
    # configured, so the no-mint contract holds (zero live tokens).
    # "mock" = in-memory outbox for test/break envs only, refused in
    # production. The real provider (domain + Resend) is deferred to
    # Pilot by owner decision — never set a fake sender here.
    password_reset_delivery: str | None = None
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

    # --- Video upload feature flag (owner decision, Dec 13, 2026) ---
    # VIDEO_UPLOAD_ENABLED: direct video upload is OFF by default.
    # New lessons are added as Google Drive / YouTube links
    # (POST /learning-materials/link). This flag gates ONLY the
    # upload endpoint: no upload code or stored video is deleted,
    # and already-uploaded lessons keep playing through the signed
    # watch/stream URLs exactly as before. Set
    # VIDEO_UPLOAD_ENABLED=true (and restart) to re-enable uploads.
    video_upload_enabled: bool = False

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
    # Longest single video upload (1 hour). A longer video is
    # rejected at upload — the transcode would take too long and
    # the file would be too big to stream well on a phone.
    video_max_duration_seconds: int = 3600
    # Phase 20C: largest single homework file upload (photo/PDF).
    # 10 MB covers a phone photo of handwritten homework and a
    # multi-page PDF without letting the database fill up (bytes
    # live in Postgres stored_files since the gap-audit fix).
    homework_max_upload_bytes: int = 10 * 1024 * 1024
    # Upload cost control (Dec 13): homework file retention.
    # 0 = keep forever (default; nothing is auto-deleted). When the
    # owner sets HOMEWORK_FILE_RETENTION_DAYS>0, the purge hook in
    # app/storage.py may delete homework file BYTES older than that
    # (submission rows/grades stay; only the photo/PDF bytes go).
    homework_file_retention_days: int = 0
    # Longest one ffmpeg call (probe or transcode) may run. A
    # transcode that outlives this is killed and the upload is
    # rejected — the request never hangs forever.
    video_watermark_timeout_seconds: int = 600
    # Font file for the burned-in watermark text. Empty = the first
    # shipped DejaVu font found on disk (see app/video_watermark.py).
    video_watermark_font_path: str | None = None

    # --- Phase 17 Step 8 (D-03): httpOnly cookie auth + CSRF ---
    # Cookie flags for the auth cookies (see app/cookies.py).
    # COOKIE_SECURE: True = cookies are sent only over HTTPS. None
    # (default) = automatic: True when APP_ENVIRONMENT=production,
    # False otherwise. Local dev is plain HTTP, so Secure MUST be off
    # there — a Secure cookie over http:// is refused by the browser
    # and login would silently do nothing.
    cookie_secure: bool | None = None
    # COOKIE_SAMESITE: "lax" (default), "strict", or "none".
    # SameSite (same-site = same scheme + same registrable domain;
    # the port does not matter) controls when the browser attaches a
    # cookie to a cross-site request. "lax" sends it on same-site
    # requests and on top-level GET navigations from another site,
    # but NOT on cross-site POST/fetch — which is the safe default.
    # "none" sends it cross-site too, but browsers REQUIRE Secure
    # with it. Production on Railway (frontend and API on different
    # subdomains) needs "none" + Secure=true when the two hosts are
    # cross-site — see docs/PHASE17_STEP8_COOKIES_CSRF.md.
    cookie_samesite: str = "lax"
    # COOKIE_DOMAIN: None (default) = host-only cookies (each host
    # gets its own cookie). Set a shared parent domain only when
    # frontend and API share it and one cookie should cover both.
    cookie_domain: str | None = None

    @field_validator("cookie_samesite", mode="before")
    @classmethod
    def _normalize_cookie_samesite(cls, value: str) -> str:
        if isinstance(value, str):
            lowered = value.strip().lower()
            if lowered in ("lax", "strict", "none"):
                return lowered
        raise ValueError("COOKIE_SAMESITE must be lax, strict, or none.")

    @property
    def cookie_secure_effective(self) -> bool:
        """Secure flag actually used: explicit COOKIE_SECURE wins,
        otherwise True in production, False in dev/test."""
        if self.cookie_secure is not None:
            return self.cookie_secure
        return self.app_environment == "production"

    # --- Deployment / CORS ---
    # The hosted frontend lives on a different origin than the API, so
    # browsers need explicit permission to call it. Comma-separated list
    # of allowed origins, e.g.
    # "https://be-brand.onrender.com,https://be-brand.vercel.app".
    # Empty = no cross-origin access (same-origin / dev-proxy only).
    # Set CORS_ALLOW_ORIGINS in production; never "*".
    cors_allow_origins: str = ""
    # TRUST_PROXY_HEADERS: True ONLY when the app is reachable
    # exclusively through a trusted reverse proxy (Railway edge)
    # that appends the real client IP to X-Forwarded-For. Without
    # it, request.client is the proxy's own IP for EVERY user, so
    # per-IP login lockout / API rate limiting would be one shared
    # bucket for the whole platform. With it on a directly-exposed
    # app, clients could spoof the header. Default off (fail closed
    # to the socket IP); set true on Railway. See
    # app.security.client_ip.
    trust_proxy_headers: bool = False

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
    # Optional alert webhook (app/alerting.py): POSTed when /health/db
    # is degraded, max once per 15 min per event. Empty = OFF (Sentry
    # email + uptime monitor remain the alert channels). The URL
    # usually embeds a secret token — env only, never logged.
    alert_webhook_url: str | None = None

    # --- Phase D: background jobs (Redis queue) ---
    # Redis URL for the job queue (arq). Local dev runs redis-server
    # on localhost:6379; production uses a hosted Redis (Phase 16
    # decision) via the REDIS_URL env var. The rate limiters
    # (app/rate_limit_store.py) count in this same Redis so limits
    # are shared across API instances.
    redis_url: str = "redis://localhost:6379/0"
    # RATE_LIMIT_BACKEND: auto (default) / redis / memory.
    # auto+redis count in Redis and fall back to per-instance
    # in-memory counters (logged, circuit-broken) when Redis is
    # unreachable — traffic is never blocked by a dead Redis.
    # memory never touches Redis (single-instance / tests).
    rate_limit_backend: str = "auto"

    # --- Per-organization WhatsApp (owner decision) ---
    # WhatsApp sends from EACH TEACHER/org's OWN number, never from
    # a platform number. The old platform-wide
    # WHATSAPP_PHONE_NUMBER_ID / WHATSAPP_ACCESS_TOKEN env keys are
    # REMOVED: setting them no longer sends anything (pydantic
    # ignores unknown env vars). Each org's phone_number_id /
    # waba_id / token live in organization_whatsapp_configs, the
    # token Fernet-encrypted (app/whatsapp_config.py). What remains
    # platform-level is only the Meta APP used for Embedded Signup
    # (the teacher connects their own WABA through our app) and the
    # encryption secret for stored org tokens.
    # META_APP_ID / META_EMBEDDED_SIGNUP_CONFIG_ID are public
    # identifiers the frontend JS SDK needs; META_APP_SECRET is the
    # server-side secret for exchanging the Embedded Signup code.
    # Without app id + secret, Embedded Signup is honestly OFF
    # (501) and manual connect is the only path.
    meta_app_id: str | None = None
    meta_app_secret: str | None = None
    meta_embedded_signup_config_id: str | None = None
    # Webhook (app/whatsapp_webhook.py): Meta echoes this token back
    # in the GET verification handshake; callbacks are trusted only
    # via X-Hub-Signature-256 with META_APP_SECRET. Empty = webhook
    # honestly OFF (delivery status stays 'sent', never faked).
    meta_webhook_verify_token: str | None = None
    # Targeted-send guard: max notifications one 15-min cron run
    # enqueues for WhatsApp, platform-wide. Sends are per-student
    # events (absence / fee / receipt / grade), never a blast; this
    # cap stops a bulk fee generation from bursting past a new
    # number's Meta messaging tier (250 unique recipients/24h at
    # entry tier) and risking a quality ban. Overflow waits for the
    # next cron run — nothing is dropped.
    whatsapp_max_pending_per_cron: int = 200
    # Dedicated secret for encrypting stored per-org WhatsApp
    # tokens. Empty = derive from TOTP_ENCRYPTION_SECRET, else
    # JWT_SECRET_KEY (domain-separated; rotating the source secret
    # makes stored org tokens undecryptable — orgs must reconnect).
    whatsapp_encryption_secret: str | None = None
    # --- Phase 17 Step 3: messaging provider honesty ---
    # Environment name (APP_ENVIRONMENT): "development" (default),
    # "staging", or "production". The log-only provider — which
    # writes the message to the log and returns a fake delivery id —
    # is allowed ONLY in development, or when the explicit flag below
    # is set. In any other environment, an org without a CONNECTED
    # WhatsApp config FAILS LOUDLY at send time (ProviderMisconfigured)
    # instead of silently pretending a message was delivered.
    app_environment: str = "development"
    # Explicit opt-in to the log-only provider outside development
    # (MESSAGING_ALLOW_LOG_ONLY=true). Only for staging smoke tests
    # where a human reads the logs; never set it in production.
    messaging_allow_log_only: bool = False

    # --- WhatsApp OTP (forgot password + account activation) ---
    # One-time 6-digit codes sent as Meta AUTHENTICATION templates
    # (app/otp.py). Codes are stored only as HMAC-SHA256 keyed with
    # OTP_HMAC_SECRET (empty = derived from JWT_SECRET_KEY with a
    # domain separator; set it in production to decouple rotation).
    # Rate limits are counted in the DATABASE (whatsapp_otp_requests),
    # never in process memory, so they hold across instances.
    otp_hmac_secret: str | None = None
    otp_expire_minutes: int = 10
    otp_max_verify_attempts: int = 5
    # Max code requests per phone+purpose per window, and the
    # minimum gap between two requests for the same phone+purpose.
    otp_max_requests_per_phone: int = 3
    otp_request_window_minutes: int = 15
    otp_resend_cooldown_seconds: int = 60
    # Max code requests per client IP per window (all purposes).
    otp_max_requests_per_ip: int = 10
    otp_ip_window_minutes: int = 60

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
    # Explicit opt-in to the FAKE log-only gateway
    # (PAYMENTS_ALLOW_LOG_ONLY=true). Default False: when Paymob is
    # unconfigured, checkout FAILS HONESTLY (503) instead of issuing
    # a fake payment link — even if APP_ENVIRONMENT was never set on
    # the host. Staging smoke tests only; NEVER in production.
    payments_allow_log_only: bool = False
    # --- Manual rails only (owner decision Dec 13, 2026) ---
    # Payments are ONLY Vodafone Cash + InstaPay (manual
    # confirmation). Card/Paymob checkout code stays dormant:
    # CARD_PAYMENTS_ENABLED defaults False and the checkout-online
    # endpoints answer 503 card_payments_disabled before any
    # gateway call. Flip it only if the owner re-decides.
    card_payments_enabled: bool = False
    # The PLATFORM's own receiving details for subscription
    # payments (teacher -> platform): the owner sets these on
    # Railway (PLATFORM_VODAFONE_CASH_NUMBER /
    # PLATFORM_INSTAPAY_HANDLE / PLATFORM_INSTAPAY_LINK), never
    # hard-coded. Empty = that rail is honestly not configured
    # for subscription claims. Per-teacher fee rails live on the
    # organization row instead (organizations.vodafone_cash_number
    # / instapay_handle / instapay_link).
    # Owner-approved default (Dec 14): the platform's own Vodafone
    # Cash collection number. Env PLATFORM_VODAFONE_CASH_NUMBER
    # overrides it (set it empty to disable the rail honestly).
    # This is the PLATFORM destination only — each teacher's own
    # fee number stays on their organization row, never here.
    platform_vodafone_cash_number: str | None = "01155795190"
    platform_instapay_handle: str | None = None
    platform_instapay_link: str | None = None

    # --- Subscription billing lifecycle (Dec 13 money audit) ---
    # BILLING_PERIOD_DAYS: one paid subscription period (renewal
    # extends current_period_end by this many days, stacking on a
    # still-live period). BILLING_GRACE_DAYS: after a trial/paid
    # period ends the org is past_due (growth frozen, can still pay)
    # for this many days, then effectively suspended (writes 403).
    # Both are owner-tunable env vars; defaults 30 / 7.
    billing_period_days: int = 30
    billing_grace_days: int = 7

    # --- WhatsApp automation add-on (owner decision Dec 14) ---
    # Manual wa.me sending is included FREE for every organization.
    # AUTOMATIC sends (Cloud API from the org's own connected
    # number) are an optional PAID add-on per organization,
    # activated only after a SUPER_ADMIN confirms the org's
    # Vodafone Cash / InstaPay payment claim (app/addons.py).
    # WHATSAPP_ADDON_PRICE_PIASTERS is the owner's price for one
    # period; 0/unset = price NOT configured yet and purchase is an
    # honest 422 (a price is never invented — the pricing study's
    # numbers are proposals until the owner decides).
    whatsapp_addon_price_piasters: int = 0
    whatsapp_addon_period_days: int = 30
    # Messages one add-on period includes, on top of the plan's
    # included messages (Silver includes 0, so a Silver teacher
    # needs this pack allowance to auto-send). 0 = activation
    # only; the owner sets the pack size with the price.
    whatsapp_addon_included_messages: int = 0

    @field_validator("billing_period_days")
    @classmethod
    def _billing_period_range(cls, value: int) -> int:
        if not (1 <= value <= 366):
            raise ValueError("BILLING_PERIOD_DAYS must be 1..366.")
        return value

    @field_validator("whatsapp_addon_price_piasters")
    @classmethod
    def _whatsapp_addon_price_range(cls, value: int) -> int:
        if not (0 <= value <= 100_000_000):
            raise ValueError(
                "WHATSAPP_ADDON_PRICE_PIASTERS must be 0..100000000."
            )
        return value

    @field_validator("whatsapp_addon_included_messages")
    @classmethod
    def _whatsapp_addon_messages_range(cls, value: int) -> int:
        if not (0 <= value <= 1_000_000):
            raise ValueError(
                "WHATSAPP_ADDON_INCLUDED_MESSAGES must be "
                "0..1000000."
            )
        return value

    @field_validator("whatsapp_addon_period_days")
    @classmethod
    def _whatsapp_addon_period_range(cls, value: int) -> int:
        if not (1 <= value <= 366):
            raise ValueError(
                "WHATSAPP_ADDON_PERIOD_DAYS must be 1..366."
            )
        return value

    @field_validator("billing_grace_days")
    @classmethod
    def _billing_grace_range(cls, value: int) -> int:
        if not (0 <= value <= 90):
            raise ValueError("BILLING_GRACE_DAYS must be 0..90.")
        return value

    # --- Phase 23A: Web Push (VAPID) ---
    # All three must be set for push to send; otherwise push is OFF
    # and the UI explains it (like Sentry DSN). Owner generates a
    # VAPID keypair and sets these on Railway (step 7). Never hardcode.
    vapid_public_key: str | None = None
    vapid_private_key: str | None = None
    vapid_subject: str | None = None  # e.g. mailto:owner@example.com

    # --- TOTP 2FA (gap-audit fix) ---
    # Dedicated secret for encrypting stored TOTP secrets. Empty =
    # derive from JWT_SECRET_KEY (rotating that then breaks stored
    # TOTP secrets — set this in production to decouple them).
    totp_encryption_secret: str | None = None

    @field_validator("app_environment", mode="before")
    @classmethod
    def _normalize_app_environment(cls, value):
        env = str(value or "development").strip().lower()
        if env not in ("development", "staging", "production", "test"):
            raise ValueError(
                "APP_ENVIRONMENT must be development, staging, "
                "production, or test."
            )
        return env

    @model_validator(mode="after")
    def _production_guard(self):
        # QA Dec 13: the guard below only fires when APP_ENVIRONMENT
        # is explicitly "production". A hosted deploy that forgets
        # that one variable would boot on the public dev JWT
        # placeholder (forgeable tokens) with log-only messaging
        # allowed. A non-local database host means this is not a
        # laptop dev run — refuse the placeholder/short secret then
        # too, whatever APP_ENVIRONMENT says.
        from urllib.parse import urlparse

        host = (urlparse(self.database_url or "").hostname or "").lower()
        if host not in ("", "localhost", "127.0.0.1", "::1", "postgres", "db"):
            if (
                self.jwt_secret_key
                == "dev-only-insecure-secret-change-me-in-production"
                or len(self.jwt_secret_key or "") < 32
            ):
                raise ValueError(
                    "JWT_SECRET_KEY must be a long random secret when "
                    "DATABASE_URL points at a hosted database (the dev "
                    "placeholder is public)."
                )
        # Fail LOUDLY at boot rather than silently running production
        # on the public dev JWT placeholder (anyone who read the repo
        # could forge tokens), a short secret, or debug mode (which
        # re-raises unhandled errors with stack traces).
        if (self.app_environment or "").strip().lower() == "production":
            if (
                self.jwt_secret_key
                == "dev-only-insecure-secret-change-me-in-production"
                or len(self.jwt_secret_key or "") < 32
            ):
                raise ValueError(
                    "JWT_SECRET_KEY must be a long random secret in "
                    "production (the dev placeholder is public)."
                )
            if self.debug:
                raise ValueError("DEBUG must be false in production.")
            if self.payments_allow_log_only:
                raise ValueError(
                    "PAYMENTS_ALLOW_LOG_ONLY must never be set in production."
                )
            if self.messaging_allow_log_only:
                raise ValueError(
                    "MESSAGING_ALLOW_LOG_ONLY must never be set in production."
                )
            if self.cookie_secure is False:
                raise ValueError(
                    "COOKIE_SECURE must not be false in production."
                )
        return self


settings = Settings()

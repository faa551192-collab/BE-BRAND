# DECISION_LOG.md — BE BRAND SaaS

Every important decision: what was decided, alternatives, why, cost/security/
performance/scale impact, and whether it can be reversed. A decision is never
changed silently — a correction adds a new entry that supersedes the old one.

## D-001 — Modular monolith (not microservices)

- **Decision (2026-12-07, Phase 2):** one FastAPI backend, one PostgreSQL
  database, one React admin app. No microservices for the MVP.
- **Alternatives:** microservices per domain (auth, students, billing);
  serverless functions.
- **Why:** small team; tenant isolation is easier to test in one process;
  one deployable, one backup, one log stream.
- **Cost:** lower (one service to run). **Security:** fewer network boundaries
  to secure; isolation is enforced in code + tests. **Performance:** in-process
  calls, no network hops. **Scale:** vertical scaling + read replicas cover the
  first years; services can be extracted later per bounded context.
- **Reversible:** yes — modules are separated by service layer, so a module can
  be extracted without rewriting the others.

## D-002 — Shared-schema multi-tenancy with organization_id + app-level checks

- **Decision (2026-12-07, Phase 2):** one database, one schema, every tenant
  row carries `organization_id`; the organization is derived from the
  authenticated user's membership, never from client input; every query is
  scoped and every resource read verifies ownership.
- **Alternatives:** PostgreSQL Row-Level Security as the primary layer;
  schema-per-tenant; database-per-tenant.
- **Why:** simplest to operate and test; schema-per-tenant and DB-per-tenant
  make migrations, backups, and cross-org reporting far harder at this stage.
- **Cost:** lowest. **Security:** strong if the scoping discipline + tests hold;
  RLS is evaluated as defense-in-depth in Phase 15. **Performance:** one
  indexed `organization_id` filter per query. **Scale:** fine to thousands of
  organizations; sharding is a Phase 3 concern.
- **Reversible:** painful (a migration to RLS or per-tenant schemas is a
  project of its own) — hence the mandatory cross-tenant tests in Phase 5.

## D-003 — No third-party SaaS starter template adopted

- **Decision (2026-12-07, Phase 2):** GitHub research found only small,
  unproven FastAPI multi-tenant starters (0–3 stars, recently created, no
  track record). None was adopted; the foundation is hand-built from the
  approved stack with established libraries only.
- **Alternatives:** adopt `zerexei/fastapi-saas-boilerplate`,
  `kemalcalak/Fastapi-Template`, `AkibUllah/saas-starter-kit`, or similar.
- **Why:** a commercial product holding student and payment data must not be
  founded on an unreviewed template. The time saved would be spent later
  auditing unknown code.
- **Cost:** slightly slower start. **Security:** higher (every line is ours and
  reviewed). **Performance/scale:** neutral.
- **Reversible:** yes — libraries can be swapped per module later.

## D-004 — UUID primary keys

- **Decision (2026-12-07, Phase 2):** `UUID` (`gen_random_uuid()`) for all
  primary keys; no sequential integer IDs exposed in the API.
- **Alternatives:** `BIGINT GENERATED ALWAYS AS IDENTITY`.
- **Why:** UUIDs cannot be enumerated by guessing the next ID (helps against
  IDOR probing); they merge cleanly if data is ever sharded or imported.
- **Cost:** slightly larger indexes. **Security:** helps. **Performance:**
  negligible at this scale. **Scale:** good.
- **Reversible:** no — changing PK types later is a full migration.

## D-005 — JWT access tokens + rotating, revocable refresh tokens

- **Decision (2026-12-07, Phase 2):** short-lived JWT access tokens; refresh
  tokens stored hashed (SHA-256) in `refresh_tokens`, rotated on use,
  revocable on logout / password change / admin action.
- **Alternatives:** server-side sessions only; long-lived JWTs.
- **Why:** stateless access (scales), but logout and theft response stay
  possible because refresh tokens are server-side and revocable.
- **Cost:** one table + rotation logic. **Security:** high; a stolen access
  token dies in minutes. **Performance:** one DB lookup per refresh only.
  **Scale:** good.
- **Reversible:** yes — the token layer is isolated in the auth module.

## D-006 — Isolation hardened: composite FKs + RLS as defense-in-depth

- **Decision (2026-12-07, Phase 2, merged from external review):** in addition to app-level scoping (D-002), composite foreign keys include `organization_id`, and PostgreSQL Row-Level Security is planned as an additional layer in Phase 15 hardening.
- **Implemented in Phase 15 (2026-12-09):** RLS enabled + FORCED on all 16 tenant tables (migration `c4d8f2a91b63`); context via `app.current_org_id` / `app.current_user_id` session settings + all-zero-UUID platform sentinel; see D-011 and `docs/PHASE15_QA_SECURITY_AUDIT.md` §2.
- **Why:** a cross-org reference becomes impossible at the database level, not just in application code; RLS adds a second net if application code ever misses a filter.
- **Cost:** small (unique constraints + policies). **Security:** higher. **Reversible:** RLS can be added/removed per policy; composite FKs are a schema change.

## D-007 — Money as integer minor units; payments append-only

- **Decision (2026-12-07, Phase 2, merged from external review):** money is stored as integer minor units (piasters for EGP); payments are append-only (no UPDATE/DELETE), corrections via a new row with a negative amount and `reversal_of`.
- **Why:** integers cannot suffer rounding errors; append-only payments give a trustworthy financial trail and make double-charging provably impossible with idempotency keys.
- **Cost:** the UI formats piasters to pounds. **Security/integrity:** higher. **Reversible:** a migration, but not before launch.

## D-008 — guardian_links; refresh-token reuse detection; time-limited support mode

- **Decision (2026-12-07, Phase 2, merged from external review):** parent–child links live in a `guardian_links` table (not a column on students); presenting an already-rotated refresh token revokes the whole token family; SUPER_ADMIN support access is a separate, time-limited, explicitly granted mode recorded in `audit_logs`.
- **Why:** a link table supports several parents per student and several students per parent; reuse detection turns a stolen refresh token into an alarm; a bounded support mode prevents silent snooping.
- **Cost:** small. **Security:** higher. **Reversible:** yes.

## D-009 — Teacher Studio / Secret Door deferral NOT adopted

- **Decision (2026-12-07, Phase 2):** the external review proposed deferring Teacher Studio and Secret Door to after the first launch. **Not adopted.** Both remain in scope per the earlier approved decisions (Phase 3A-5 Teacher Studio Blueprint; Vertical Slice 1 Secret Door). Deferring them is the owner's call, not an architect's silent change.
- **Why:** changing approved scope silently would break the phase record. The owner may still choose to defer either one, with the time impact documented.

## D-010 — Subscriptions: configurable plans, manual billing, live status gates (Phase 14)

- **Decision (2026-12-09, Phase 14):** the subscription mechanism is built with plans as configurable data (SUPER_ADMIN manages them from the Platform page), one subscription per organization, and backend-enforced status gates + plan limits. The three seeded plans (Starter free / Growth 299 EGP / Pro 599 EGP per month, 14-day trials) are **configurable defaults chosen by the implementer so the mechanism could be built and tested — they are NOT the owner's prices**; he sets the real prices, trial lengths and limits.
- **Billing provider: `manual` by default.** Stripe is connected to the owner's account, but no live Stripe integration was built in this phase: the subscription stores a `provider` field plus Stripe customer/subscription id columns, makes no live Stripe call and stores no live secret. The recommended next step — pending his decision — is a Stripe test-mode checkout integration (no real charges), then live keys only when he approves.
- **Status semantics:** trial/active = full writes within limits; past_due = growth frozen (422) but operate + pay still allowed, so an org can get current again; suspended/cancelled = every write 403, reads still work. An expired trial is effectively past_due, computed live from `trial_ends_at` — no background job. `organizations.subscription_status` is a cached copy kept in sync on explicit changes (`cancelled` maps to `suspended`, the only blocked value that column has). Support mode never bypasses billing state.
- **Hosting / cloud database / exact running cost: NOT Phase 14.** `PRODUCT_REQUIREMENTS.md` open question 1 and `PHASE0_AUDIT.md` place the hosting decision at deployment (Phase 16). No deployment was built here; no provider was picked and no cost committed.
- **Branches: deferred.** `DATABASE_SCHEMA.md` mentions branches for Phase 14 but the API spec defines no branch endpoints; no branch feature was built. It needs an owner decision + spec.
- **Why:** plans must be changeable without a code deploy; a past-due org that can still operate and pay can recover, while a suspended org must be fully read-only; manual billing keeps the launch unblocked while the provider decision is still the owner's.
- **Cost:** two tables + one service module + gates on write paths; the UI only hides what the backend forbids. **Security:** higher — billing state is enforced server-side on every write, and cross-org subscription access is a generic 403. **Reversible:** plan prices/limits are data; the gate semantics are a service-layer change.

## D-011 — RLS design: session settings, platform sentinel, one connection per request (Phase 15)

- **Decision (2026-12-09, Phase 15):** RLS context is two session-level PostgreSQL settings (`app.current_org_id`, `app.current_user_id`, via `set_config(..., false)`), read by helper functions `app_org_id()` / `app_user_id()`; the platform sentinel is the all-zero UUID, set only by server-side code for verified SUPER_ADMIN operations. `FORCE ROW LEVEL SECURITY` on all 16 tenant tables (the app connects as table owner). Fail closed (no context → no rows).
- **Why session-level (not transaction-local):** service functions `commit()` mid-request; a transaction-local setting would vanish on commit. Two consequences proved by tests: (1) one connection per request — an unbound AsyncSession may switch pooled connections on commit and lose the context mid-request, so `get_session` binds one connection; (2) the context clear must be COMMITTED — `set_config(..., false)` inside a transaction is reverted when that transaction rolls back, and `session.close()` rolls back, so an uncommitted clear never sticks (a fresh session inherited the sentinel before this fix).
- **INSERT ... RETURNING also checks USING:** SQLAlchemy inserts with RETURNING, and PostgreSQL checks the USING clause for the returned row. The audit_logs USING clause therefore also allows `organization_id IS NULL`, or login audit events (no org, no user context yet) could never be inserted. The app never lists NULL-org rows to anyone.
- **Cost:** one `set_config` round-trip per context set; one bound connection per request. **Security:** higher — the database enforces isolation even if app code forgets a filter (proved by a simulated-bug test). **Reversible:** drop the policies / disable RLS via the migration downgrade (tested).

## D-012 — Grade pricing: Prep 1/2 at 130 EGP, Prep 3 at 150 EGP, 30-day trial (Phase 17 Step 1)

- **Decision (2026-12-09, owner decision 18:45):** the owner's real prices replace the Phase 14 configurable defaults: Prep 1 and Prep 2 at 130 EGP/month per student, Prep 3 at 150 EGP/month per student; every user gets 1 month free (30-day trial), then renews normally. Growth 299 / Pro 599 EGP go away as defaults — their rows are deactivated, never deleted.
- **Mapping (implementer's choice, flagged to the owner):** the owner's prices are per-grade per-student, the model is one subscription per org. A grade plan is a `SubscriptionPlan` with `grade_level` = prep1/prep2/prep3 whose price is that grade's per-student monthly price; Starter stays the single default trial-entry plan (free, 30-day trial) because one org teaches several grades; after the trial the platform admin moves the org onto the grade plan matching its main grade. Grade plans have NULL (unlimited) limits because the per-student price is charged through the existing fees/payments flow. An org teaching several grades keeps one grade plan and its other-grade students are charged their grade's price through fees — one subscription per grade per org would be a bigger model change and needs the owner's say-so. Orgs on Growth/Pro are NOT moved automatically.
- **Why:** the existing model already enforces status gates and limits, so repricing inside it keeps one billing system instead of inventing a second; deactivating (not deleting) the old plans keeps past subscription history intact.
- **Cost:** one migration + one nullable column; no endpoint or gate changes. **Security:** unchanged — grade is validated server-side (prep1/prep2/prep3 or NULL) and plans remain SUPER_ADMIN-only. **Reversible:** the migration downgrade removes the grade plans, restores Starter trial 14 and reactivates Growth/Pro (tested on the real dev DB).

## D-013 — Multi-branch support: minimal, org-level (Phase 17 Step 2)

- **Decision (2026-12-09, owner decision ~19:22 "I'm not leaving anything for after launch"):** no branch spec existed (DATABASE_SCHEMA.md deferred it, D-010 said it needs an owner decision + spec), so the implementer designed the minimal version consistent with the multi-tenant model: a `branches` table per organization (name, optional address/phone, `is_active`, `is_default`); `branch_id` on students and groups only (NOT NULL, composite FK with `organization_id`); exactly one default branch per org (partial unique index); new students/groups without `branch_id` land on the default branch; the migration backfills one "Main branch" per existing org and assigns all its students/groups to it; org creation creates one too.
- **Branches are a label/filter, NOT a visibility boundary (flagged assumption):** memberships stay org-level and every member sees every branch — the same visibility as today. Branch-scoped staff (a teacher seeing only their branch) needs a membership↔branch mapping and is a future step. Cross-org branch ids are a generic 403, missing ids a 404 (load_org_row semantics); a deactivated branch cannot take new rows (422); the default branch cannot be deactivated or unset (409); branch moves are OWNER/ADMIN only (sending the current branch is a no-op, so teachers editing details are not blocked); cross-branch enrollment is allowed (makeup sessions); the CSV import has no branch column (imported students go to the default branch) and the export has none either.
- **RLS:** `branches` gets the Phase 15 org-scoped policy + FORCE RLS in the same migration (tenant tables 20 → 21) — not deferred. Branch writes use `require_writes_allowed` (suspended/cancelled blocks); there is no plan limit on branches, so `past_due` does not freeze branch management. Audit events `branch.created` / `branch.updated` / `branch.deactivated`.
- **Why:** the org already had the whole isolation machinery (Layer 1 app scoping, Layer 2 composite FKs, Layer 3 RLS), so a branch is one more tenant table + one FK column on two tables instead of a new subsystem; keeping visibility org-wide avoids inventing a second role system before launch.
- **Cost:** one migration + one service module + router + `branch_id` on two tables + frontend branches section and selectors. **Security:** unchanged — branch ids are validated server-side against the org on every write and filter; RLS covers the new table. **Reversible:** the migration downgrade drops the RLS policy, the `branch_id` columns and the table (tested on the real dev DB).

## D-014 — WhatsApp contact resolution + delivery integrity (Phase 17 Step 3)

- **Decision (2026-12-09, external-audit findings):** (1) the log-only provider is DEV-ONLY — outside development without real WhatsApp credentials, sending fails loudly (`ProviderMisconfigured`) instead of recording a fake delivery; explicit escape hatch `MESSAGING_ALLOW_LOG_ONLY=true` for staging smoke tests only, never production. (2) One validated contact resolver (`app/contacts.py`): recipient parent's account phone → linked guardian's phone (student recipient only; exactly one distinct number, otherwise ambiguous = rejected) → student `parent_phone` (the fix for the reported fallback issue — Phase E never used it). A student account's own phone is never used (templates are parent-facing). (3) Consent for the bare `parent_phone` number lives on the student row (`parent_whatsapp_opted_in`, default false, set by org staff on create/update) because no user account — and therefore no `NotificationPreference` row — can cover it; a parent's own opt-in does NOT authorize the bare number. (4) Delivery integrity: attempts counted before each send, cap 3 total, cron retries failed deliveries with attempts left (15-min spacing as backoff), fixed idempotency key `whatsapp:<id>`, already-sent returns `already_sent` without re-calling the provider, cron marks `queued` and never double-enqueues, `delivered` status reserved for the future Meta webhook.
- **Why:** the old code could report "sent" for messages that never left the server (a trust problem with parents and with the owner), and the most common parent — one without a login account — was unreachable despite the number being on file. The consent flag keeps the fallback from becoming a spam channel: the number and its consent are recorded together, in person, by staff.
- **Cost:** one migration + one new module + delivery-job rework; no frontend changes. **Security:** unchanged roles; numbers are normalized to E.164 and validated (Egyptian mobile prefixes enforced), ambiguous contacts are rejected, never guessed. **Reversible:** the migration downgrade drops the new columns and restores the old status check (tested on the real dev DB).

## D-015 — Paymob verification + webhook hardening (Phase 17 Step 4)

- **Decision (2026-12-09, external-audit findings):** (1) The HMAC signature is read from the `?hmac=` QUERY PARAMETER, not the JSON body — Phase F read it from the body, which would have rejected every real Paymob webhook (Paymob's official docs: the signature travels as a query parameter; the 20 signed fields were already correct). A body `hmac` key is still accepted as a fallback. (2) A webhook is a claim, not proof: the handler re-asks Paymob server-to-server (`GET /api/acceptance/transactions/{id}`) and records money ONLY when Paymob's own records agree with the webhook on success, pending, amount, currency, order id, refunded and voided flags; disagreement holds the intent for manual review (`needs_review`), a failed check is a 502 with the intent left pending so Paymob's redelivery retries. There is no endpoint that marks a fee paid from a frontend claim, ever. (3) Every webhook delivery is stored in `webhook_events` (raw payload, signature result, outcome, last-seen transaction state) — including rejected ones — with a partial unique index on (gateway, transaction id) WHERE signature_valid, so a forgery can never squat on a real transaction id. (4) The intent state machine is enforced in code (409 on illegal): pending → succeeded / failed / needs_review / cancelled; failed is retryable with a NEW transaction; needs_review is a human hold a failure never clears; succeeded / cancelled are terminal. Amount mismatch is `needs_review`, not `failed`. (5) Paymob reuses one transaction id for refund/void callbacks, so duplicate detection compares the last-seen state, not just the id; a refund/void is recorded and held, NEVER auto-reversed — a refund is a manual owner decision (reversal row) on an append-only ledger. (6) A pending transaction leaves the intent pending (was: marked failed).
- **Partial online payments: NOT built (flagged, owner's call).** The checkout always charges exactly the fee's remaining balance and takes no amount parameter (a caller-passed `?amount=` is ignored, tested). Paymob accepts any amount, so this is our endpoint design, not a Paymob limitation; a caller-chosen partial amount needs the owner's say-so.
- **Refunds: adapter only, NOT a feature.** Paymob exposes a real refund API (`POST /api/acceptance/void_refund/refund`, full when amount omitted, partial when present — official docs + paymobx v1.2.0 as second source). `PaymobGateway.refund_transaction` implements it against the published docs, fake-transport tested for request shape ONLY — never run against a live Paymob account, and the docs' auth note is ambiguous (header "secret key" vs legacy auth-token-in-body). No service function, endpoint, or UI calls it; refunds stay manual reversal rows until a live refund test passes.
- **Subscriptions are never touched by webhooks (by design).** Fee payments are student→teacher money; the org's SaaS subscription changes only via SUPER_ADMIN `change_subscription`. Tested: a verified webhook success leaves the subscription untouched.
- **Why:** the webhook endpoint is public by design and money is the one thing that must never move on an unverified claim; every failure mode here fails toward "hold for a human" rather than toward recording money or losing it. The audit table makes the next live-debugging session (first real webhook) a database query instead of a guessing game.
- **Cost:** one migration (`webhook_events` + `needs_review` status) + handler rewrite + 25 new tests. **Security:** higher — forged webhooks are rejected AND logged; disputed webhooks are held, never auto-applied; no frontend claim can move money. **Reversible:** the migration downgrade drops the table and restores the old status check (tested on the real dev DB).

## D-016 — Per-organization configurable pricing (Phase 17 Step 1b)

- **Decision (2026-12-09, owner decision ~22:03, correcting Step 1):** pricing is PER-TEACHER (per-organization) configurable, not a fixed global price. Each org owner sets their own per-grade student prices, because every teacher runs a separate business. 130 EGP (Prep 1 & 2) and 150 EGP (Prep 3) are BE BRAND's own org prices — they live on the platform grade plans as the DEFAULT/SEED price list, NOT as hardcoded prices every org is charged. The global grade-plan defaults keep their values (130/150 unchanged); the Step 1 `GRADE_PLAN_PRICES_PIASTERS` constant stays as the last-resort fallback only.
- **Where org prices live (implementer's choice):** three nullable integer-piaster columns on `organizations` — `price_prep1_piasters` / `price_prep2_piasters` / `price_prep3_piasters` (CHECK: NULL or > 0). NULL means "no override — fall back to the platform default for that grade". Chosen over a separate org-pricing table because there are exactly three fixed grades, the prices are org attributes read on every fee creation (one row, no join, no extra RLS policy), and a table would buy nothing until per-group pricing exists. Per-group pricing (mentioned in the owner decision as a possible "per-grade (or per-group)") is NOT built here — it needs a price row per group, i.e. a table, and is a future step if the owner asks for it.
- **Default-vs-override rule (resolution order, `subscriptions.org_grade_price_piasters`):** (1) org override when set → source `org_override`; (2) the ACTIVE grade plan's price for that grade → source `platform_default` (so a platform admin repricing the grade plan moves the default for every org without an override); (3) the `GRADE_PLAN_PRICES_PIASTERS` constant → also `platform_default`, last resort only when no active grade plan prices the grade. The fee-creation audit event records `amount_source` (explicit / org_override / platform_default) so any fee's price origin is traceable.
- **Fee creation (the only place the amount chain changed):** `POST /fees` `amount` is now optional. Omitted → derived from the student's grade price in THEIR org (override else default); explicit → used as-is (staff may still set a custom amount for one student). Checkout, webhook and verification are UNTOUCHED (Step 4): they read only the stored `Fee.amount` via balance → `PaymentIntent.amount` → expected amount, so a derived fee is charged and verified exactly like an explicit one — and a webhook claiming another org's price is held as `amount_mismatch` (tested both directions).
- **RBAC:** new endpoints `GET` / `PATCH /organizations/{id}/pricing` are OWNER/ADMIN only (same `_require_manage_access` gate as org updates; teachers, assistants, students, parents and cross-org callers get a generic 403). A PATCH sends only the grades present in the request (router passes `model_fields_set`); an explicit null CLEARS that grade's override back to the default. Audit event `org.pricing_updated` records old → new per grade. A suspended/cancelled subscription blocks price writes like every other write. The general `GET /organizations/{id}` does NOT expose prices — any member can read org metadata, but prices are only readable through the pricing endpoint.
- **Why:** the Step 1 model priced grades globally, which contradicted how the business actually works (one teacher = one business with its own prices); putting the override on the org row keeps the change inside the existing model — no second billing system, no new tenant table, no webhook change — and the platform default stays a single price list the admin can still move.
- **Cost:** one migration + one service function + two endpoints + fee-amount-optional + a pricing section on the Subscription page. **Security:** unchanged roles — prices are OWNER/ADMIN-only, validated server-side (integer piasters, > 0), cross-org is 403, and no price ever reaches the payment flow except through the fee row. **Reversible:** the migration downgrade drops the three columns (tested on the real dev DB); charged money is never touched — it lives on Fee rows.

## D-017 — Burned-in video watermark (Phase 17 Step 6, closes D-05)

- **Decision (2026-12-09):** at upload, ffmpeg burns `BE BRAND | <org-slug>` into the video pixels and ONLY the watermarked MP4 is stored; the original bytes are never stored and can never be served. The per-student name stays player-overlay-only — one file is watched by many students, so one file cannot carry every student's name. The burned-in text is Latin-only: ffmpeg Arabic shaping is unreliable and arabic_reshaper/python-bidi produced garbled text in this project before, so they are NOT used; Arabic names render correctly in the browser overlay.
- **Inline at upload, NOT a background job (deliberate):** no worker process exists in production (Railway runs API + Postgres + frontend only) and Redis is not installed in this VM, so a queued transcode job would sit unprocessed forever and the video would never become watchable. The upload request runs ffmpeg in a worker thread (600 s timeout); `app/video_watermark.py` is a plain function a future job can call when a worker service exists.
- **Failure modes:** undecodable file → 422 `video_processing_error`, no row, no file; video over 1 hour → 422; ffmpeg missing or transcode timeout → 503. Files uploaded before this step (incl. Railway demo data) have no burned-in watermark and keep working under the Phase 12 protections; re-upload burns the mark in. No backfill.
- **Flaky-test fix (same step):** `test_tampered_token_rejected` and the stream test flipped the LAST base64url signature character, whose 2 padding bits made the tamper a no-op ~6% of the time (reproduced standalone: 11/200 and 13/200 tampered tokens accepted). Both now flip a MIDDLE character (0/200); no production code changed.
- **Cost:** one new module + upload-flow change + 8 new tests; no migration, no frontend change. **Security:** ffmpeg is invoked with list args (no shell), watermark text via textfile; stored file is always the ffmpeg output MP4. **Reversible:** removing the transcode step restores Phase 12 behavior (uploads stored as-is). **Open:** whether the live Railway API builds from `backend/Dockerfile` (now installs ffmpeg) or Nixpacks is NOT verified — if Nixpacks, ffmpeg must be added to the Railway service before this step is deployed, or every production upload will 503.

## D-018 — Paid subscription purchase deferred: free pilot, "coming soon" (Phase 3.5 Batch E)

- **Decision (2026-12-16, owner decision E1b):** the pilot is free. Paid-subscription purchase is NOT built now; the subscription screen shows an honest coming-soon state ("الاشتراك قيد التطوير — البايلوت مجاني حاليًا") with no prices as a live offer, no purchase buttons, and no API call on open. Real collection starts only after the pilot, on the owner's explicit go-ahead.
- **Why:** selling before the pilot proves value would add payment, refund and support obligations with no proven return; a broken or fake purchase screen would also break user trust. The previous screen called the SUPER_ADMIN-only `GET /platform/plans`, so organization owners/admins — the only roles routed to it — saw an error state, and its subtitle presented plan prices as a live offer with no way to buy.
- **Pricing decision stands, offer does not:** the plan prices approved by the owner on 2026-12-14 (Silver 399 / Gold 699 / Platinum 1,299 EGP per month; term 4x, school year 8x with summer freeze) remain the recorded pricing decision for when paid subscriptions open. They are not displayed as a purchasable offer until collection is actually enabled, and storage/WhatsApp bundle promises still depend on their own readiness (object-storage move, WhatsApp add-on activation) recorded elsewhere.
- **Backend untouched:** plans, subscriptions, invoices and checkout endpoints stay intact and dormant; nothing is deleted and no collection is activated. Student-fee money (teacher's own Vodafone Cash/InstaPay) is a separate flow and is unaffected.
- **Reversible:** restoring a purchase UI later is a frontend change plus enabling collection; no data migration is involved.

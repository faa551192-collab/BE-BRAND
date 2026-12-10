# PHASE F — Payments (Paymob)

**Date:** 2026-12-09
**Status:** COMPLETE (local only — NOT pushed; owner decision: no pushes until he says "ابعت")
**Tests:** backend **276 passed, 7 skipped (pre-existing environment skips), 1 flaky failure** — 284 total (265 baseline + 19 new); frontend **40/40** Vitest pass, `tsc` clean, `npm run build` passes (315.99 kB JS / 85.83 kB gzip, unchanged), smoke check **6/6** on a real backend (port 8001).

Terms, one line each at first use:
- **Gateway (بوابة دفع):** an outside service that takes a customer's card/wallet money and confirms it to us. The app talks to gateways only through one interface (`PaymentGateway`), so Paymob can be swapped for another gateway later.
- **Paymob (Accept):** the Egyptian payment gateway the owner chose (Dec 9, 2026). Legacy 3-step flow: auth token → order → payment key, then the customer pays on Paymob's hosted iframe page; card data never enters our app.
- **Webhook:** Paymob POSTs a transaction callback to our endpoint when a payment settles. It is trusted ONLY after its HMAC signature verifies — otherwise anyone could forge a "payment succeeded" message.
- **HMAC:** a keyed hash (here HMAC-SHA512) that proves a message came from whoever holds the secret key. Paymob's HMAC is computed over 20 fields from the transaction object, concatenated in alphabetical order.
- **Idempotency (منع التكرار):** the Paymob transaction id is the payment's idempotency key, so a replayed webhook can never create a second payment row.
- **Payment intent:** one online checkout attempt (bookkeeping row) — the money itself is recorded ONLY as an append-only Payment row.

## 1) What was done
- **Gateway abstraction + two gateways (`backend/app/payment_gateways.py`):**
  - `PaymentGateway` — `create_checkout(...)` → `CheckoutResult(gateway_order_id, payment_url)`; `verify_webhook_signature(payload, signature)`; `parse_webhook(payload)` → normalized event.
  - `LogOnlyGateway` (the default) — logs the checkout, returns a fake payment URL. No real money moves. Used when Paymob is not configured.
  - `PaymobGateway` — real adapter, verified against Paymob's published API docs (base `https://accept.paymob.com/api`): `POST /auth/tokens` (api key → 1-hour token) → `POST /ecommerce/orders` (amount_cents, currency, merchant_order_id, items) → `POST /acceptance/payment_keys` (auth token, order id, integration id, billing data) → iframe URL `.../acceptance/iframes/{iframe_id}?payment_token=...`. Amounts are in cents; for EGP, 1 piaster = 1 cent.
  - `get_payment_gateway()` picks Paymob only when ALL FOUR settings are present (api key, integration id, iframe id, HMAC secret); otherwise log-only.
- **Webhook HMAC (`paymob_webhook_hmac`):** HMAC-SHA512 over the 20 documented fields in alphabetical order (amount_cents, created_at, currency, error_occured, has_parent_transaction, id, integration_id, is_3d_secure, is_auth, is_capture, is_refunded, is_standalone_payment, is_voided, order.id, owner, pending, source_data.pan, source_data.sub_type, source_data.type, success). Booleans render as lowercase "true"/"false" (JSON-style — NOT Python's "True"/"False"; a widely-copied Python example gets this wrong and would reject every real Paymob webhook). Missing values render as "". Verification uses `hmac.compare_digest`.
- **Online checkout (`POST /api/v1/fees/{fee_id}/checkout-online`):** scope is the same as reading the fee (OWNER/ADMIN any fee; STUDENT own; PARENT a child's fee; teachers 403). Charges exactly the fee's REMAINING balance (a fully paid fee is 409; a partially paid fee charges only the rest). The gateway is called FIRST with order_ref = the new intent id; the `payment_intents` row is created only after the gateway returns a URL, so a gateway failure leaves no orphan row. Returns the payment URL.
- **Webhook (`POST /api/v1/payments/webhooks/paymob`, public, no auth):** verify HMAC (401 on mismatch) → parse → find the intent by gateway order id, locked `FOR UPDATE` (concurrent duplicates serialize) → already succeeded = `already_processed` (idempotent replay) → not success/pending = `failed` → amount/currency mismatch = `amount_mismatch` (money NOT recorded; the payload is kept on the intent for the owner to investigate) → otherwise record the money as an append-only Payment row (method "online", idempotency key `paymob:<transaction id>`) with an audit log entry and the payment-received notification, and mark the intent succeeded. The webhook payload is stored on the intent row.
- **Money correctness:** the money was already taken by Paymob, so it MUST be recorded even if the org's subscription would block a manual write (a gateway payment is an external settlement, not a user write) — the Payment row is therefore created directly in the webhook handler, with the same guards as `record_payment` (fee locked `FOR UPDATE`, append-only, audit log, notification). `received_by` is the org owner (the merchant receiving the money), falling back to the checkout requester.
- **Schema (Alembic migration `b3c4d5e6f7a8`, down_revision `7f3e2a1b9c4d`):** new `payment_intents` table (RLS + FORCE RLS). `payment_intents` added to the RLS `TENANT_TABLES` list (now 20).
- **"online" added to the allowed payment methods** (`_FINANCE_METHODS`: cash, transfer, other, online) — so a gateway payment is recorded honestly, not hidden as "other".
- **Config:** `PAYMOB_API_KEY` / `PAYMOB_INTEGRATION_ID` / `PAYMOB_IFRAME_ID` / `PAYMOB_HMAC_SECRET` in `app/config.py` (all optional, default None) + documented in `backend/.env.example` (including where each value lives in the Paymob dashboard).
- **Manual payments are unchanged** — the gateway only ADDS an online option.

## 2) What was tested (real evidence)
- **Backend pytest (full suite): 276 passed, 7 skipped (pre-existing), 1 failed** on real PostgreSQL (265 baseline + 19 new in `tests/test_payments_phase_f.py`). The 1 failure is `test_video_protection.py::test_student_watch_and_stream` (Phase 12) — it **passes in isolation and as a whole file (10/10)**, so it is flaky under full-suite load, not a Phase F regression (Phase F touched no streaming code). It must be re-checked in the next full run.
- **Frontend: 40/40 Vitest pass**, `tsc` clean, `npm run build` passes (unchanged — no frontend code changed).
- **New tests:** Paymob adapter 3-step flow against a fake HTTP transport (request shapes, auth header, billing data, iframe URL); auth 401 → `GatewayError`; HMAC known-vector test (expected HMAC computed from a literal concatenated string, NOT by calling the code under test); signature verification (good/tampered/missing/no-obj); webhook parsing; log-only gateway (fake URL, never trusts a webhook); factory defaults to log-only; checkout creates the intent with the right amount + URL (fake gateway), rejects a fully paid fee (409), charges only the remaining balance after a partial manual payment, student cannot pay another student's fee (403), teacher cannot pay (403); webhook success creates exactly ONE Payment row (method "online", idempotency key `paymob:<txid>`, intent succeeded + transaction id + payload stored); replay is idempotent (second call `already_processed`, still 1 payment); bad signature → 401, no payment, intent stays pending; unknown order → 404; failed payment → intent failed, no payment; amount mismatch → `amount_mismatch`, no payment; webhook endpoint over real HTTP (200 + succeeded; bad signature 401).
- **Migration verified on the real dev DB:** `payment_intents` table exists with FORCE RLS = True.
- Real bugs found + fixed during the work (not hidden):
  1. `ApiError` has no `.status` attribute — it is `.status_code` (test fix).
  2. All webhook tests shared one transaction id / one order id — the UNIQUE constraints on `payments.idempotency_key` and `payment_intents.(gateway, gateway_order_id)` collided across tests in one session. Fixed with per-test unique ids (counters).
  3. Touching an expired ORM attribute (`intent.id`) after `session.expire_all()` raises `MissingGreenlet` (Phase D lesson, again) — plain ids are now captured before expiring.
  4. `NUMERIC` marks formatting was a Phase E fix; here the parse test had to assert the transaction id from the object, not a hardcoded value (counter).

## 3) Result
- All green except one flaky video test (passes alone): **backend 276 passed + 7 pre-existing skips + 1 flaky; frontend 40/40, build OK; smoke 6/6.**
- One schema change (migration `b3c4d5e6f7a8`, tested on the real DB).
- **Nothing was pushed to GitHub** (continuous-work protocol).

## 4) Files changed (local only — NOT pushed)
| File | Change |
|---|---|
| `backend/app/payment_gateways.py` | NEW — gateway interface, Paymob adapter, HMAC, log-only, factory |
| `backend/app/models.py` | NEW `PaymentIntent` model |
| `backend/alembic/versions/b3c4d5e6f7a8_phase_f_payment_intents_table.py` | NEW migration (+ RLS + FORCE RLS) |
| `backend/app/core.py` | "online" method; `create_online_checkout`; `handle_paymob_webhook` |
| `backend/app/routers/payments.py` | NEW — POST /fees/{id}/checkout-online + POST /payments/webhooks/paymob |
| `backend/app/main.py` | Routers registered |
| `backend/app/config.py` | 4 Paymob settings |
| `backend/.env.example` | Paymob vars documented |
| `backend/tests/test_payments_phase_f.py` | NEW — 19 tests |
| `backend/tests/test_rls.py` | TENANT_TABLES 19 → 20 (payment_intents) |
| `docs/PHASE_F_PAYMENTS.md` | This file |
| `PROJECT_STATUS.md` | Phase F COMPLETE |

## 5) Open items / decisions for the owner

- **Paymob setup is an OWNER decision (still open):** the Paymob merchant account + the four values (API key, card integration id, iframe id, HMAC secret) must be copied from the Paymob dashboard into the environment before any real online payment can be taken. Until then the log-only gateway is used and no real money moves. No credentials exist in code or Git. (Stripe stays connected but is NOT the chosen gateway.)
- **WhatsApp Business setup** still open (from Phase E).
- **Hosted Redis** is a Phase 16 decision (from Phase D).
- **npm audit** still could not run in the sandbox (from Phase C).
- **Sentry real DSN** still needed (from Phase B).
- **Phase F is NOT pushed** (continuous-work protocol).
- The flaky video test (`test_student_watch_and_stream`) must be re-checked in the next full run.
- Known limitation: the checkout charges the fee's full remaining balance only — no partial online payments (a parent cannot choose to pay half online); a refund flow (Paymob refund API) is not built — a refund is recorded as a manual reversal row, as today.

## 6) Superseded / corrected by Phase 17 Step 4 (2026-12-09)

Two Phase F statements turned out to be wrong or incomplete; both are fixed in `docs/PHASE17_STEP4_PAYMOB.md` — this file is kept as the Phase F record, the Step 4 doc is the current truth:

- **The HMAC does NOT arrive in the JSON body.** Phase F read `payload["hmac"]`; Paymob sends the signature as the `hmac` QUERY PARAMETER (`?hmac=<hex>`) — confirmed against Paymob's official docs. Every real Paymob webhook would have been rejected with 401. Fixed in Step 4: the router reads the query parameter (body value kept as a fallback). The 20 signed fields themselves were correct.
- **A webhook alone is not enough.** Phase F trusted the HMAC-verified webhook and recorded the money. Step 4 adds server-to-server verification (transaction inquiry) before any money is recorded, an auditable `webhook_events` log, an enforced intent state machine with a `needs_review` hold, and proper handling of pending / refunded / voided callbacks. Partial online payments and refunds remain INCOMPLETE — see the Step 4 doc §4 for the honest status of each.

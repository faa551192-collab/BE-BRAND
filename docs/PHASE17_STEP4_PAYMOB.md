# PHASE 17 Step 4 — Paymob verification + webhook hardening

**Date:** 2026-12-09
**Status:** COMPLETE (local only — NOT pushed; owner decision: no pushes until he says "ابعت")
**Tests:** backend **356 passed, 1 skipped, 0 failed** on real PostgreSQL; frontend untouched (no frontend code changed).

Terms, one line each at first use:
- **Gateway (بوابة دفع):** an outside service that takes a customer's card/wallet money and confirms it to us. The app talks to gateways only through one interface (`PaymentGateway`), so Paymob can be swapped for another gateway later.
- **Paymob (Accept):** the Egyptian payment gateway the owner chose (Dec 9, 2026). Legacy 3-step flow: auth token → order → payment key, then the customer pays on Paymob's hosted iframe page; card data never enters our app.
- **Webhook:** Paymob POSTs a transaction callback to our endpoint when a payment settles. It is trusted ONLY after its HMAC signature verifies — otherwise anyone could forge a "payment succeeded" message.
- **HMAC:** a keyed hash (here HMAC-SHA512) that proves a message came from whoever holds the secret key. Paymob's HMAC is computed over 20 fields from the transaction object, concatenated in alphabetical order — and the signature itself travels as the `hmac` QUERY PARAMETER (`?hmac=<hex>`), not in the JSON body.
- **Idempotency (منع التكرار):** the Paymob transaction id is the payment's idempotency key, so a replayed webhook can never create a second payment row.
- **Payment intent:** one online checkout attempt (bookkeeping row) — the money itself is recorded ONLY as an append-only Payment row.
- **Server-to-server verification:** after the webhook arrives, the backend re-asks Paymob itself (transaction inquiry) what really happened, instead of trusting the webhook's claim — or any frontend claim — alone.
- **Webhook event:** one stored record per received webhook (raw payload, signature result, processing outcome) — the audit trail that makes every delivery replayable and every forgery attempt visible.
- **needs_review:** the intent status for "the money's state is unclear — a human must look before anything is recorded". Never auto-activates, never auto-records.
- **Subscription (org SaaS subscription):** the organization's monthly plan on the BE BRAND platform (trial / active / past_due / suspended / cancelled). This is SEPARATE money from student fees: a student paying a fee does not buy or renew the org's platform subscription.

## 1) What was verified (the audit)

The full Paymob flow as implemented in Phase F, traced end to end:

1. **Checkout** — `POST /fees/{id}/checkout-online`: charges exactly the fee's REMAINING balance (409 when fully paid; a partial manual payment first reduces what the online checkout charges). Scope = fee-read scope (OWNER/ADMIN any fee; STUDENT own; PARENT a child's fee). The gateway is called FIRST; the intent row is created only after the gateway returns a URL.
2. **Redirect** — the customer pays on Paymob's hosted iframe. There is deliberately NO redirect/callback endpoint that marks a fee paid from a frontend claim: Paymob's own docs warn never to update order status from the client redirect, because the customer may never complete it. Only the server-to-server webhook records money.
3. **Webhook** — `POST /payments/webhooks/paymob` (public, no auth): HMAC verify → parse → find intent by gateway order id (locked `FOR UPDATE`) → record money as an append-only Payment row (method "online", idempotency key `paymob:<transaction id>`) + audit log + notification, mark intent succeeded.
4. **Subscription** — a webhook NEVER touches the org's SaaS subscription. Fee payments are student→teacher money; subscription activation is a SUPER_ADMIN decision (`change_subscription`, audit-logged). Trial expiry is computed live (`effective_status`: a trial past `trial_ends_at` is effectively `past_due`); activation sets a fresh 30-day period. Verified by test, not just by reading.

### Gaps found (all fixed in this step unless marked otherwise)

1. **CRITICAL — the HMAC was read from the wrong place.** Phase F read the signature from `payload["hmac"]` in the JSON body. Paymob sends it as the **`hmac` query parameter** (`?hmac=<hex>`) — confirmed against Paymob's official docs (developers.paymob.com, "HMAC" + "Transaction Callbacks", last updated June 1, 2026) and two independent implementations. A real Paymob webhook carries no `hmac` key in its body, so every real webhook would have been rejected with 401 and no online payment could ever settle. The 20 signed fields themselves were correct (same list, same order, booleans as lowercase `true`/`false`, missing values as `""`) — verified field-by-field against the official field list. Fixed: the router now reads `request.query_params.get("hmac")` and passes it to the handler; a body `hmac` key is still accepted as a backwards-compatible fallback.
2. **No server-side verification.** The webhook's claim was trusted after HMAC alone. Now the handler re-asks Paymob (`GET /api/acceptance/transactions/{id}`, auth token in the Authorization header — Paymob docs, "Transaction Inquiry — By Transaction ID") and proceeds ONLY when Paymob's own records agree with the webhook on success, pending, amount, currency, order id, refunded and voided flags. Disagreement → `verification_mismatch`, intent held (`needs_review`), nothing recorded. A failed check (network / Paymob down) → 502, intent stays pending, Paymob's redelivery retries.
3. **No auditable webhook log.** The payload was kept only as the latest value on the intent row, and rejected signatures / unknown orders left no trace at all. Now every delivery is stored in `webhook_events` (raw payload, signature result, outcome, last-seen transaction state, timestamps).
4. **No per-transaction idempotency record.** Replay safety rested only on the intent status + the payment idempotency key. Now the event row is the record: a redelivery of the same transaction in the same state answers `already_processed` from the stored outcome. Paymob REUSES the same transaction id when a transaction is later refunded or voided, so the stored last-seen state is compared — a changed state (e.g. `is_refunded` flipping to true) is a new event to handle, not a duplicate.
5. **No enforced state machine.** Intent statuses were free strings; a failed intent could silently become succeeded, an amount mismatch was marked `failed` (hiding that a human needed to look). Now transitions are enforced (`_transition_intent`, 409 on illegal): pending → succeeded / failed / needs_review / cancelled; failed → succeeded (retry with a NEW transaction) / needs_review / cancelled; needs_review → succeeded / cancelled (a failure never clears a review hold); succeeded / cancelled are terminal — a later webhook for the same order is recorded and held, never auto-applied. Amount mismatch now means `needs_review`, not `failed`.
6. **A pending transaction was marked failed.** A webhook with `pending=true` (still processing at Paymob, e.g. a wallet payment) marked the intent `failed`. Now it leaves the intent pending and the final-state webhook completes it.
7. **Refund/void callbacks were unhandled.** A refunded/voided transaction arrived as a success webhook with `is_refunded`/`is_voided` set and would have been treated as a payment. Now it is recorded (outcome `refunded`/`voided`) and held: the handler NEVER auto-reverses money — a refund is a signal for the owner to record a reversal row (append-only, manual decision).
8. **No refund implementation, no partial online payments** — investigated honestly, see §4. Neither is presented as working anywhere (no endpoint, no UI).

## 2) What was done

- **HMAC query parameter (`backend/app/routers/payments.py`):** the webhook route reads `?hmac=` and passes it as `signature=` to the handler; the handler falls back to a body `hmac` key. Docstring corrected (it previously implied the body).
- **Server-to-server verification (`backend/app/payment_gateways.py`):**
  - `PaymentGateway.verify_transaction(transaction_id)` — new interface method. Returns the normalized transaction (same shape as `parse_webhook`), or `None` when the gateway has no such transaction; raises `GatewayError` when the check itself fails. The base implementation fails closed (a gateway that cannot verify never confirms a payment); `LogOnlyGateway` inherits that refusal.
  - `PaymobGateway.verify_transaction` — `GET /api/acceptance/transactions/{transaction_id}` with the auth token in the `Authorization: Bearer` header (Paymob docs, "Transaction Inquiry — By Transaction ID"). 404 → `None`; any other failure → `GatewayError`.
  - `parse_webhook` now also returns `is_refunded` / `is_voided`, and raises when the transaction id is missing (a success claim without an id cannot be verified).
- **Refund adapter (`backend/app/payment_gateways.py`):** `PaymobGateway.refund_transaction(transaction_id, amount_cents=None)` — `POST /api/acceptance/void_refund/refund`, auth token in the body, `transaction_id` + `amount_cents`; amount omitted = FULL refund, present = PARTIAL refund (Paymob docs, "Refund", + the paymobx client v1.2.0 as a second source for the endpoint shape). Implemented against the published docs and tested against a fake transport ONLY — **never run against a live Paymob account**. No service function, endpoint, or UI calls it. See §4.
- **Auditable webhook log (`backend/app/models.py`, migration `e7a8b9c0d1e2`):** new `webhook_events` table (gateway, transaction id, order id, raw payload JSONB, `signature_valid`, `outcome`, `error`, last-seen state `last_success` / `last_pending` / `last_is_refunded` / `last_is_voided`, org nullable). Partial unique index on (gateway, transaction id) WHERE `signature_valid` — a forged delivery can never squat on a real transaction id, and a verified delivery can never be stored twice. RLS policy mirroring `audit_logs` (org = session org, or platform sentinel, or org IS NULL) + FORCE RLS; tenant tables 21 → 22 (`tests/test_rls.py`).
- **Intent status machine + `needs_review` (`backend/app/core.py`, migration `e7a8b9c0d1e2`):** `_PAYMENT_INTENT_TRANSITIONS` + `_transition_intent` (409 on illegal); the `payment_intents` status CHECK grows `'needs_review'`. The webhook handler was rewritten around it (see §1 gaps 2–7): HMAC → type check (non-TRANSACTION callbacks, e.g. card-token TOKEN, are 422 `unsupported_type`) → parse → intent lookup (FOR UPDATE) → duplicate/state-change detection from the event row → server verification → state application. Payment row + audit + notification + intent + event update commit in ONE transaction on the success path; reject paths (401/404/422/502) commit the audit event row first so the trace survives the error.
- **Router docstring:** states there is no frontend-claim endpoint, citing Paymob's own warning.

## 3) What was tested (real evidence)

- **Backend pytest (full suite): 356 passed, 1 skipped, 0 failed** on real PostgreSQL (331 passed + 1 skip after Step 3; +25 new Step 4 tests, 0 regressions). The 1 skip is pre-existing (environmental).
- **Payment tests alone: 44/44 pass** — 25 new in `tests/test_payments_phase17_step4.py` + 19 Phase F tests in `tests/test_payments_phase_f.py` (updated: their fake Paymob transport now also answers the transaction-inquiry GET, mirroring the webhook's claims including the order id; the amount-mismatch and failed-payment tests pass Paymob-agreeing inquiry values).
- **New tests (25):** HMAC accepted from the query parameter (signature ONLY in `?hmac=`, no body key) + body fallback still accepted; no signature → 401 + audited event (`rejected_invalid_signature`, `signature_valid=false`); forged signature → 401 + audited; unknown order → 404 + audited (`unknown_order`); unsupported type (TOKEN) → 422 + audited; duplicate delivery → exactly ONE payment + exactly ONE event row, second is `already_processed`; verification failure (Paymob 500) → 502, intent stays pending, no payment, event `verification_failed` — then redelivery after recovery succeeds exactly once (crash/replay safety); webhook success refuted by Paymob (inquiry says failed) → no payment, intent `needs_review`, outcome `verification_mismatch`; transaction unknown to Paymob (404) → held, `verification_not_found`; amount mismatch (Paymob agrees with the webhook's 9999 vs the intent's 15000) → `amount_mismatch`, intent `needs_review`; pending webhook → intent stays pending, then the final success webhook for the SAME transaction id records exactly one payment; refunded-after-payment webhook (same transaction id, `is_refunded` flips) → outcome `refunded`, still ONE payment, NO automatic reversal row, intent stays succeeded; new transaction on a succeeded intent → held (`needs_review`), still one payment; success webhook on a cancelled intent → held; state-machine unit test (terminal states reject everything, review hold never cleared by failure, failed→succeeded retry open); webhook success does NOT change the org subscription (still trial, same plan and period); trial-expiry math (past trial → `past_due`, live trial → `trial`, active 30-day period); activation via `change_subscription` sets a 30-day period and clears the trial; checkout ignores a caller-passed `?amount=` (always the full remaining balance — partial online is not supported); NO refund endpoint exists (POST …/refund → 404); adapter verification (Bearer header on the inquiry GET, 404 → None, 500 → GatewayError); adapter refund request shape (endpoint, auth token in body, full vs partial amount); log-only gateway never verifies or refunds; HMAC known-vector still valid.
- **Migration verified on the real dev DB:** `webhook_events` exists with its policy + FORCE RLS = True; the partial unique index exists (`WHERE signature_valid`); the `payment_intents` status check now includes `needs_review`; downgrade → upgrade round-trip clean.
- **Real bugs found + fixed by the full suite during this step (not hidden):**
  1. The migration downgrade recreated the old status check over rows already in `needs_review` → `CheckViolationError` in the RLS round-trip test. Fixed: the downgrade normalizes `needs_review` → `failed` first.
  2. That fix silently did nothing on the first attempt: the downgrade's UPDATE ran on a context-less connection, and FORCE RLS hid every row from it. Fixed: the migration sets the platform sentinel context (the Phase 15 pattern, same as the Step 2/3 migrations) before the UPDATE. The round-trip test then passed with `needs_review` rows present.
  3. The pre-existing flaky video test reappeared once in run 2 of 3 full runs (`test_video_protection.py::test_tampered_token_rejected` — flipping the last character of a base64 signature only touches unused padding bits ~1 time in 4, so the tamper decodes identically and no ValueError is raised; it passes 10/10 in isolation and passed in the final full run). Pre-existing, unrelated to this step (no video code touched), noted here so the next run is not surprised.
- **Frontend untouched** (no frontend code changed): no new frontend run needed; the dashboard presents no refund or partial-payment UI (verified by grep: only the fee-status word "partial" exists, which describes a partially-paid fee, not an online partial payment).

## 4) PROVEN vs INCOMPLETE (honest)

| Item | Status | Evidence |
|---|---|---|
| Webhook HMAC scheme (20 fields, HMAC-SHA512, `?hmac=` query param) | **PROVEN** (scheme) | Paymob official docs (developers.paymob.com: "HMAC", "Transaction Callbacks", "Transaction Response Callback" sample URL ends `&hmac=…`); Hookdeck Paymob webhooks guide + skill; dev.to field-order article. All agree on the field list, order, and query-param transport. The repo's 20-field computation matches them; a known-vector test pins it. NOT proven live (no Paymob account, no real webhook received yet). |
| Server-to-server verification (transaction inquiry) | **PROVEN** (code + docs) | Paymob docs "Transaction Inquiry — By Transaction ID": `GET /api/acceptance/transactions/{id}`, Authorization header with the auth token. Implemented + fake-transport tested. NOT proven live (no Paymob account). If the live endpoint rejects the Bearer form, the webhook fails closed (502, Paymob redelivers) — it can never wrongly record money. |
| Duplicate-webhook prevention + auditable log + crash/replay safety | **PROVEN** (tests) | 25 new tests incl. duplicate delivery, verification-failure-then-retry, pending-then-success on one transaction id, refund state-change on one transaction id — all against the real local PostgreSQL. |
| Payment status machine + `needs_review` hold | **PROVEN** (tests) | State-machine unit test + webhook-level tests for every transition in §1. |
| Subscription activation only from verified payment / manual decision | **PROVEN** (tests) | Webhook success leaves the subscription untouched (test); activation is SUPER_ADMIN `change_subscription` only; trial/period math tested. Note the scope: fee payments never activate a subscription by design — they are different money. |
| Partial online payments (pay part of a fee online) | **INCOMPLETE — not implemented, not presented as working** | The checkout endpoint takes no amount and always charges exactly the remaining balance (tested: a caller-passed `?amount=5000` is ignored, 15000 charged). A partial MANUAL payment first, then an online checkout for the rest, is the only partial path — and it is safe (remaining-balance math, over-payment impossible: fully-paid fee → 409). Paymob itself accepts any `amount_cents`, so this is OUR endpoint design, not a Paymob limitation; adding a caller-chosen amount is a product decision for the owner, not taken here. |
| Refunds (online, via Paymob) | **INCOMPLETE — adapter only, never live-verified, no endpoint/UI** | Paymob DOES expose a real refund API (official docs "Refund": `POST /api/acceptance/void_refund/refund`, body `transaction_id` + `amount_cents`; full refund when amount omitted, partial when present; docs state "Refund (Full/Partial) for all types"). The adapter method is implemented against those docs + the paymobx client (v1.2.0) as a second source for the endpoint shape, and fake-transport tested for request shape. It has NEVER run against a live Paymob account, the docs' auth note ("secret key" header) vs the legacy auth-token-in-body convention is ambiguous in the published docs, and no service function, endpoint, or UI calls it — so no user can trigger a refund that pretends to work. A refund today is a manual reversal row (`record_payment` with `reversal_of`), as before. Live verification with a test transaction is required before any refund feature ships. |
| Charged amount source (per-teacher pricing) | **NO global/fixed price in this step** | The webhook/verification path never reads a plan, a grade price, or any global constant (verified by grep: no `GRADE_PLAN_PRICES`, `grade_price_piasters`, or 13000/15000 in `core.py` payment paths, `payment_gateways.py`, or `routers/payments.py`). The expected amount is `PaymentIntent.amount`, captured at checkout from the fee's remaining balance — see the chain below. |
| Real Paymob end-to-end (real account, real card, real webhook) | **INCOMPLETE — needs the owner (§5)** | Nothing above has touched a live Paymob account. The log-only gateway is still the default until the four values exist. |

### Where the charged amount comes from (per-teacher pricing, owner decision Dec 9, 22:03)

Pricing is PER-TEACHER (per-organization) configurable: each org owner sets their own per-grade/per-group student prices; 130 EGP (Prep 1 & 2) and 150 EGP (Prep 3) are BE BRAND's own org prices, not global constants. This step bakes in no price assumption — the amount chain is:

1. `Fee.amount` — the per-student fee row's amount in integer piasters, set by org staff when the fee is created (`backend/app/core.py`, `create_fee` / `Fee` model). This is the ONLY price the payment flow ever reads.
2. `get_fee` → `_fee_out` (`core.py`, `"balance": fee.amount - paid`) — `paid` is the sum of the fee's append-only `Payment` rows (`_fee_paid_map`).
3. `create_online_checkout` (`core.py`, `remaining = fee_out["balance"]`) — the gateway is charged exactly the remaining balance, and `PaymentIntent.amount = remaining`.
4. Webhook + verification — the expected amount is `intent.amount`: the handler holds the payment (`amount_mismatch` → `needs_review`) when the webhook's `amount_cents` differs from it, and the server-side verification compares Paymob's `amount_cents` against the webhook's amount. Neither step reads a plan or a grade price.

Follow-up hook point (DONE in Phase 17 Step 1b, Dec 9 — see
`docs/PHASE17_STEP1B_PER_ORG_PRICING.md`, DECISION_LOG D-016):
the rework changed only where `Fee.amount` comes from at fee
creation — a fee created without an amount now derives it from
the student's grade price in THEIR org (org override when set,
else the platform default 130/150 EGP grade-plan price) — and
the checkout, webhook, verification, and state machine in this
step work unchanged, because they all read the fee row, never a
price table. The per-org prices live on `organizations`
(`price_prepN_piasters`, NULL = platform default).

## 5) What still needs the owner (EXACTLY — nothing created, no key requested)

1. **A Paymob merchant account** (owner creates it at paymob.com — Muse did not create anything).
2. **Four values copied from the Paymob dashboard into the environment** (same four as Phase F; secrets live ONLY in env vars, never in code): `PAYMOB_API_KEY`, `PAYMOB_INTEGRATION_ID` (card integration id), `PAYMOB_IFRAME_ID`, `PAYMOB_HMAC_SECRET`.
3. **Webhook URL configured in the Paymob dashboard** (per integration): the public URL of `POST /api/v1/payments/webhooks/paymob` on the deployed backend (e.g. the Railway URL + `/api/v1/payments/webhooks/paymob`). Paymob appends `?hmac=…` itself; nothing else needs configuring.
4. **One live test transaction** (test-mode card first, then one real small payment) to prove end to end: HMAC verifies on a REAL webhook, the inquiry call succeeds against live Paymob, and the payment row appears. Until that test passes, online payments are code-complete but unproven live.
5. **A live refund test** (refund one test transaction, full and partial) before any refund feature is exposed — see §4.
6. **Decisions NOT taken here (owner's call):** caller-chosen partial online amounts (see §4); whether a Paymob refund callback should ever auto-create a reversal row (current answer: never — manual owner decision).

## 6) Files changed (local only — NOT pushed)

| File | Change |
|---|---|
| `backend/app/payment_gateways.py` | `verify_transaction` (interface + Paymob inquiry) + `refund_transaction` (Paymob refund, docs-level only) + `parse_webhook` returns `is_refunded`/`is_voided`, raises on missing transaction id + docstring corrected (HMAC is a query param) |
| `backend/app/core.py` | Rewrote `handle_paymob_webhook` (server verification, webhook_events audit, state machine, pending/refund/void handling, single-commit success path) + `_PAYMENT_INTENT_TRANSITIONS` / `_transition_intent` / `_record_webhook_event` / `_find_webhook_event` helpers + module logger |
| `backend/app/models.py` | NEW `WebhookEvent` model; `PaymentIntent` status check + `'needs_review'` |
| `backend/alembic/versions/e7a8b9c0d1e2_phase_17_step_4_paymob_verification_hardening.py` | NEW migration (down_revision `d4e2cea3b2f9`): `webhook_events` table + partial unique index + RLS policy + FORCE RLS; `payment_intents` status check + `'needs_review'` |
| `backend/app/routers/payments.py` | Webhook route reads `?hmac=` query param, passes it as `signature=`; docstring states no frontend-claim endpoint exists |
| `backend/tests/test_payments_phase17_step4.py` | NEW — 25 tests |
| `backend/tests/test_payments_phase_f.py` | Fake Paymob transport answers the inquiry GET; webhook tests pass Paymob-agreeing inquiry values; `parse_webhook` expectation + `is_refunded`/`is_voided` |
| `backend/tests/test_rls.py` | `TENANT_TABLES` 21 → 22 (`webhook_events`) |
| `docs/PHASE17_STEP4_PAYMOB.md` | This file |
| `docs/PHASE_F_PAYMENTS.md` | §6 note: HMAC query-param fix + verification (points here) |
| `PROJECT_STATUS.md` | Phase 17 Step 4 COMPLETE |
| `DECISION_LOG.md` | D-015 |

## 7) Open items / decisions for the owner

- **Paymob setup is an OWNER decision (still open)** — §5 lists exactly what is needed; nothing was created and no key was requested.
- **Live verification still required** before any real online payment is taken (§4, §5 item 4).
- **Refunds stay manual** (reversal rows) until a live refund test passes (§4).
- **Partial online payments stay unsupported** until the owner asks for a caller-chosen amount (§4).
- **Phase 17 Step 4 is NOT pushed** (continuous-work protocol).

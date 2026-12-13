# Money backend audit — Paymob + subscription billing (Dec 13, 2026)

Local only, NOT pushed. Frontend and WhatsApp files untouched.

## Already solid (verified, not rebuilt)
- Fee checkout charges exactly the remaining balance; no caller amount.
- Webhook: HMAC-SHA512 over Paymob's 20 fields, signature from the
  `?hmac=` query parameter, constant-time compare; server-to-server
  transaction inquiry must agree before money is recorded; auditable
  `webhook_events`; intent state machine; refund/void held for a
  human (never auto-reversed); payment idempotency key
  `paymob:<tx id>`; log-only gateway refuses checkout (503) unless
  explicitly opted in, and never verifies/refunds.
- Trial is unlimited (Dec 13): plan limits skipped while trial.

## Gaps found and fixed
1. **Active subscriptions never expired; expired trials were
   past_due forever.** `effective_status` now: trial/active ->
   `past_due` at trial/period end -> `suspended` after
   `BILLING_GRACE_DAYS` (default 7). No anchor date = stored status
   stands. Enforcement gates already compute live, so this bites
   immediately; `POST /platform/billing/sweep` syncs stored status +
   org cache + audit (idempotent).
2. **No renewal path.** New `subscription_invoices` (invoice, and
   receipt once paid): issue -> Paymob checkout -> verified webhook
   settles -> period STACKS (`max(now, period_end) +
   BILLING_PERIOD_DAYS`, default 30). Manual SUPER_ADMIN payment
   uses the same settlement. Replay never extends twice; a new
   transaction on a paid invoice is held `needs_review`.
3. **No cancel semantics.** `cancel_at_period_end` (OWNER-only
   `POST /organizations/{id}/subscription/cancel`): access until the
   anchor, then cancelled. Immediate cancel available. Paid renewal
   revives and clears the flag.
4. **No invoices/receipts.** Invoice list/detail for OWNER/ADMIN
   (paid detail = receipt: number, paid_at, provider, gateway tx),
   SUPER_ADMIN issue/list/pay-manual/void. Void of paid = 409.
5. **Pricing honesty.** Invoice amount = explicit SUPER_ADMIN amount
   or org-wide plan price only. Grade plans price per student and
   Starter is 0, so org-issued invoices there are 422
   `billing_price_not_configured` — never a guessed charge. An org
   cannot choose its own amount (422).
6. **Fee checkout double-tap.** `Idempotency-Key` header on
   `POST /fees/{id}/checkout-online` replays the original
   intent/URL; same key on another fee = 409. Invoice checkout
   replay returns the same payment URL.
7. **Fee overpay at settlement.** Two checkouts / manual payment
   landing first could record past the fee total. Webhook now locks
   the fee, sums payments, and holds `needs_review` instead of
   overpaying. Missing fee / no owner-or-requester also holds
   instead of 500-looping Paymob retries.
8. **Webhook hardening.** Body bounded at 64 KB (413), non-JSON 422;
   signature normalized (strip/lowercase); webhook for a different
   Paymob integration id rejected; boolean `amount_cents` rejected;
   currency normalized; intent/invoice routing prefers exact gateway
   match.

## Endpoints added
- `GET|POST /organizations/{id}/subscription/invoices` (OWNER/ADMIN)
- `GET /organizations/{id}/subscription/invoices/{invoice_id}`
- `POST .../invoices/{invoice_id}/checkout-online`
- `POST /organizations/{id}/subscription/cancel` (OWNER)
- `GET|POST /platform/organizations/{id}/subscription/invoices` (SA)
- `POST /platform/.../invoices/{invoice_id}/pay-manual|void` (SA)
- `POST /platform/billing/sweep` (SA)
- Subscription payload gains `cancel_at_period_end`, `grace_ends_at`.

## Migration
`bill00000001` (down `stor00000001`): `cancel_at_period_end`,
`subscription_invoices` (+RLS/FORCE, partial-unique gateway order/tx,
unique idempotency key/number), `payment_intents.idempotency_key`,
subscriptions `(id, organization_id)` unique. Note: a parallel
WhatsApp migration `waotp0000001` already chains on top of it.

## Blockers / owner decisions (nothing invented)
- **Paymob keys**: `PAYMOB_API_KEY`, `PAYMOB_INTEGRATION_ID`,
  `PAYMOB_IFRAME_ID`, `PAYMOB_HMAC_SECRET` + webhook URL in the
  Paymob dashboard + one live test transaction. Until then checkout
  is an honest 503 and manual renewal works. Refund adapter remains
  docs-only, no endpoint (unchanged).
- **SaaS price**: what a teacher/org pays the platform per period is
  NOT decided in the repo (grade prices are per-student). Set an
  org-wide plan price or issue explicit-amount invoices.
- **Grace/period defaults** 7/30 days are env-tunable
  (`BILLING_GRACE_DAYS`, `BILLING_PERIOD_DAYS`) — owner may change.
- No auto-charge/recurring card mandate: Paymob legacy flow here is
  per-invoice checkout (customer pays each renewal); true recurring
  needs a Paymob subscription/token product decision + live test.
- No dunning notifications wired (WhatsApp untouched by design);
  past_due/suspended state is exposed for the UI/banner + sweep.

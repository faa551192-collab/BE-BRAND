# Password recovery (phone users) + RLS verification

## The two recovery paths

Phone is the login identity, so recovery is phone-first. There are
exactly two paths, and staff never learn or set anyone's password:

### 1. Self-service: WhatsApp OTP (login page)

«نسيت كلمة المرور؟» on the login page opens `ForgotPasswordPanel`:

1. User enters the phone number linked to their account →
   `POST /api/v1/auth/otp/password-reset/request`.
2. A 6-digit code is sent on WhatsApp **from their own
   organization's connected number** (`backend/app/otp.py`; no
   platform sender exists). Code: 10-minute expiry, single-use,
   5 wrong tries burn it, HMAC-hashed at rest, DB-counted rate
   limits (3 requests / 15 min / phone, 60s resend cooldown,
   10 / hour / IP).
3. User enters code + new password →
   `POST /api/v1/auth/otp/password-reset/confirm`. All sessions
   are revoked; the user signs in with the new password.

**No account enumeration:** the request endpoint returns the
identical body for an existing account, an unknown number, a
rate-limited number, and an org whose WhatsApp is not connected —
and the UI mirrors that with one neutral sentence («لو الرقم ده
مربوط بحساب…»). Dispatch happens in a background task so provider
latency cannot leak existence either.

**Honest limit:** if the org has not connected its WhatsApp (or the
template is not approved), no code can arrive. The panel says so
and keeps the teacher/center wa.me link visible — which leads to
path 2.

### 2. Staff-issued one-time reset link (fallback)

`POST /api/v1/organizations/{organization_id}/members/{user_id}/password-reset-link`
→ `201 { reset_token, reset_path, expires_at, role }`,
`Cache-Control: no-store`.

In the UI: Organizations page → members table → «رابط إعادة تعيين
كلمة المرور» next to a student/parent → copy the link → send it to
the account holder on WhatsApp. The holder opens
`/reset-password?token=…` and sets their own password. The link is
single-use, expires within 1 hour (`password_reset_expire_minutes`),
issuing a new one burns earlier ones, and confirming revokes all
sessions.

Privilege rules (a reset link is account takeover if mis-scoped —
enforced in `organizations.issue_member_password_reset`, pinned by
`backend/tests/test_staff_password_reset.py`):

- **Issuer:** a real membership as `ORGANIZATION_OWNER` / `ADMIN` /
  `TEACHER` in that org. A SUPER_ADMIN **support grant does not
  count** — support must never mint credentials.
- **Target:** `STUDENT` / `PARENT` member of the same org, active,
  never the issuer, never a super admin.
- **Cross-org guard:** the password is global, so the target must
  hold no staff role (owner/admin/teacher/assistant) in *any* org —
  otherwise org A's teacher could take over someone who is a
  teacher in org B and merely a parent in org A. Checked under the
  platform RLS sentinel after the issuer is authorized.
- Every issuance is audit-logged
  (`auth.password_reset_issued_by_staff`: actor, org, target, roles
  — never the token) and rate-limited per issuer.
- Deliberately **not** blocked by a suspended subscription:
  recovery must keep working in read-only mode.

The legacy email token flow (`/auth/password-reset/request`) stays
as-is: same uniform response, same token table.

## Verifying RLS (incl. BYPASSRLS detection)

RLS silently stops protecting you if the app connects as a
superuser or a `BYPASSRLS` role, or if a tenant table loses
`FORCE`/its policy. `scripts/verify_rls.py` checks all of it
against the live catalogs:

```bash
# Run with the APP's DATABASE_URL (same role the API connects as):
DATABASE_URL=postgresql://… backend/venv/bin/python scripts/verify_rls.py \
    --allow-role postgres        # known DB-admin roles, repeatable
# exit 0 = verified · 1 = blocker (RLS not protecting) · 2 = cannot connect
# --json for machine-readable output; the DSN is never printed.
```

Checks (blockers unless noted):

1. Connecting role is **not a superuser** and has **no BYPASSRLS**
   (either ignores every policy, even with `FORCE`). The allowlist
   never exempts the connecting role.
2. **No other login role** has superuser/BYPASSRLS, except
   `--allow-role` names (e.g. the host's `postgres` admin the app
   never connects as).
3. Every tenant table (has `organization_id`, plus `organizations`)
   has RLS **enabled and FORCED** and **at least one policy**.
4. No policy is trivially true (`USING (true)`).
5. Warning: policies reference the app RLS context
   (`current_setting` / `app_org_id()` / `app_user_id()`).

Platform-level tables that carry `organization_id` but are exempt
by design are **reported, not skipped**: `trial_applications`
(public application queue; org set only on approval) and
`whatsapp_otp_codes` (belongs to user+phone; org only records the
sending number; code stored as HMAC only). Add more with
`--exempt-table`, with the reason recorded in your runbook.

Tenant-table discovery reads `pg_attribute`, not
`information_schema` — the latter hides columns from a
least-privilege role and would silently shrink the check (found by
running the script as a grant-less role: it reported 1 table
instead of 51).

**When to run:** after every migration that adds a table, after any
hosting/role change, and as part of the pilot go/no-go (with the
production `DATABASE_URL`, from a trusted shell — never paste the
DSN into chat/tickets).

## Tests

- `backend/tests/test_staff_password_reset.py` — full staff-link
  flow + every privilege rule above.
- `backend/tests/test_verify_rls_script.py` — pure evaluation:
  superuser/BYPASSRLS detection, allowlist limits, FORCE/policy/
  trivial-policy blockers, exemption reporting.
- `admin-dashboard/src/__tests__/forgot-password-otp.test.tsx` —
  uniform request step, wrong-code error, Arabic-digit
  normalization, teacher fallback visible.
- Existing: `test_whatsapp_otp_templates.py`, `test_rls.py`
  (direct-SQL isolation), `test_auth.py` (email reset).

## BACKLOG — Phase 3 (Brain Gate closure, Dec 16 2026)

- [ ] **Password reset delivery (email/SMS) + token mint/expiry +
  E2E test.** The email reset-request endpoint
  (`POST /api/v1/auth/password-reset/request`) is intentionally
  silent and mints **no** token until a delivery channel is wired:
  minting without delivery burns staff-issued links and creates
  live tokens nobody receives. Current contract is proven by
  `test_password_reset_request_rate_limited_silently` (success-shaped
  response, zero live tokens, anti-enumeration, rate limiter still
  engages). Phase 3 wires delivery first, then minting with expiry,
  then an end-to-end test of request → delivery → confirm → expiry.

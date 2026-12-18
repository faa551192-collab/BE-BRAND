"""Payment-privacy policy (owner decision, Dec 12, 2026).

Center supervision (ADMIN / TEACHER / ASSISTANT) must know WHO paid
and who did not — status (paid / partial / unpaid) + due date — but
must NEVER see amounts, totals, income aggregates, or money exports.
Only the ORGANIZATION_OWNER sees org money in full; a STUDENT /
PARENT sees only their own / linked children's amounts.

This module is the ONE place that classifies a role and redacts
money fields out of payload dicts, so every surface (finance reads,
student list/file, group summary, teacher hub, reports, audit log)
applies the same rule. Redaction happens in the BACKEND payload —
amount keys travel as ``None`` for supervision, never merely hidden
by the UI. ``None`` (not 0) is deliberate: 0 would be a lie about
the amount, and the frontend renders ``None`` as "hidden".

Super-admin support grants resolve to ADMIN before this module is
consulted (core._resolve_role, P0 Dec 14 2026), so support is
supervision here: status only, never amounts or destinations.
"""

# Roles that supervise payment status but never see money.
SUPERVISION_ROLES = {"ADMIN", "TEACHER", "ASSISTANT"}
OWNER_ROLE = "ORGANIZATION_OWNER"

# Dict keys that carry money wherever they appear in a payload.
# Matched exactly, plus any key ending in "_piasters" (the house
# naming for money fields) and the audit-detail amount keys.
MONEY_KEYS = {
    "amount",
    "paid",
    "waived",
    "balance",
    "total_fees",
    "total_paid",
    "total_outstanding",
    "total_collected",
    "total_expected",
    "total_remaining",
    "income",
    "expected",
    "collected",
    "remaining",
    "old",
    "new",
    # Wave 2c catch: fee-edit audit details carry old_amount /
    # new_amount, which the exact-match set missed — an admin could
    # read both amounts. Suffix rule below covers future variants.
    "old_amount",
    "new_amount",
    # Payment identifiers/destinations are money-adjacent secrets:
    # supervision (and non-owner audit readers) must not learn the
    # owner's collection number or a claim's transaction reference
    # from a redacted payload / audit detail.
    "transaction_reference",
    "vodafone_cash_number",
}


def sees_org_amounts(role: str) -> bool:
    """True only for the org owner (full money visibility)."""
    return role == OWNER_ROLE


def is_supervision(role: str) -> bool:
    """True for ADMIN / TEACHER / ASSISTANT (status-only)."""
    return role in SUPERVISION_ROLES


def _is_money_key(key: str) -> bool:
    return key in MONEY_KEYS or key.endswith(("_piasters", "_amount"))


def redact_money(value):
    """Deep-copy ``value`` with every money field set to None.

    Used for payload sections supervision may see structurally
    (counts, statuses, names, dates) but without any amount.
    Non-money values (including counts like paid_students) pass
    through unchanged. Dicts/lists are rebuilt; scalars returned
    as-is.
    """
    if isinstance(value, dict):
        return {
            key: (None if _is_money_key(key) else redact_money(item))
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [redact_money(item) for item in value]
    return value


def redact_audit_details(details: dict) -> dict:
    """Audit details for a non-owner reader: money keys redacted,
    everything else (who/what/when) intact. Nested dicts (e.g.
    pricing changes {grade: {old, new}}) are handled by
    redact_money's recursion."""
    if not isinstance(details, dict):
        return details
    return redact_money(details)


import re as _re

_EGYPTIAN_MOBILE_RE = _re.compile(r"^01[0125]\d{8}$")


def normalize_egyptian_mobile(value):
    """Normalize an Egyptian mobile to 01xxxxxxxxx, or None.

    Accepts spaces/dashes and +20 / 0020 prefixes; None/empty
    clears. Raises ValueError on anything else (callers map it
    to their 422). Shared by the Vodafone Cash service and the
    org-identity PATCH so both validate identically."""
    if value is None:
        return None
    text = _re.sub(r"[\s\-()]", "", str(value).strip())
    if not text:
        return None
    if text.startswith("+20"):
        text = "0" + text[3:]
    elif text.startswith("0020"):
        text = "0" + text[4:]
    if not _EGYPTIAN_MOBILE_RE.match(text):
        raise ValueError("not an Egyptian mobile number")
    return text

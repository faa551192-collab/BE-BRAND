"""Manual payment rails: Vodafone Cash + InstaPay ONLY (owner
decisions Dec 12 + Dec 13, 2026 — no card/Paymob; that code is
dormant behind CARD_PAYMENTS_ENABLED=false).

Students pay cash in hand today; the owner wants Vodafone Cash /
InstaPay to HIS personal number/handle through the app, with
center supervision able to see WHO paid / did not but never
amounts (app/finance_privacy). The module keeps its historic
name and the old Vodafone endpoints/shapes keep working; the
generalized payment-methods functions sit beside them.

Flow (manual confirmation — no gateway, no Paymob):
1. Owner sets his Vodafone Cash number once (org identity /
   settings; ``organizations.vodafone_cash_number``). Until he
   does, the rail reports ``configured: false`` honestly.
2. Student/parent opens «ادفع فودافون كاش» on their fee: the
   number (copyable), the amount due, and the steps. They
   transfer in the Vodafone app, then submit the transaction
   reference (+ optional screenshot) here.
3. The claim is ``pending_confirmation`` — NOT paid. The fee
   status does not change and supervision sees "pending".
4. Owner confirms (creates the append-only Payment,
   method='vodafone_cash', fee becomes paid/partial, student +
   parents notified — the receipt endpoint then serves the
   receipt) or rejects with a reason (notified; the reference is
   freed for a corrected resubmission).

Guards: one live claim per transaction reference per org
(partial unique index + 409), one pending claim per fee, claim
amount must fit the remaining balance at submit AND at confirm
(a cash payment in between can never be double-counted), every
step audit-logged. The owner's number is served only to the
owner and to a student/parent paying their own fee — never to
supervision, never public.
"""

import re
import uuid
from datetime import UTC, datetime
from urllib.parse import urlparse

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app import core as core_service
from app.audit import log_audit
from app.config import settings
from app.errors import ApiError
from app.finance_privacy import normalize_egyptian_mobile as _normalize_mobile
from app.finance_privacy import redact_money
from app.models import (
    Fee,
    Notification,
    Organization,
    OrganizationMembership,
    Payment,
    PaymentClaim,
    Student,
    User,
)
from app.storage import get_stored_file, put_stored_file
from app.subscriptions import require_writes_allowed
from app.tenancy import load_org_row, scoped_select

_REFERENCE_RE = re.compile(r"^[A-Z0-9][A-Z0-9\-]{3,63}$")

_SCREENSHOT_MIMES = {
    "image/jpeg": b"\xff\xd8\xff",
    "image/png": b"\x89PNG\r\n\x1a\n",
    "image/webp": b"RIFF",
}
_SCREENSHOT_MAX_BYTES = 2 * 1024 * 1024

STEPS_AR = [
    "افتح تطبيق فودافون كاش (أنا فودافون) أو اطلب *9*7#",
    "اختر «تحويل أموال» وحوّل المبلغ المطلوب على الرقم اللي تحت",
    "بعد التحويل هتوصلك رسالة فيها الرقم المرجعي للعملية",
    "ارجع هنا واكتب الرقم المرجعي (وتقدر ترفع صورة الشاشة) واضغط إرسال",
    "طلبك هيبقى «قيد التأكيد» لحد ما المستر يأكّد الاستلام — ساعتها بس يبقى مدفوع",
]

INSTAPAY_STEPS_AR = [
    "افتح تطبيق إنستا باي (InstaPay)",
    "اختر «إرسال نقود» وحوّل المبلغ المطلوب على الحساب أو الرابط اللي تحت",
    "بعد التحويل هيظهر الرقم المرجعي للعملية في شاشة التأكيد",
    "ارجع هنا واكتب الرقم المرجعي (وتقدر ترفع صورة الشاشة) واضغط إرسال",
    "طلبك هيبقى «قيد التأكيد» لحد ما المستر يأكّد الاستلام — ساعتها بس يبقى مدفوع",
]

# The ONLY payment rails (Dec 13). Order = display order.
METHODS = ("vodafone_cash", "instapay")
METHOD_LABELS_AR = {
    "vodafone_cash": "فودافون كاش",
    "instapay": "إنستا باي",
}

# Sentinel: PATCH field absent (leave as-is) vs explicit null
# (clear the rail).
UNSET = object()


def method_label(method: str | None) -> str:
    return METHOD_LABELS_AR.get(method or "", "فودافون كاش")


def steps_for_method(
    method: str, confirmer_ar: str = "المستر"
) -> list[str]:
    """Arabic pay steps; the last step names who confirms (the
    teacher for fees, the platform admin for subscriptions)."""
    base = INSTAPAY_STEPS_AR if method == "instapay" else STEPS_AR
    steps = list(base)
    steps[-1] = (
        "طلبك هيبقى «قيد التأكيد» لحد ما "
        f"{confirmer_ar} يأكّد الاستلام — ساعتها بس يبقى مدفوع"
    )
    return steps


def validate_method(method: str | None) -> str:
    clean = (method or "").strip().lower()
    if clean not in METHODS:
        raise ApiError(
            422,
            "validation_error",
            "method must be one of: vodafone_cash, instapay.",
        )
    return clean


def normalize_egyptian_mobile(value: str | None) -> str | None:
    """422-mapping wrapper over finance_privacy's normalizer."""
    try:
        return _normalize_mobile(value)
    except ValueError:
        raise ApiError(
            422,
            "validation_error",
            "vodafone_cash_number must be an Egyptian mobile "
            "number like 01012345678.",
        )


_INSTAPAY_USERNAME_RE = re.compile(r"^[a-z0-9][a-z0-9._-]{2,63}$")


def normalize_instapay_handle(value: str | None) -> str | None:
    """Normalize an InstaPay handle, or None (clear).

    Accepts a username (``mostafa.raafat``), the full InstaPay
    address (``mostafa.raafat@instapay`` — stored lower-cased as
    given), or an Egyptian mobile number (stored 01xxxxxxxxx).
    Anything else is a 422 — a typo'd destination must never be
    served to students as a place to send money."""
    if value is None:
        return None
    text = str(value).strip().lower()
    if not text:
        return None
    if "@" in text:
        username, _, domain = text.partition("@")
        if domain != "instapay" or not _INSTAPAY_USERNAME_RE.match(
            username
        ):
            raise ApiError(
                422,
                "validation_error",
                "instapay_handle must be a username, "
                "username@instapay, or an Egyptian mobile number.",
            )
        return f"{username}@instapay"
    # Mobile form: digits / +20 / spaces / dashes only.
    if re.fullmatch(r"[+0-9][0-9\s\-()]*", text):
        try:
            mobile = _normalize_mobile(text)
        except ValueError:
            mobile = None
        if mobile is not None:
            return mobile
        raise ApiError(
            422,
            "validation_error",
            "instapay_handle must be a username, "
            "username@instapay, or an Egyptian mobile number.",
        )
    if not _INSTAPAY_USERNAME_RE.match(text) or not re.search(
        r"[a-z]", text
    ):
        raise ApiError(
            422,
            "validation_error",
            "instapay_handle must be a username, "
            "username@instapay, or an Egyptian mobile number.",
        )
    return text


def normalize_instapay_link(value: str | None) -> str | None:
    """Normalize an InstaPay payment link, or None (clear).

    HTTPS only, host ipn.eg / www.ipn.eg only — the link is
    served to students/parents as a place to send money, so an
    arbitrary URL (phishing look-alike) is a 422, never stored."""
    if value is None:
        return None
    text = str(value).strip()
    if not text:
        return None
    parsed = urlparse(text)
    if (
        len(text) > 500
        or parsed.scheme != "https"
        or (parsed.hostname or "").lower()
        not in ("ipn.eg", "www.ipn.eg")
        or parsed.username
        or parsed.password
        or parsed.port not in (None, 443)
    ):
        raise ApiError(
            422,
            "validation_error",
            "instapay_link must be an https://ipn.eg payment link.",
        )
    return text


def normalize_reference(value: str) -> str:
    text = re.sub(r"\s+", "", (value or "").strip()).upper()
    if not _REFERENCE_RE.match(text):
        raise ApiError(
            422,
            "validation_error",
            "transaction_reference must be 4-64 letters/digits "
            "(the reference from the transfer confirmation).",
        )
    return text


def _forbidden() -> ApiError:
    return ApiError(
        403,
        "forbidden",
        "You do not have permission to access financial data.",
    )


async def _role(session, user, organization_id) -> str:
    return await core_service._resolve_role(session, user, organization_id)


# --- owner number (org identity / settings) ------------------------------

async def get_vodafone_cash_settings(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict:
    """Configured? + the number for the OWNER only. Supervision
    learns only whether the rail is on (never the owner's number)."""
    role = await _role(session, user, organization_id)
    org = await session.get(Organization, organization_id)
    number = org.vodafone_cash_number if org else None
    return {
        "configured": number is not None,
        "vodafone_cash_number": (
            number if role == "ORGANIZATION_OWNER" else None
        ),
    }


async def set_vodafone_cash_number(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    number: str | None,
) -> dict:
    """OWNER only. Audit stores only a masked tail, never the
    full personal number."""
    await core_service._owner_only_scope(
        session, user=user, organization_id=organization_id
    )
    await require_writes_allowed(session, organization_id)
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    normalized = normalize_egyptian_mobile(number)
    org.vodafone_cash_number = normalized
    await log_audit(
        session,
        action="organization.vodafone_cash_number_updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization",
        target_id=organization_id,
        details={
            "configured": normalized is not None,
            "number_tail": normalized[-3:] if normalized else None,
        },
    )
    await session.commit()
    return {"configured": normalized is not None,
            "vodafone_cash_number": normalized}


# --- generalized payment methods (Vodafone Cash + InstaPay) ----------------

def _org_destination(org, method: str) -> tuple[bool, str | None, str | None]:
    """(configured, destination, link) for one org rail."""
    if org is None:
        return False, None, None
    if method == "instapay":
        handle = getattr(org, "instapay_handle", None)
        link = getattr(org, "instapay_link", None)
        return bool(handle or link), handle, link
    number = org.vodafone_cash_number
    return number is not None, number, None


def _methods_payload(org, *, show_values: bool) -> dict:
    """Settings payload: the OWNER sees the destinations;
    supervision sees only configured flags + nulls (the owner's
    personal number/handle is never served to supervision)."""
    out: dict = {}
    for method in METHODS:
        configured, destination, link = _org_destination(org, method)
        out[method] = {
            "method": method,
            "configured": configured,
            "destination": destination if show_values else None,
            "link": link if show_values else None,
        }
        out[f"{method}_configured"] = configured
    out["vodafone_cash_number"] = (
        out["vodafone_cash"]["destination"]
    )
    out["instapay_handle"] = out["instapay"]["destination"]
    out["instapay_link"] = out["instapay"]["link"]
    return out


async def get_payment_methods_settings(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict:
    role = await _role(session, user, organization_id)
    org = await session.get(Organization, organization_id)
    return _methods_payload(
        org, show_values=(role == "ORGANIZATION_OWNER")
    )


async def set_payment_methods_settings(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    vodafone_cash_number=UNSET,
    instapay_handle=UNSET,
    instapay_link=UNSET,
) -> dict:
    """OWNER only. Absent field (UNSET) = leave as-is; explicit
    None/empty = clear that rail. Audit stores only masked
    tails / configured flags, never full destinations."""
    await core_service._owner_only_scope(
        session, user=user, organization_id=organization_id
    )
    await require_writes_allowed(session, organization_id)
    org = await session.get(Organization, organization_id)
    if org is None:
        raise ApiError(404, "not_found", "Organization not found.")
    if vodafone_cash_number is not UNSET:
        org.vodafone_cash_number = normalize_egyptian_mobile(
            vodafone_cash_number
        )
    if instapay_handle is not UNSET:
        org.instapay_handle = normalize_instapay_handle(instapay_handle)
    if instapay_link is not UNSET:
        org.instapay_link = normalize_instapay_link(instapay_link)
    await log_audit(
        session,
        action="organization.payment_methods_updated",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="organization",
        target_id=organization_id,
        details={
            "vodafone_cash_configured": (
                org.vodafone_cash_number is not None
            ),
            "vodafone_cash_tail": (
                org.vodafone_cash_number[-3:]
                if org.vodafone_cash_number else None
            ),
            "instapay_configured": bool(
                org.instapay_handle or org.instapay_link
            ),
            "instapay_handle_tail": (
                org.instapay_handle[-3:]
                if org.instapay_handle else None
            ),
            "instapay_link_configured": org.instapay_link is not None,
        },
    )
    await session.commit()
    return _methods_payload(org, show_values=True)


def platform_payment_methods() -> list[dict]:
    """The PLATFORM's receiving destinations for subscription
    payments (env PLATFORM_*; owner sets them on Railway, never
    hard-coded). An invalid env value is treated as NOT
    configured — a mis-typed destination is never served as a
    place to send money. Returns the methods array shape used
    by the pay views (destination/link always present here;
    callers gate who may see them)."""
    def _safe(fn, value):
        try:
            return fn(value)
        except ApiError:
            return None

    number = _safe(
        normalize_egyptian_mobile,
        settings.platform_vodafone_cash_number,
    )
    handle = _safe(
        normalize_instapay_handle, settings.platform_instapay_handle
    )
    link = _safe(
        normalize_instapay_link, settings.platform_instapay_link
    )
    return [
        {
            "method": "vodafone_cash",
            "configured": number is not None,
            "destination": number,
            "link": None,
            "steps": steps_for_method(
                "vodafone_cash", confirmer_ar="إدارة المنصة"
            ),
        },
        {
            "method": "instapay",
            "configured": bool(handle or link),
            "destination": handle,
            "link": link,
            "steps": steps_for_method(
                "instapay", confirmer_ar="إدارة المنصة"
            ),
        },
    ]


def platform_payment_config_status() -> dict:
    """SUPER_ADMIN diagnostic for the env destinations: is each
    rail unset / set-but-invalid / ready, WITHOUT serving the
    full destination (masked tail only, like the audit log).
    A typo'd env value must be visible to the owner instead of
    silently reading as "not configured" to teachers."""
    def _check(fn, value):
        raw = (value or "").strip()
        if not raw:
            return None, False
        try:
            return fn(raw), False
        except ApiError:
            return None, True

    number, number_invalid = _check(
        normalize_egyptian_mobile,
        settings.platform_vodafone_cash_number,
    )
    handle, handle_invalid = _check(
        normalize_instapay_handle, settings.platform_instapay_handle
    )
    link, link_invalid = _check(
        normalize_instapay_link, settings.platform_instapay_link
    )
    rails = [
        {
            "method": "vodafone_cash",
            "configured": number is not None,
            "invalid": number_invalid,
            "masked_tail": number[-3:] if number else None,
            "env_vars": ["PLATFORM_VODAFONE_CASH_NUMBER"],
        },
        {
            "method": "instapay",
            "configured": bool(handle or link),
            "invalid": bool(
                (handle_invalid and not link)
                or (link_invalid and not handle)
            ),
            "masked_tail": (
                handle.split("@")[0][-3:] if handle else None
            ),
            "link_configured": link is not None,
            "env_vars": [
                "PLATFORM_INSTAPAY_HANDLE",
                "PLATFORM_INSTAPAY_LINK",
            ],
        },
    ]
    return {
        "rails": rails,
        "any_configured": any(r["configured"] for r in rails),
        "any_invalid": any(r["invalid"] for r in rails),
    }


async def store_screenshot(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    screenshot: tuple[bytes, str] | None,
    key_prefix: str = "payment_claims",
) -> tuple[str | None, str | None]:
    """Validate (JPEG/PNG/WebP magic, max 2 MB) + store a claim
    screenshot org-scoped (kind payment_screenshot). Shared by
    fee claims and subscription-invoice claims. Caller commits."""
    if screenshot is None:
        return None, None
    data, mime = screenshot
    magic = _SCREENSHOT_MIMES.get(mime)
    if magic is None or not data.startswith(magic):
        raise ApiError(
            422,
            "validation_error",
            "Screenshot must be a JPEG, PNG or WebP image.",
        )
    if len(data) > _SCREENSHOT_MAX_BYTES:
        raise ApiError(
            422, "validation_error", "Screenshot is too large (max 2 MB)."
        )
    key = f"{key_prefix}/{uuid.uuid4().hex}"
    await put_stored_file(
        session,
        organization_id=organization_id,
        kind="payment_screenshot",
        storage_key=key,
        mime_type=mime,
        data=data,
    )
    return key, mime


# --- pay view --------------------------------------------------------------

async def _fee_balance(session, organization_id, fee) -> tuple[int, int, int]:
    paid_map = await core_service._fee_paid_map(
        session, organization_id, [fee.id]
    )
    sums = paid_map.get(fee.id, {"paid": 0, "waived": 0})
    balance = fee.amount - sums["paid"] - sums["waived"]
    return balance, sums["paid"], sums["waived"]


async def _pending_claim_for_fee(session, organization_id, fee_id):
    return (
        await session.execute(
            select(PaymentClaim).where(
                PaymentClaim.organization_id == organization_id,
                PaymentClaim.fee_id == fee_id,
                PaymentClaim.status == "pending_confirmation",
            )
        )
    ).scalars().first()


def _claim_out(claim: PaymentClaim, student_name=None,
               show_amounts: bool = True,
               show_reference: bool = True) -> dict:
    row = {
        "id": claim.id,
        "organization_id": claim.organization_id,
        "fee_id": claim.fee_id,
        "student_id": claim.student_id,
        "student_name": student_name,
        "method": getattr(claim, "method", None) or "vodafone_cash",
        "amount_piasters": claim.amount_piasters,
        "transaction_reference": (
            claim.transaction_reference if show_reference else None
        ),
        "has_screenshot": claim.screenshot_storage_key is not None,
        "status": claim.status,
        "rejection_reason": claim.rejection_reason,
        "payment_id": claim.payment_id,
        "created_at": claim.created_at,
        "reviewed_at": claim.reviewed_at,
    }
    return row if show_amounts else redact_money(row)


async def _pay_view_data(session, *, user, organization_id, fee_id):
    allowed, show_amounts = await core_service._finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    if allowed is not None and fee.student_id not in allowed:
        raise _forbidden()
    org = await session.get(Organization, organization_id)
    balance, paid, waived = await _fee_balance(
        session, organization_id, fee
    )
    pending = await _pending_claim_for_fee(
        session, organization_id, fee.id
    )
    methods = []
    for method in METHODS:
        configured, destination, link = _org_destination(org, method)
        methods.append({
            "method": method,
            "configured": configured,
            # Destinations only for owner / student / parent;
            # supervision gets configured flags + nulls.
            "destination": destination if show_amounts else None,
            "link": link if show_amounts else None,
            "steps": steps_for_method(method),
        })
    return fee, org, balance, paid, waived, pending, show_amounts, methods


async def payment_methods_pay_view(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
) -> dict:
    """«ادفع» for one fee: both rails (Vodafone Cash + InstaPay)
    with destination/link/steps + amount due. Destination, link
    and amount only for the owner / the student / their parent;
    supervision gets configured flags with nulls."""
    (fee, _org, balance, paid, waived, pending,
     show_amounts, methods) = await _pay_view_data(
        session, user=user, organization_id=organization_id,
        fee_id=fee_id,
    )
    return {
        "fee_id": fee.id,
        "student_id": fee.student_id,
        "status": core_service._derive_fee_status(
            fee.amount, paid, waived
        ),
        "due_date": fee.due_date,
        "amount_due_piasters": balance if show_amounts else None,
        "methods": methods,
        "pending_claim": (
            _claim_out(
                pending,
                show_amounts=show_amounts,
                show_reference=show_amounts,
            )
            if pending is not None
            else None
        ),
    }


async def vodafone_cash_pay_view(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
) -> dict:
    """«ادفع فودافون كاش» for one fee (legacy shape, kept).
    Number + amount due only for the owner / the student / their
    parent; supervision gets configured + status with
    number/amount None. InstaPay fields + the generalized
    methods array are additive."""
    (fee, org, balance, paid, waived, pending,
     show_amounts, methods) = await _pay_view_data(
        session, user=user, organization_id=organization_id,
        fee_id=fee_id,
    )
    number = org.vodafone_cash_number if org else None
    handle = getattr(org, "instapay_handle", None) if org else None
    link = getattr(org, "instapay_link", None) if org else None
    return {
        "fee_id": fee.id,
        "student_id": fee.student_id,
        "status": core_service._derive_fee_status(
            fee.amount, paid, waived
        ),
        "due_date": fee.due_date,
        "configured": number is not None,
        "vodafone_cash_number": number if show_amounts else None,
        "instapay_configured": bool(handle or link),
        "instapay_handle": handle if show_amounts else None,
        "instapay_link": link if show_amounts else None,
        "amount_due_piasters": balance if show_amounts else None,
        "steps": STEPS_AR,
        "methods": methods,
        "pending_claim": (
            _claim_out(
                pending,
                show_amounts=show_amounts,
                show_reference=show_amounts,
            )
            if pending is not None
            else None
        ),
    }


# --- submit ----------------------------------------------------------------

async def submit_claim(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    fee_id: uuid.UUID,
    transaction_reference: str,
    amount_piasters: int | None = None,
    screenshot: tuple[bytes, str] | None = None,
    method: str = "vodafone_cash",
) -> dict:
    """Student (own fee) / parent (child's fee) submits a claim
    on one manual rail (Vodafone Cash default — the legacy
    endpoint — or InstaPay). Pending ≠ paid: no Payment row is
    written here."""
    method = validate_method(method)
    role = await _role(session, user, organization_id)
    if role not in ("STUDENT", "PARENT"):
        raise _forbidden()
    allowed, _ = await core_service._finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    fee = await load_org_row(session, Fee, fee_id, organization_id)
    if allowed is None or fee.student_id not in allowed:
        raise _forbidden()
    await require_writes_allowed(session, organization_id)
    org = await session.get(Organization, organization_id)
    configured, _dest, _link = _org_destination(org, method)
    if not configured:
        raise ApiError(
            409,
            "payment_method_not_configured",
            f"{method_label(method)} is not set up yet — "
            "ask the center.",
        )
    reference = normalize_reference(transaction_reference)
    # Lock the fee so balance/pending checks cannot race a confirm.
    await session.execute(
        select(Fee).where(
            Fee.id == fee.id, Fee.organization_id == organization_id
        ).with_for_update()
    )
    balance, _paid, _waived = await _fee_balance(
        session, organization_id, fee
    )
    if balance <= 0:
        raise ApiError(
            409, "fee_already_paid", "This fee has no balance due."
        )
    amount = balance if amount_piasters is None else amount_piasters
    if (
        isinstance(amount, bool)
        or not isinstance(amount, int)
        or amount <= 0
        or amount > balance
    ):
        raise ApiError(
            422,
            "validation_error",
            "amount_piasters must be between 1 and the remaining "
            "balance.",
        )
    if await _pending_claim_for_fee(session, organization_id, fee.id):
        raise ApiError(
            409,
            "claim_already_pending",
            "A payment claim for this fee is already waiting "
            "for confirmation.",
        )
    duplicate = (
        await session.execute(
            select(PaymentClaim.id).where(
                PaymentClaim.organization_id == organization_id,
                PaymentClaim.transaction_reference == reference,
                PaymentClaim.status != "rejected",
            )
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise ApiError(
            409,
            "duplicate_reference",
            "This transaction reference was already submitted.",
        )
    screenshot_key, screenshot_mime = await store_screenshot(
        session, organization_id=organization_id,
        screenshot=screenshot,
    )
    claim = PaymentClaim(
        organization_id=organization_id,
        fee_id=fee.id,
        student_id=fee.student_id,
        submitted_by_user_id=user.id,
        method=method,
        amount_piasters=amount,
        transaction_reference=reference,
        screenshot_storage_key=screenshot_key,
        screenshot_mime_type=screenshot_mime,
        status="pending_confirmation",
    )
    session.add(claim)
    try:
        await session.flush()
    except IntegrityError:
        await session.rollback()
        raise ApiError(
            409,
            "duplicate_reference",
            "This transaction reference was already submitted.",
        )
    student = await load_org_row(
        session, Student, fee.student_id, organization_id
    )
    await log_audit(
        session,
        action="payment_claim.submitted",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="payment_claim",
        target_id=claim.id,
        details={
            "fee_id": str(fee.id),
            "student_id": str(fee.student_id),
            "method": method,
            "amount_piasters": amount,
            "transaction_reference": reference,
        },
    )
    # Notify the owner(s): a claim is waiting for confirmation.
    owner_ids = (
        await session.execute(
            select(OrganizationMembership.user_id).where(
                OrganizationMembership.organization_id == organization_id,
                OrganizationMembership.role == "ORGANIZATION_OWNER",
            )
        )
    ).scalars().all()
    for owner_id in owner_ids:
        session.add(
            Notification(
                organization_id=organization_id,
                user_id=owner_id,
                type="payment_claim_submitted",
                title=f"طلب تأكيد دفع {method_label(method)}",
                body=(
                    f"{student.full_name} بعت طلب دفع "
                    f"{method_label(method)} "
                    f"({core_service._format_egp(amount)}) — "
                    "قيد التأكيد، لسه مش مدفوع."
                ),
                entity_type="payment_claim",
                entity_id=claim.id,
                student_id=fee.student_id,
            )
        )
    await session.commit()
    await session.refresh(claim)
    return _claim_out(claim, student.full_name)


# --- list / review -----------------------------------------------------------

async def list_claims(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    status: str | None = None,
    page: int = 1,
    per_page: int = 20,
) -> list[dict]:
    """Owner: all claims with amounts. Supervision: who is
    pending/confirmed/rejected, amounts + reference hidden.
    Student/parent: own claims with amounts. Teacher: own
    students' claims, status-only."""
    allowed, show_amounts = await core_service._finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    if status is not None and status not in (
        "pending_confirmation", "confirmed", "rejected",
    ):
        raise ApiError(422, "validation_error", "Unknown claim status.")
    if allowed is not None and not allowed:
        return []
    stmt = scoped_select(PaymentClaim, organization_id)
    if allowed is not None:
        stmt = stmt.where(PaymentClaim.student_id.in_(allowed))
    if status is not None:
        stmt = stmt.where(PaymentClaim.status == status)
    rows = (
        await session.execute(
            stmt.order_by(PaymentClaim.created_at.desc())
            .offset((page - 1) * per_page)
            .limit(per_page)
        )
    ).scalars().all()
    names = await core_service._student_names(
        session, organization_id, {c.student_id for c in rows}
    )
    return [
        _claim_out(
            c, names.get(c.student_id),
            show_amounts=show_amounts,
            show_reference=show_amounts,
        )
        for c in rows
    ]


async def _locked_pending_claim(session, organization_id, claim_id):
    claim = await load_org_row(
        session, PaymentClaim, claim_id, organization_id
    )
    await session.execute(
        select(PaymentClaim).where(
            PaymentClaim.id == claim.id,
            PaymentClaim.organization_id == organization_id,
        ).with_for_update()
    )
    await session.refresh(claim)
    if claim.status != "pending_confirmation":
        raise ApiError(
            409,
            "claim_already_reviewed",
            f"This claim was already {claim.status}.",
        )
    return claim


async def confirm_claim(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    claim_id: uuid.UUID,
) -> dict:
    """OWNER confirms the money arrived: writes the append-only
    Payment (method = the claim's rail; legacy claims are
    'vodafone_cash') — only now is the fee paid."""
    await core_service._owner_only_scope(
        session, user=user, organization_id=organization_id
    )
    await require_writes_allowed(session, organization_id)
    claim = await _locked_pending_claim(session, organization_id, claim_id)
    fee = await load_org_row(session, Fee, claim.fee_id, organization_id)
    await session.execute(
        select(Fee).where(
            Fee.id == fee.id, Fee.organization_id == organization_id
        ).with_for_update()
    )
    balance, paid, waived = await _fee_balance(
        session, organization_id, fee
    )
    if claim.amount_piasters > balance:
        raise ApiError(
            409,
            "claim_exceeds_balance",
            "The claim amount is more than the remaining balance "
            "(the fee may have been paid another way) — reject it "
            "or check with the student before confirming.",
        )
    claim_method = getattr(claim, "method", None) or "vodafone_cash"
    payment = Payment(
        organization_id=organization_id,
        fee_id=fee.id,
        student_id=fee.student_id,
        amount=claim.amount_piasters,
        currency=fee.currency,
        method=claim_method,
        received_by=user.id,
        idempotency_key=f"{claim_method}-claim:{claim.id}",
    )
    session.add(payment)
    await session.flush()
    claim.status = "confirmed"
    claim.reviewed_by_user_id = user.id
    claim.reviewed_at = datetime.now(UTC)
    claim.payment_id = payment.id
    student = await load_org_row(
        session, Student, fee.student_id, organization_id
    )
    await log_audit(
        session,
        action="payment_claim.confirmed",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="payment_claim",
        target_id=claim.id,
        details={
            "fee_id": str(fee.id),
            "student_id": str(fee.student_id),
            "method": claim_method,
            "amount_piasters": claim.amount_piasters,
            "transaction_reference": claim.transaction_reference,
            "payment_id": str(payment.id),
        },
    )
    new_paid = paid + claim.amount_piasters
    await core_service._notify_student_and_parents(
        session,
        organization_id=organization_id,
        student_id=fee.student_id,
        type="payment_claim_confirmed",
        title=f"تم تأكيد دفع {method_label(claim_method)} ✅",
        body=(
            f"تم استلام {core_service._format_egp(claim.amount_piasters)} "
            f"{method_label(claim_method)} لـ {student.full_name} "
            "— الدفع بقى مؤكد."
        ),
        entity_type="payment_claim",
        entity_id=claim.id,
    )
    await session.commit()
    await session.refresh(claim)
    out = _claim_out(claim, student.full_name)
    out["fee_status"] = core_service._derive_fee_status(
        fee.amount, new_paid, waived
    )
    out["fee_balance_piasters"] = balance - claim.amount_piasters
    return out


async def reject_claim(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    claim_id: uuid.UUID,
    reason: str,
) -> dict:
    """OWNER rejects with a reason; the fee stays unpaid and the
    reference is freed for a corrected resubmission."""
    await core_service._owner_only_scope(
        session, user=user, organization_id=organization_id
    )
    await require_writes_allowed(session, organization_id)
    clean = (reason or "").strip()
    if not clean or len(clean) > 300:
        raise ApiError(
            422,
            "validation_error",
            "A rejection reason (1-300 characters) is required.",
        )
    claim = await _locked_pending_claim(session, organization_id, claim_id)
    claim.status = "rejected"
    claim.reviewed_by_user_id = user.id
    claim.reviewed_at = datetime.now(UTC)
    claim.rejection_reason = clean
    student = await load_org_row(
        session, Student, claim.student_id, organization_id
    )
    await log_audit(
        session,
        action="payment_claim.rejected",
        actor_user_id=user.id,
        organization_id=organization_id,
        target_type="payment_claim",
        target_id=claim.id,
        details={
            "fee_id": str(claim.fee_id),
            "student_id": str(claim.student_id),
            "method": getattr(claim, "method", None) or "vodafone_cash",
            "amount_piasters": claim.amount_piasters,
            "transaction_reference": claim.transaction_reference,
            "reason": clean,
        },
    )
    await core_service._notify_student_and_parents(
        session,
        organization_id=organization_id,
        student_id=claim.student_id,
        type="payment_claim_rejected",
        title=(
            "طلب دفع "
            f"{method_label(getattr(claim, 'method', None))} اترفض"
        ),
        body=(
            f"طلب دفع {method_label(getattr(claim, 'method', None))} "
            f"لـ {student.full_name} اترفض: "
            f"{clean} — الرسوم لسه مش مدفوعة، راجع الرقم المرجعي "
            "وابعت تاني أو كلّم السنتر."
        ),
        entity_type="payment_claim",
        entity_id=claim.id,
    )
    await session.commit()
    await session.refresh(claim)
    return _claim_out(claim, student.full_name)


async def claim_screenshot(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    claim_id: uuid.UUID,
) -> tuple[bytes, str]:
    """Screenshot bytes: owner, or the student/parent who owns
    the claim. Supervision never (it can carry amounts)."""
    allowed, show_amounts = await core_service._finance_read_scope(
        session, user=user, organization_id=organization_id
    )
    if not show_amounts:
        raise _forbidden()
    claim = await load_org_row(
        session, PaymentClaim, claim_id, organization_id
    )
    if allowed is not None and claim.student_id not in allowed:
        raise _forbidden()
    if not claim.screenshot_storage_key:
        raise ApiError(404, "not_found", "This claim has no screenshot.")
    found = await get_stored_file(
        session,
        organization_id=organization_id,
        storage_key=claim.screenshot_storage_key,
        kind="payment_screenshot",
        mime_type=claim.screenshot_mime_type,
    )
    if found is None:
        raise ApiError(404, "not_found", "Screenshot not found.")
    return found

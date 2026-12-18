"""WhatsApp contact resolution — Phase 17 Step 3.

- Contact resolution (تحديد جهة الاتصال): deciding, for one
  notification, WHICH phone number the WhatsApp message goes to.
  There is exactly one resolver (``resolve_whatsapp_contact``) and
  every send goes through it — no code path may pick a number on
  its own.
- E.164: the international phone format WhatsApp requires, e.g.
  ``+201012345678`` (``+`` + country code ``20`` for Egypt + the
  10-digit mobile number). Egyptian mobiles start 010/011/012/015.
- Opt-in (موافقة مسبقة): a parent must explicitly agree to WhatsApp
  messages before anything is sent — checked by the delivery job
  against the person (or the recorded consent) that OWNS the
  resolved number, never against someone else.

Resolution policy (in order — first usable number wins):

1. **The recipient parent's own account phone** — when the
   notification's recipient is a parent linked to this student
   (``guardian_links``), use that parent's ``users.phone``.
2. **A linked guardian's phone** — when the recipient is the
   STUDENT's own account (the student has no parent-facing phone of
   their own, and the templates are written to the parent), use a
   linked guardian's ``users.phone``. Exactly ONE distinct usable
   number must exist: two guardians with different numbers is
   AMBIGUOUS and the message is rejected, never guessed.
3. **The student's ``parent_phone``** — the parent number recorded
   at enrollment on the student row. Used only when no account
   phone above is usable. Consent for this bare number is recorded
   on the student row itself
   (``students.parent_whatsapp_opted_in`` — set by org staff when
   the parent consents in person / at the center, because there is
   no parent account that could opt in through the app).

What this fixes (the Phase E audit finding): Phase E sent to the
recipient user's ``users.phone`` ONLY and never looked at
``students.parent_phone``. A parent who never created a login
account — the common case, the teacher records the number at
enrollment — could never receive WhatsApp, even though the number
was on file; and a notification addressed to the student's own
account was sent to the STUDENT's phone, although the templates
are written to the parent ("أهلاً {parent_name}..."). Both are
fixed by this resolver: ``parent_phone`` is now a real fallback,
and a student account's own phone is never used for WhatsApp.

Rules the resolver enforces:
- Every number is normalized to E.164 and validated before use;
  an invalid number is skipped as if it did not exist (the error
  names the source), never sent to as typed.
- A number that cannot be resolved, or is ambiguous, is REJECTED
  with a clear ``ContactResolutionError`` — the delivery job
  records it as ``skipped`` with that reason. Nothing is guessed.
- The resolver only resolves the NUMBER. Opt-in is checked
  separately by the caller, against the owner the resolver names.
"""

import re
import uuid
from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import GuardianLink, Notification, Student, StudentLink

# Egyptian mobile prefixes after the +20 country code: 010 / 011 /
# 012 / 015, then 8 more digits (10 digits after +20 in total).
_EGYPTIAN_MOBILE = re.compile(r"^\+20(10|11|12|15)\d{8}$")
# Generic E.164 (international format): "+" + 8..15 digits.
_GENERIC_E164 = re.compile(r"^\+\d{8,15}$")


class ContactResolutionError(Exception):
    """No usable, unambiguous phone number could be resolved for
    this notification. The message must NOT be sent."""


@dataclass(frozen=True)
class ResolvedContact:
    """One resolved WhatsApp destination."""

    # E.164 phone, e.g. "+201012345678".
    phone: str
    # Where the number came from: "parent_account" (the recipient
    # parent's own users.phone), "guardian_account" (a linked
    # guardian's users.phone), or "parent_phone" (students.
    # parent_phone — the number recorded at enrollment).
    source: str
    # The user whose NotificationPreference governs opt-in for this
    # number — None only for source "parent_phone", where consent
    # lives on the student row instead.
    opt_in_user_id: uuid.UUID | None
    # True only for source "parent_phone": consent is the
    # students.parent_whatsapp_opted_in flag, not a preference row.
    opt_in_via_student_flag: bool = False


def normalize_phone(raw: str | None) -> str | None:
    """Normalize a raw phone number to E.164, or None if it cannot
    be a real, sendable number. Egyptian forms are converted:
    ``01012345678`` / ``010 1234 5678`` -> ``+201012345678``;
    ``201012345678`` / ``00201012345678`` -> ``+201012345678``.
    A number already in international form must be valid E.164;
    an Egyptian one must additionally match the mobile prefixes
    (010/011/012/015) — a landline (02...) or a short number is
    rejected, because WhatsApp messages go to mobiles."""
    if raw is None:
        return None
    # Arabic-Indic / Eastern Arabic digits typed on Arabic keyboards.
    raw = raw.translate(str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹", "01234567890123456789"))
    cleaned = re.sub(r"[\s\-().]", "", raw.strip())
    if not cleaned:
        return None
    if cleaned.startswith("00"):
        cleaned = "+" + cleaned[2:]
    elif cleaned.startswith("20") and len(cleaned) == 12:
        # Bare country code without "+": 2010... -> +2010...
        cleaned = "+" + cleaned
    elif cleaned.startswith("01") and len(cleaned) == 11:
        # Egyptian local mobile: 01... -> +20 + the 10 digits.
        cleaned = "+20" + cleaned[1:]
    if not cleaned.startswith("+"):
        return None
    if cleaned.startswith("+20"):
        return cleaned if _EGYPTIAN_MOBILE.match(cleaned) else None
    return cleaned if _GENERIC_E164.match(cleaned) else None


async def resolve_whatsapp_contact(
    session: AsyncSession,
    notification: Notification,
    student: Student,
) -> ResolvedContact:
    """Resolve the WhatsApp number for one notification (see the
    module docstring for the policy). Raises
    ``ContactResolutionError`` when no usable number exists or the
    choice is ambiguous — the caller records that as ``skipped``
    and sends nothing."""
    from app.models import User  # local import: avoids a cycle

    org_id = notification.organization_id
    recipient_id = notification.user_id

    # Is the recipient a parent linked to this student? A student
    # user linked to this student? (A user could in theory hold
    # both links; the parent link wins — the message is for a parent.)
    is_parent = (
        await session.execute(
            select(GuardianLink.id).where(
                GuardianLink.organization_id == org_id,
                GuardianLink.student_id == student.id,
                GuardianLink.parent_user_id == recipient_id,
            )
        )
    ).scalar_one_or_none() is not None
    is_student_user = (
        await session.execute(
            select(StudentLink.id).where(
                StudentLink.organization_id == org_id,
                StudentLink.student_id == student.id,
                StudentLink.user_id == recipient_id,
            )
        )
    ).scalar_one_or_none() is not None

    # 1) The recipient parent's own account phone.
    if is_parent:
        recipient = (
            await session.execute(
                select(User).where(User.id == recipient_id)
            )
        ).scalars().first()
        phone = normalize_phone(recipient.phone if recipient else None)
        if phone is not None:
            return ResolvedContact(
                phone=phone,
                source="parent_account",
                opt_in_user_id=recipient_id,
            )
        # The parent account has no usable phone — fall through to
        # the enrollment number (step 3). Another guardian's phone
        # is NOT used here: that guardian gets their own
        # notification row, and sending this row to them would
        # deliver the same message twice.

    # 2) A linked guardian's phone — only for the student's own
    # notification row (the student's own phone is never used:
    # the templates are written to the parent).
    if is_student_user and not is_parent:
        guardian_ids = (
            await session.execute(
                select(GuardianLink.parent_user_id)
                .where(
                    GuardianLink.organization_id == org_id,
                    GuardianLink.student_id == student.id,
                )
                .order_by(GuardianLink.created_at, GuardianLink.id)
            )
        ).scalars().all()
        found: dict[str, uuid.UUID] = {}
        for gid in guardian_ids:
            guardian = (
                await session.execute(
                    select(User).where(User.id == gid)
                )
            ).scalars().first()
            phone = normalize_phone(guardian.phone if guardian else None)
            if phone is not None:
                found.setdefault(phone, gid)
        if len(found) == 1:
            phone, owner_id = next(iter(found.items()))
            return ResolvedContact(
                phone=phone,
                source="guardian_account",
                opt_in_user_id=owner_id,
            )
        if len(found) > 1:
            raise ContactResolutionError(
                "ambiguous parent contact: the student has "
                f"{len(found)} linked guardians with different phone "
                "numbers and no single number can be chosen — "
                "resolve the numbers on the student record first"
            )

    # 3) The parent phone recorded at enrollment.
    phone = normalize_phone(student.parent_phone)
    if phone is not None:
        return ResolvedContact(
            phone=phone,
            source="parent_phone",
            opt_in_user_id=None,
            opt_in_via_student_flag=True,
        )

    if is_parent:
        raise ContactResolutionError(
            "no usable phone number found for this notification: "
            "the parent account has no valid phone and the student "
            "record has no valid parent_phone"
        )
    raise ContactResolutionError(
        "no usable phone number found for this notification: "
        "no linked guardian has a valid phone and the student "
        "record has no valid parent_phone"
    )

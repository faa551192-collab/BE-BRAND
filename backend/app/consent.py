"""Parent/guardian consent for minor students (launch blocker).

Students are ~12-15 years old, so a parent/guardian — not the
student — agrees to the student's data being held and used. This
module owns:

- the CURRENT consent text + version (one place; bumping the
  version makes every older grant read 'outdated' until the
  guardian agrees again — an old agreement is never silently
  re-purposed for new text);
- recording a grant from the three capture points: the public
  invite registration, the parent's own account, and staff
  recording an in-person/paper agreement at the center;
- withdrawal (history kept, WhatsApp opt-in switched off);
- per-student status: granted / outdated / withdrawn / missing.

HONEST LIMITS (owner decisions, flagged in the launch report):
- The text below is plain-language product copy, NOT legal advice;
  the owner should have it reviewed before real launch.
- Withdrawal stops WhatsApp messages and marks the record; it does
  NOT auto-delete the student's history or lock the student out —
  what happens next (pause lessons? delete data?) is an owner
  policy decision, so the center is notified via the audit log and
  the status the staff see, and a human follows up.
- Invite-flow consent is self-declared by whoever holds the invite
  link (name + phone typed in). There is no OTP proof the phone
  belongs to the guardian until WhatsApp Business OTP (step 7);
  the parent-account grant is the stronger proof.
"""

import uuid
from datetime import UTC, datetime

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.audit import log_audit
from app.contacts import normalize_phone
from app.errors import ApiError
from app.models import GuardianConsent, GuardianLink, Student, User
from app.tenancy import load_org_row, require_org_role

CONSENT_VERSION = "2026-12-14-v2"

CONSENT_TEXT_AR = (
    "أنا ولي أمر الطالب، وأوافق على أن يحتفظ المدرس/السنتر ببيانات "
    "ابني أو بنتي (الاسم، ورقم الموبايل، والحضور والغياب، والدرجات، "
    "والواجبات، والمصروفات) واستخدامها لتنظيم الحصص ومتابعة المستوى "
    "والتواصل معي بخصوص الطالب. البيانات دي بيشوفها المدرس وفريق "
    "السنتر المسؤول عن الطالب بس، ومش بتتباع ولا بتتشارك مع أي جهة "
    "تسويقية. رسائل واتساب الخاصة بالطالب (غياب، مصروفات، نتائج، "
    "تذكير بالمذاكرة والحصص) بتتفعّل من المدرس/السنتر بناءً على "
    "موافقتي المسجلة وقت التسجيل، والطالب نفسه ما يقدرش يوقفها. "
    "لو عايز أوقف رسائل واتساب أطلب ده من المدرس أو إدارة السنتر "
    "وهما يسجلوا طلبي ويوقفوها. أقدر أسحب موافقتي على البيانات في "
    "أي وقت من حسابي أو بالتواصل مع السنتر، وساعتها هيتوقف إرسال "
    "رسائل واتساب، والسنتر هيتواصل معايا "
    "لترتيب وضع الطالب. سحب الموافقة مش بيحذف السجلات القديمة "
    "تلقائيًا، وأقدر أطلب حذفها من السنتر."
)

CONSENT_TEXT_EN = (
    "I am the student's parent/guardian and I agree that the "
    "teacher/center may keep my child's data (name, mobile number, "
    "attendance, grades, homework and fees) and use it to organize "
    "lessons, follow progress and contact me about the student. "
    "Only the teacher and the center staff responsible for the "
    "student can see this data; it is never sold or shared with "
    "marketers. WhatsApp messages about the student (absence, "
    "fees, results, study/class reminders) are activated by the "
    "teacher/center from my consent recorded at enrollment, and "
    "the student cannot switch them off. To stop WhatsApp "
    "messages I ask the teacher or center staff, who record my "
    "request and stop them. I can withdraw this data consent at "
    "any time from my account or by contacting the center; "
    "WhatsApp messages then stop and the center will contact me "
    "to arrange the student's "
    "situation. Withdrawal does not automatically delete past "
    "records; I can ask the center to delete them."
)

STAFF_ROLES = ("ORGANIZATION_OWNER", "ADMIN", "TEACHER")
STAFF_WITHDRAW_ROLES = ("ORGANIZATION_OWNER", "ADMIN")


def current_consent_payload() -> dict:
    return {
        "version": CONSENT_VERSION,
        "text_ar": CONSENT_TEXT_AR,
        "text_en": CONSENT_TEXT_EN,
    }


def validate_grant_inputs(
    *,
    guardian_name: str | None,
    guardian_phone: str | None,
    consent_version: str | None,
    consent_accepted: bool,
) -> tuple[str, str]:
    """Shared gate for every capture point. Returns (name, phone)
    cleaned. 422 with a specific message per failure — the invite
    page shows it verbatim (translated client-side by code)."""
    if not consent_accepted:
        raise ApiError(
            422, "consent_required",
            "Guardian consent is required to register a student.",
        )
    if consent_version != CONSENT_VERSION:
        raise ApiError(
            422, "consent_version_stale",
            "The consent text has changed. Please review the "
            "current text and agree again.",
        )
    name = (guardian_name or "").strip()
    if len(name) < 2:
        raise ApiError(
            422, "validation_error",
            "Guardian name is required.",
        )
    phone = (guardian_phone or "").strip()
    if normalize_phone(phone) is None:
        raise ApiError(
            422, "validation_error",
            "A valid guardian mobile number is required.",
        )
    return name, phone


def consent_out(row: GuardianConsent) -> dict:
    return {
        "id": row.id,
        "organization_id": row.organization_id,
        "student_id": row.student_id,
        "parent_user_id": row.parent_user_id,
        "guardian_name": row.guardian_name,
        "guardian_phone": row.guardian_phone,
        "relationship": row.relationship,
        "consent_version": row.consent_version,
        "whatsapp_opt_in": row.whatsapp_opt_in,
        "source": row.source,
        "status": (
            "withdrawn" if row.withdrawn_at is not None
            else "granted" if row.consent_version == CONSENT_VERSION
            else "outdated"
        ),
        "granted_at": row.granted_at,
        "withdrawn_at": row.withdrawn_at,
        "created_at": row.created_at,
    }


def status_of(rows: list[GuardianConsent]) -> str:
    """One status per student from their grant history."""
    active = [r for r in rows if r.withdrawn_at is None]
    if any(r.consent_version == CONSENT_VERSION for r in active):
        return "granted"
    if active:
        return "outdated"
    if rows:
        return "withdrawn"
    return "missing"


async def _rows_for_student(
    session: AsyncSession,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> list[GuardianConsent]:
    return list(
        (
            await session.execute(
                select(GuardianConsent)
                .where(
                    GuardianConsent.organization_id == organization_id,
                    GuardianConsent.student_id == student_id,
                )
                .order_by(GuardianConsent.created_at.desc())
            )
        ).scalars().all()
    )


async def record_grant(
    session: AsyncSession,
    *,
    organization_id: uuid.UUID,
    student: Student,
    guardian_name: str,
    guardian_phone: str,
    relationship: str | None,
    whatsapp_opt_in: bool,
    source: str,
    parent_user_id: uuid.UUID | None = None,
    recorded_by: uuid.UUID | None = None,
) -> GuardianConsent:
    """Insert one grant row + audit. Flushes only — the caller
    commits, so the invite flow records consent in the SAME
    transaction as the enrollment (no enrolled-without-consent
    window, no consent-without-student orphan).

    The WhatsApp opt-in rides on the student row flag the messaging
    layer already checks (parent_whatsapp_opted_in): an explicit
    opt-in here turns it on for this guardian's number; leaving it
    unchecked never turns an existing opt-in off (that is what
    withdrawal is for)."""
    row = GuardianConsent(
        organization_id=organization_id,
        student_id=student.id,
        parent_user_id=parent_user_id,
        guardian_name=guardian_name,
        guardian_phone=guardian_phone,
        relationship=(relationship or "").strip() or None,
        consent_version=CONSENT_VERSION,
        whatsapp_opt_in=whatsapp_opt_in,
        source=source,
        recorded_by=recorded_by,
    )
    session.add(row)
    if whatsapp_opt_in:
        if normalize_phone(student.parent_phone) == normalize_phone(
            guardian_phone
        ) or not student.parent_phone:
            student.parent_phone = student.parent_phone or guardian_phone
            student.parent_whatsapp_opted_in = True
    await session.flush()
    await log_audit(
        session,
        action="consent.granted",
        actor_user_id=parent_user_id or recorded_by,
        organization_id=organization_id,
        target_type="student",
        target_id=student.id,
        details={
            "consent_id": str(row.id),
            "version": CONSENT_VERSION,
            "source": source,
            "whatsapp_opt_in": whatsapp_opt_in,
        },
    )
    return row


async def _apply_withdrawal(
    session: AsyncSession,
    *,
    row: GuardianConsent,
    student: Student,
    withdrawn_by: uuid.UUID | None,
) -> None:
    row.withdrawn_at = datetime.now(UTC)
    row.withdrawn_by = withdrawn_by
    # WhatsApp stops: if the student's parent number is this
    # guardian's, the messaging flag goes off with the consent.
    if normalize_phone(student.parent_phone) == normalize_phone(
        row.guardian_phone
    ):
        student.parent_whatsapp_opted_in = False
    await log_audit(
        session,
        action="consent.withdrawn",
        actor_user_id=withdrawn_by,
        organization_id=row.organization_id,
        target_type="student",
        target_id=student.id,
        details={"consent_id": str(row.id), "version": row.consent_version},
    )


# --- parent account ----------------------------------------------------------

async def _parent_children(
    session: AsyncSession, user: User, organization_id: uuid.UUID
) -> list[Student]:
    await require_org_role(
        session, user=user, organization_id=organization_id,
        roles=("PARENT",),
    )
    ids = (
        await session.execute(
            select(GuardianLink.student_id).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.parent_user_id == user.id,
            )
        )
    ).scalars().all()
    if not ids:
        return []
    return list(
        (
            await session.execute(
                select(Student).where(
                    Student.organization_id == organization_id,
                    Student.id.in_(ids),
                    Student.deleted_at.is_(None),
                ).order_by(Student.full_name)
            )
        ).scalars().all()
    )


async def parent_consents(
    session: AsyncSession, *, user: User, organization_id: uuid.UUID
) -> dict:
    children = await _parent_children(session, user, organization_id)
    out = []
    for child in children:
        rows = await _rows_for_student(session, organization_id, child.id)
        latest_active = next(
            (r for r in rows if r.withdrawn_at is None), None
        )
        out.append({
            "student_id": child.id,
            "student_name": child.full_name,
            "status": status_of(rows),
            "consent": consent_out(latest_active) if latest_active else None,
        })
    return {"consent": current_consent_payload(), "children": out}


async def grant_by_parent(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    guardian_phone: str | None,
    relationship: str | None,
    consent_version: str | None,
    consent_accepted: bool,
    whatsapp_opt_in: bool,
) -> dict:
    children = await _parent_children(session, user, organization_id)
    student = next((c for c in children if c.id == student_id), None)
    if student is None:
        # Generic 403: a parent learns nothing about other students.
        raise ApiError(
            403, "forbidden",
            "You do not have permission for this student.",
        )
    name, phone = validate_grant_inputs(
        guardian_name=user.full_name,
        guardian_phone=guardian_phone,
        consent_version=consent_version,
        consent_accepted=consent_accepted,
    )
    row = await record_grant(
        session,
        organization_id=organization_id,
        student=student,
        guardian_name=name,
        guardian_phone=phone,
        relationship=relationship,
        whatsapp_opt_in=whatsapp_opt_in,
        source="parent_account",
        parent_user_id=user.id,
    )
    await session.commit()
    await session.refresh(row)
    return consent_out(row)


async def withdraw_by_parent(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    consent_id: uuid.UUID,
) -> dict:
    children = await _parent_children(session, user, organization_id)
    row = await load_org_row(
        session, GuardianConsent, consent_id, organization_id
    )
    student = next((c for c in children if c.id == row.student_id), None)
    if student is None:
        raise ApiError(
            403, "forbidden",
            "You do not have permission for this student.",
        )
    if row.withdrawn_at is not None:
        raise ApiError(409, "conflict", "Consent is already withdrawn.")
    await _apply_withdrawal(
        session, row=row, student=student, withdrawn_by=user.id
    )
    await session.commit()
    await session.refresh(row)
    return consent_out(row)


# --- staff -------------------------------------------------------------------

async def staff_list(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
) -> dict:
    await require_org_role(
        session, user=user, organization_id=organization_id,
        roles=STAFF_ROLES,
    )
    student = await load_org_row(
        session, Student, student_id, organization_id
    )
    rows = await _rows_for_student(session, organization_id, student.id)
    return {
        "consent": current_consent_payload(),
        "student_id": student.id,
        "student_name": student.full_name,
        "status": status_of(rows),
        "history": [consent_out(r) for r in rows],
    }


async def staff_record(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    guardian_name: str | None,
    guardian_phone: str | None,
    relationship: str | None,
    consent_version: str | None,
    attested: bool,
    whatsapp_opt_in: bool,
) -> dict:
    """Staff recording an in-person/paper agreement. ``attested``
    is the staff member stating the guardian agreed to the current
    text in front of them — without it nothing is recorded."""
    await require_org_role(
        session, user=user, organization_id=organization_id,
        roles=STAFF_ROLES,
    )
    student = await load_org_row(
        session, Student, student_id, organization_id
    )
    name, phone = validate_grant_inputs(
        guardian_name=guardian_name,
        guardian_phone=guardian_phone,
        consent_version=consent_version,
        consent_accepted=attested,
    )
    row = await record_grant(
        session,
        organization_id=organization_id,
        student=student,
        guardian_name=name,
        guardian_phone=phone,
        relationship=relationship,
        whatsapp_opt_in=whatsapp_opt_in,
        source="staff_recorded",
        recorded_by=user.id,
    )
    await session.commit()
    await session.refresh(row)
    return consent_out(row)


async def staff_withdraw(
    session: AsyncSession,
    *,
    user: User,
    organization_id: uuid.UUID,
    student_id: uuid.UUID,
    consent_id: uuid.UUID,
) -> dict:
    """Owner/admin recording a guardian's withdrawal request made
    to the center (phone/in person)."""
    await require_org_role(
        session, user=user, organization_id=organization_id,
        roles=STAFF_WITHDRAW_ROLES,
    )
    student = await load_org_row(
        session, Student, student_id, organization_id
    )
    row = await load_org_row(
        session, GuardianConsent, consent_id, organization_id
    )
    if row.student_id != student.id:
        raise ApiError(404, "not_found", "Resource not found.")
    if row.withdrawn_at is not None:
        raise ApiError(409, "conflict", "Consent is already withdrawn.")
    await _apply_withdrawal(
        session, row=row, student=student, withdrawn_by=user.id
    )
    await session.commit()
    await session.refresh(row)
    return consent_out(row)

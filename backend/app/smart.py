"""Phase 23A smart features (roadmap step 4, plan §22): calendar,
daily digest, Web Push subscriptions, substitute delegations,
voice-note feedback, in-app support (user side).

Kept out of core.py (surgical): core only gains delegation-aware
teacher group ids + exam-mode deadline checks.
"""

import calendar as _cal
import json
import logging
from datetime import UTC, date, datetime, time, timedelta

from sqlalchemy import func, or_, select

from app.audit import log_audit
from app.config import settings
from app.errors import ApiError
from app.models import (
    Exam,
    ExamResult,
    Fee,
    Group,
    GroupEnrollment,
    GroupSchedule,
    GuardianLink,
    Homework,
    HomeworkSubmission,
    OrganizationMembership,
    PushSubscription,
    SpeakingSubmission,
    SpeakingTask,
    Student,
    StudentLink,
    SubstituteDelegation,
    SupportTicket,
    User,
    VoiceFeedback,
)
from app.tenancy import load_org_row, require_org_member, scoped_select

_log = logging.getLogger("bebrand.smart")
MANAGE = {"ORGANIZATION_OWNER", "ADMIN"}
VOICE_MAX_BYTES = 2 * 1024 * 1024  # strict cap: audio lives in DB
VOICE_MIMES = {"audio/webm", "audio/ogg", "audio/mpeg", "audio/mp4", "audio/wav", "audio/x-m4a"}


def _forbidden(msg="You do not have permission for this organization."):
    return ApiError(403, "forbidden", msg)


async def active_delegated_group_ids(session, organization_id, user_id, now=None):
    now = now or datetime.now(UTC)
    rows = (await session.execute(
        select(SubstituteDelegation.group_id).where(
            SubstituteDelegation.organization_id == organization_id,
            SubstituteDelegation.substitute_user_id == user_id,
            SubstituteDelegation.revoked_at.is_(None),
            SubstituteDelegation.starts_at <= now,
            SubstituteDelegation.ends_at > now,
        )
    )).scalars().all()
    return set(rows)


async def _visible_groups(session, *, user, organization_id, role):
    """(group_ids or None=all, student_ids or None=all) for caller."""
    if role in MANAGE or role == "ASSISTANT":
        return None, None
    if role == "TEACHER":
        own = set((await session.execute(select(Group.id).where(
            Group.organization_id == organization_id,
            Group.teacher_user_id == user.id, Group.deleted_at.is_(None)))).scalars().all())
        return own | await active_delegated_group_ids(session, organization_id, user.id), None
    if role in ("STUDENT", "PARENT"):
        if role == "STUDENT":
            student_ids = set((await session.execute(select(StudentLink.student_id).where(
                StudentLink.organization_id == organization_id,
                StudentLink.user_id == user.id))).scalars().all())
        else:
            student_ids = set((await session.execute(select(GuardianLink.student_id).where(
                GuardianLink.organization_id == organization_id,
                GuardianLink.parent_user_id == user.id))).scalars().all())
        if not student_ids:
            return set(), set()
        gids = set((await session.execute(select(GroupEnrollment.group_id).where(
            GroupEnrollment.organization_id == organization_id,
            GroupEnrollment.student_id.in_(student_ids),
            GroupEnrollment.ended_at.is_(None)))).scalars().all())
        return gids, student_ids
    raise _forbidden()


async def calendar_events(session, *, user, organization_id, year, month):
    membership = await require_org_member(session, user.id, organization_id)
    if not (1 <= month <= 12 and 2000 <= year <= 2100):
        raise ApiError(422, "validation_error", "Invalid year/month.")
    first = date(year, month, 1)
    last = date(year, month, _cal.monthrange(year, month)[1])
    group_ids, student_ids = await _visible_groups(
        session, user=user, organization_id=organization_id, role=membership.role)
    events = []

    def group_ok(gid):
        return group_ids is None or gid is None or gid in group_ids

    # Mono identity: timeline cards need end_time + counts without
    # extra requests. Counts are batch queries (one per kind), and
    # times that are not stored (exam/homework have a date only)
    # travel as None — never invented.
    # Smoothness: when the caller sees only some groups (teacher /
    # student / parent), scope every load to those groups in SQL —
    # never load the whole org and filter in Python.
    enrolled_stmt = (
        select(GroupEnrollment.group_id, func.count())
        .join(Student, Student.id == GroupEnrollment.student_id)
        .where(
            GroupEnrollment.organization_id == organization_id,
            GroupEnrollment.ended_at.is_(None),
            Student.deleted_at.is_(None),
            Student.archived_at.is_(None),
        )
        .group_by(GroupEnrollment.group_id)
    )
    if group_ids is not None:
        enrolled_stmt = enrolled_stmt.where(
            GroupEnrollment.group_id.in_(group_ids)
            if group_ids else GroupEnrollment.group_id.is_(None)
        )
    enrolled_counts = {
        group_id: int(count)
        for group_id, count in (await session.execute(enrolled_stmt)).all()
    }

    def _time(value):
        return value.strftime("%H:%M") if value is not None else None

    # Sessions: expand weekly schedules over the month.
    sched_stmt = scoped_select(GroupSchedule, organization_id)
    names_stmt = select(Group.id, Group.name).where(
        Group.organization_id == organization_id,
        Group.deleted_at.is_(None),
    )
    if group_ids is not None:
        scope = (
            GroupSchedule.group_id.in_(group_ids)
            if group_ids else GroupSchedule.group_id.is_(None)
        )
        sched_stmt = sched_stmt.where(scope)
        names_stmt = names_stmt.where(
            Group.id.in_(group_ids) if group_ids else Group.id.is_(None)
        )
    sched = (await session.execute(sched_stmt)).scalars().all()
    names = {
        group_id: name
        for group_id, name in (await session.execute(names_stmt)).all()
    }
    for s in sched:
        if not group_ok(s.group_id):
            continue
        d = first
        while d <= last:
            if (d.weekday() + 1) % 7 == s.weekday:  # JS getDay: 0=Sun
                events.append({"type": "session", "date": d.isoformat(),
                               "title": names.get(s.group_id, ""),
                               "group_id": str(s.group_id),
                               "group_name": names.get(s.group_id, ""),
                               "start_time": _time(s.start_time),
                               "end_time": _time(s.end_time),
                               "student_count": enrolled_counts.get(s.group_id, 0)})
            d += timedelta(days=1)
    exam_stmt = scoped_select(Exam, organization_id).where(
        Exam.exam_date >= first, Exam.exam_date <= last)
    if group_ids is not None:
        exam_stmt = exam_stmt.where(
            or_(Exam.group_id.is_(None), Exam.group_id.in_(group_ids))
            if group_ids else Exam.group_id.is_(None)
        )
    exams = (await session.execute(exam_stmt)).scalars().all()
    results_counts: dict = {}
    if exams:
        results_counts = {
            exam_id: int(count)
            for exam_id, count in (await session.execute(
                select(ExamResult.exam_id, func.count())
                .where(
                    ExamResult.organization_id == organization_id,
                    ExamResult.exam_id.in_([e.id for e in exams]),
                )
                .group_by(ExamResult.exam_id)
            )).all()
        }
    for e in exams:
        events.append({"type": "exam", "date": e.exam_date.isoformat(), "title": e.title,
                       "group_id": str(e.group_id) if e.group_id else None,
                       "group_name": names.get(e.group_id) if e.group_id else None,
                       "id": str(e.id),
                       "start_time": None, "end_time": None,
                       "duration_minutes": e.time_limit_minutes,
                       "student_count": (
                           enrolled_counts.get(e.group_id, 0)
                           if e.group_id else None),
                       "results_count": results_counts.get(e.id, 0)})
    homework_stmt = scoped_select(Homework, organization_id).where(
        Homework.due_date >= first, Homework.due_date <= last)
    if group_ids is not None:
        homework_stmt = homework_stmt.where(
            Homework.group_id.in_(group_ids)
            if group_ids else Homework.group_id.is_(None)
        )
    homeworks = (await session.execute(homework_stmt)).scalars().all()
    submission_counts: dict = {}
    graded_counts: dict = {}
    if homeworks:
        for homework_id, status, count in (await session.execute(
            select(HomeworkSubmission.homework_id,
                   HomeworkSubmission.status, func.count())
            .where(
                HomeworkSubmission.organization_id == organization_id,
                HomeworkSubmission.homework_id.in_([h.id for h in homeworks]),
                HomeworkSubmission.status.in_(("submitted", "graded")),
            )
            .group_by(HomeworkSubmission.homework_id,
                      HomeworkSubmission.status)
        )).all():
            submission_counts[homework_id] = (
                submission_counts.get(homework_id, 0) + int(count))
            if status == "graded":
                graded_counts[homework_id] = int(count)
    for h in homeworks:
        events.append({"type": "homework", "date": h.due_date.isoformat(), "title": h.title,
                       "group_id": str(h.group_id),
                       "group_name": names.get(h.group_id),
                       "id": str(h.id),
                       "start_time": None, "end_time": None,
                       "student_count": enrolled_counts.get(h.group_id, 0),
                       "submissions_count": submission_counts.get(h.id, 0),
                       "graded_count": graded_counts.get(h.id, 0)})
    # Fees (Dec 12 payment privacy): supervision sees fee DUE
    # events (status) with amount_piasters=None; only the owner
    # and a student/parent on their own fees see the amount. A
    # teacher's fee events are scoped to their own students.
    show_amounts = membership.role in (
        "ORGANIZATION_OWNER", "STUDENT", "PARENT",
    )
    fee_stmt = scoped_select(Fee, organization_id).where(
        Fee.due_date >= first, Fee.due_date <= last, Fee.status != "paid")
    if membership.role == "TEACHER":
        own_students = set((await session.execute(
            select(GroupEnrollment.student_id).where(
                GroupEnrollment.organization_id == organization_id,
                GroupEnrollment.group_id.in_(group_ids or set()),
                GroupEnrollment.ended_at.is_(None)))).scalars().all())
        fee_stmt = fee_stmt.where(Fee.student_id.in_(own_students)) \
            if own_students else None
    if student_ids is not None:
        if not student_ids:
            fee_stmt = None
        else:
            fee_stmt = fee_stmt.where(Fee.student_id.in_(student_ids))
    if fee_stmt is not None:
        fees = (await session.execute(fee_stmt)).scalars().all()
        student_names = {}
        if fees:
            student_names = {
                student_id: full_name
                for student_id, full_name in (await session.execute(
                    select(Student.id, Student.full_name).where(
                        Student.organization_id == organization_id,
                        Student.id.in_({f.student_id for f in fees}),
                    )
                )).all()
            }
        for f in fees:
            events.append({"type": "fee", "date": f.due_date.isoformat(),
                           "title": f.description or "Fee due",
                           "amount_piasters": f.amount if show_amounts else None,
                           "student_id": str(f.student_id),
                           "student_name": student_names.get(f.student_id),
                           "status": f.status,
                           "start_time": None, "end_time": None,
                           "id": str(f.id)})
    events.sort(key=lambda x: (x["date"], x.get("start_time") or "", x["type"]))
    return {"year": year, "month": month, "events": events}


async def today_digest(session, *, user, organization_id, today=None):
    membership = await require_org_member(session, user.id, organization_id)
    if membership.role in ("STUDENT", "PARENT"):
        raise _forbidden("Daily digest is for staff.")
    today = today or date.today()
    group_ids, _ = await _visible_groups(
        session, user=user, organization_id=organization_id, role=membership.role)
    weekday = (today.weekday() + 1) % 7
    sched = (await session.execute(scoped_select(GroupSchedule, organization_id).where(
        GroupSchedule.weekday == weekday))).scalars().all()
    sessions = [s for s in sched if group_ids is None or s.group_id in group_ids]
    names = {g.id: g.name for g in (await session.execute(
        scoped_select(Group, organization_id))).scalars().all()}
    hw_stmt = scoped_select(Homework, organization_id).where(Homework.due_date == today)
    exams_stmt = scoped_select(Exam, organization_id).where(Exam.exam_date == today)
    fees_stmt = scoped_select(Fee, organization_id).where(
        Fee.due_date <= today, Fee.status != "paid")
    if group_ids is not None:
        hw_stmt = hw_stmt.where(Homework.group_id.in_(group_ids)) if group_ids else hw_stmt.where(False)
        exams_stmt = exams_stmt.where((Exam.group_id.is_(None)) | (Exam.group_id.in_(group_ids)))
    homework = (await session.execute(hw_stmt)).scalars().all()
    exams = (await session.execute(exams_stmt)).scalars().all()
    # Ungraded homework submissions waiting for the teacher.
    ungraded_stmt = select(func.count()).select_from(HomeworkSubmission).where(
        HomeworkSubmission.organization_id == organization_id,
        HomeworkSubmission.status == "submitted")
    if group_ids is not None:
        ungraded_stmt = ungraded_stmt.join(
            Homework, Homework.id == HomeworkSubmission.homework_id).where(
            Homework.group_id.in_(group_ids)) if group_ids else ungraded_stmt.where(False)
    ungraded = (await session.execute(ungraded_stmt)).scalar_one()
    # C1 (Wave 1 closure): overdue-fee counts are financial data —
    # owner only, never admin/assistant/teacher.
    overdue_fees = (await session.execute(
        select(func.count()).select_from(fees_stmt.subquery()))).scalar_one() \
        if membership.role == "ORGANIZATION_OWNER" else 0
    items = []
    for s in sorted(sessions, key=lambda x: x.start_time or time.min):
        items.append({"kind": "session", "title": names.get(s.group_id, ""),
                      "time": s.start_time.isoformat() if s.start_time else None})
    items += [{"kind": "exam", "title": e.title} for e in exams]
    items += [{"kind": "homework_due", "title": h.title} for h in homework]
    if ungraded:
        items.append({"kind": "ungraded", "count": int(ungraded)})
    if overdue_fees:
        items.append({"kind": "fees_due", "count": int(overdue_fees)})
    return {"date": today.isoformat(), "items": items,
            "counts": {"sessions": len(sessions), "exams": len(exams),
                       "homework_due": len(homework), "ungraded": int(ungraded),
                       "fees_due": int(overdue_fees)}}


# --- push ---------------------------------------------------------------

def _b64url_decoded_len(value: str | None) -> int | None:
    if not value:
        return None
    import base64

    try:
        padded = value.strip() + "=" * (-len(value.strip()) % 4)
        return len(base64.urlsafe_b64decode(padded))
    except Exception:
        return None


def push_enabled() -> bool:
    """True only when VAPID is actually usable (gap-audit fix):
    presence alone used to report enabled=true for garbage keys
    while every send silently failed. Public key must decode to a
    65-byte uncompressed P-256 point (0x04 || X || Y), private key
    to a 32-byte scalar (or be a PEM block), subject a mailto:/https:
    URI as the Web Push spec requires."""
    pub = (settings.vapid_public_key or "").strip()
    priv = (settings.vapid_private_key or "").strip()
    subject = (settings.vapid_subject or "").strip()
    if not (pub and priv and subject):
        return False
    if not (subject.startswith("mailto:") or subject.startswith("https://")):
        return False
    if _b64url_decoded_len(pub) != 65:
        return False
    if priv.startswith("-----BEGIN"):
        return "PRIVATE KEY" in priv
    return _b64url_decoded_len(priv) == 32


async def push_status(session, *, user, organization_id):
    await require_org_member(session, user.id, organization_id)
    return {"enabled": push_enabled(),
            "public_key": settings.vapid_public_key if push_enabled() else None}


async def push_subscribe(session, *, user, organization_id, endpoint, p256dh, auth):
    await require_org_member(session, user.id, organization_id)
    if not endpoint or not p256dh or not auth:
        raise ApiError(422, "validation_error", "endpoint and keys are required.")
    row = (await session.execute(select(PushSubscription).where(
        PushSubscription.endpoint == endpoint))).scalar_one_or_none()
    if row is None:
        row = PushSubscription(organization_id=organization_id, user_id=user.id,
                               endpoint=endpoint, p256dh=p256dh, auth=auth)
        session.add(row)
    else:  # same browser re-subscribing: rebind to caller
        row.organization_id, row.user_id = organization_id, user.id
        row.p256dh, row.auth = p256dh, auth
    await session.commit()
    return {"subscribed": True, "enabled": push_enabled()}


async def push_unsubscribe(session, *, user, organization_id, endpoint):
    await require_org_member(session, user.id, organization_id)
    row = (await session.execute(select(PushSubscription).where(
        PushSubscription.endpoint == endpoint,
        PushSubscription.user_id == user.id))).scalar_one_or_none()
    if row is not None:
        await session.delete(row)
        await session.commit()
    return {"subscribed": False}


async def send_push_to_users(session, *, organization_id, user_ids, title, body):
    """Best-effort Web Push. OFF (no-op, returns 0) without VAPID keys
    or pywebpush — never raises into the domain transaction."""
    if not push_enabled() or not user_ids:
        return 0
    try:
        from pywebpush import WebPushException, webpush
    except ImportError:
        _log.warning("push: pywebpush not installed; skipping")
        return 0
    subs = (await session.execute(select(PushSubscription).where(
        PushSubscription.organization_id == organization_id,
        PushSubscription.user_id.in_(list(user_ids))))).scalars().all()
    sent = 0
    for sub in subs:
        try:
            webpush(subscription_info={"endpoint": sub.endpoint,
                                       "keys": {"p256dh": sub.p256dh, "auth": sub.auth}},
                    data=json.dumps({"title": title, "body": body}),
                    vapid_private_key=settings.vapid_private_key,
                    vapid_claims={"sub": settings.vapid_subject})
            sent += 1
        except WebPushException as exc:  # gone/expired subscription
            if getattr(exc.response, "status_code", None) in (404, 410):
                await session.delete(sub)
            _log.warning("push send failed: %s", exc)
        except Exception:  # noqa: BLE001 - push must never break domain writes
            _log.exception("push send failed")
    return sent


# --- substitute delegations ----------------------------------------------

def _delegation_out(d, group_name=None, sub_name=None):
    now = datetime.now(UTC)
    return {"id": d.id, "organization_id": d.organization_id, "group_id": d.group_id,
            "group_name": group_name, "substitute_user_id": d.substitute_user_id,
            "substitute_name": sub_name, "granted_by": d.granted_by,
            "starts_at": d.starts_at, "ends_at": d.ends_at, "revoked_at": d.revoked_at,
            "active": d.revoked_at is None and d.starts_at <= now < d.ends_at}


async def create_delegation(session, *, user, organization_id, group_id,
                            substitute_user_id, starts_at, ends_at):
    membership = await require_org_member(session, user.id, organization_id)
    group = await load_org_row(session, Group, group_id, organization_id)
    if membership.role not in MANAGE and not (
            membership.role == "TEACHER" and group.teacher_user_id == user.id):
        raise _forbidden("Only the group's teacher or an admin can delegate.")
    sub_membership = (await session.execute(select(OrganizationMembership).where(
        OrganizationMembership.organization_id == organization_id,
        OrganizationMembership.user_id == substitute_user_id))).scalar_one_or_none()
    if sub_membership is None or sub_membership.role not in ("TEACHER", "ASSISTANT"):
        raise ApiError(422, "validation_error",
                       "Substitute must be a teacher/assistant in this organization.")
    if ends_at <= starts_at or ends_at - starts_at > timedelta(days=60):
        raise ApiError(422, "validation_error", "Window must be positive and at most 60 days.")
    row = SubstituteDelegation(organization_id=organization_id, group_id=group_id,
                               substitute_user_id=substitute_user_id, granted_by=user.id,
                               starts_at=starts_at, ends_at=ends_at)
    session.add(row)
    await session.flush()
    await log_audit(session, action="substitute_delegation.granted", actor_user_id=user.id,
                    organization_id=organization_id, target_type="substitute_delegation",
                    target_id=row.id, details={"group_id": str(group_id),
                                               "substitute_user_id": str(substitute_user_id),
                                               "starts_at": starts_at.isoformat(),
                                               "ends_at": ends_at.isoformat()})
    await session.commit()
    await session.refresh(row)
    sub = await session.get(User, substitute_user_id)
    return _delegation_out(row, group.name, sub.full_name if sub else None)


async def list_delegations(session, *, user, organization_id, page=1, per_page=20):
    membership = await require_org_member(session, user.id, organization_id)
    stmt = scoped_select(SubstituteDelegation, organization_id)
    if membership.role not in MANAGE:
        stmt = stmt.where((SubstituteDelegation.substitute_user_id == user.id)
                          | (SubstituteDelegation.granted_by == user.id))
    rows = (await session.execute(stmt.order_by(
        SubstituteDelegation.created_at.desc())
        .offset((page - 1) * per_page).limit(per_page))).scalars().all()
    out = []
    for d in rows:
        g = await session.get(Group, d.group_id)
        u = await session.get(User, d.substitute_user_id)
        out.append(_delegation_out(d, g.name if g else None, u.full_name if u else None))
    return out


async def revoke_delegation(session, *, user, organization_id, delegation_id):
    membership = await require_org_member(session, user.id, organization_id)
    row = await load_org_row(session, SubstituteDelegation, delegation_id, organization_id)
    if membership.role not in MANAGE and row.granted_by != user.id:
        raise _forbidden()
    if row.revoked_at is None:
        row.revoked_at = datetime.now(UTC)
        await log_audit(session, action="substitute_delegation.revoked", actor_user_id=user.id,
                        organization_id=organization_id, target_type="substitute_delegation",
                        target_id=row.id, details={"group_id": str(row.group_id)})
        await session.commit()
        await session.refresh(row)
    return _delegation_out(row)


# --- voice feedback --------------------------------------------------------

async def _voice_target(session, organization_id, homework_submission_id, speaking_submission_id):
    if bool(homework_submission_id) == bool(speaking_submission_id):
        raise ApiError(422, "validation_error", "Give exactly one submission id.")
    if homework_submission_id:
        sub = await load_org_row(session, HomeworkSubmission, homework_submission_id, organization_id)
        hw = await load_org_row(session, Homework, sub.homework_id, organization_id)
        return sub, hw.group_id
    sub = await load_org_row(session, SpeakingSubmission, speaking_submission_id, organization_id)
    task = await load_org_row(session, SpeakingTask, sub.speaking_task_id, organization_id)
    return sub, task.group_id


async def _voice_staff_ok(session, user, organization_id, role, group_id):
    if role in MANAGE:
        return True
    if role == "TEACHER":
        group = await load_org_row(session, Group, group_id, organization_id)
        if group.teacher_user_id == user.id:
            return True
        return group_id in await active_delegated_group_ids(session, organization_id, user.id)
    return False


async def create_voice_feedback(session, *, user, organization_id, homework_submission_id,
                                speaking_submission_id, mime_type, audio: bytes):
    membership = await require_org_member(session, user.id, organization_id)
    sub, group_id = await _voice_target(session, organization_id,
                                        homework_submission_id, speaking_submission_id)
    if not await _voice_staff_ok(session, user, organization_id, membership.role, group_id):
        raise _forbidden("Only the group's teacher or an admin can leave voice feedback.")
    base_mime = (mime_type or "").split(";")[0].strip().lower()
    if base_mime not in VOICE_MIMES:
        raise ApiError(422, "validation_error", f"Audio type must be one of {sorted(VOICE_MIMES)}.")
    # Security gate C: magic bytes — declared audio type alone let
    # HTML bytes be stored and served back on the API origin.
    def _audio_magic_ok(mime, data):
        if mime == "audio/webm":
            return data[:4] == b"\x1a\x45\xdf\xa3"
        if mime == "audio/ogg":
            return data[:4] == b"OggS"
        if mime == "audio/mpeg":
            return data[:3] == b"ID3" or data[:2] in (b"\xff\xfb", b"\xff\xf3", b"\xff\xf2")
        if mime in ("audio/mp4", "audio/x-m4a"):
            return data[4:8] == b"ftyp"
        if mime == "audio/wav":
            return data[:4] == b"RIFF" and data[8:12] == b"WAVE"
        return False

    if audio and not _audio_magic_ok(base_mime, audio):
        raise ApiError(422, "validation_error",
                       "Audio content does not match its declared type.")
    if not audio or len(audio) > VOICE_MAX_BYTES:
        raise ApiError(422, "validation_error",
                       f"Voice note must be 1 byte to {VOICE_MAX_BYTES // (1024*1024)} MB.")
    row = VoiceFeedback(organization_id=organization_id,
                        homework_submission_id=homework_submission_id,
                        speaking_submission_id=speaking_submission_id,
                        student_id=sub.student_id, created_by=user.id,
                        mime_type=base_mime, size_bytes=len(audio), audio=audio)
    session.add(row)
    await session.commit()
    await session.refresh(row)
    return _voice_out(row)


def _voice_out(v):
    return {"id": v.id, "organization_id": v.organization_id,
            "homework_submission_id": v.homework_submission_id,
            "speaking_submission_id": v.speaking_submission_id,
            "student_id": v.student_id, "created_by": v.created_by,
            "mime_type": v.mime_type, "size_bytes": v.size_bytes,
            "created_at": v.created_at}


async def list_voice_feedback(session, *, user, organization_id,
                              homework_submission_id=None, speaking_submission_id=None,
                              page=1, per_page=20):
    membership = await require_org_member(session, user.id, organization_id)
    sub, group_id = await _voice_target(session, organization_id,
                                        homework_submission_id, speaking_submission_id)
    if not await _voice_staff_ok(session, user, organization_id, membership.role, group_id):
        _, student_ids = await _visible_groups(session, user=user,
                                               organization_id=organization_id,
                                               role=membership.role)
        if not student_ids or sub.student_id not in student_ids:
            raise _forbidden()
    stmt = scoped_select(VoiceFeedback, organization_id).where(
        VoiceFeedback.homework_submission_id == homework_submission_id,
        VoiceFeedback.speaking_submission_id == speaking_submission_id)
    rows = (await session.execute(stmt.order_by(VoiceFeedback.created_at.desc())
        .offset((page - 1) * per_page).limit(per_page))).scalars().all()
    return [_voice_out(v) for v in rows]


async def get_voice_audio(session, *, user, organization_id, voice_id):
    membership = await require_org_member(session, user.id, organization_id)
    row = await load_org_row(session, VoiceFeedback, voice_id, organization_id)
    _, group_id = await _voice_target(session, organization_id,
                                      row.homework_submission_id, row.speaking_submission_id)
    if not await _voice_staff_ok(session, user, organization_id, membership.role, group_id):
        _, student_ids = await _visible_groups(session, user=user,
                                               organization_id=organization_id,
                                               role=membership.role)
        if not student_ids or row.student_id not in student_ids:
            raise _forbidden()
    return row


# --- in-app support (user side; inbox is Phase 22A super-admin) -----------

def _ticket_out(t):
    return {"id": t.id, "organization_id": t.organization_id, "subject": t.subject,
            "message": t.message, "reply": t.reply, "status": t.status,
            "created_by": t.created_by, "created_at": t.created_at,
            "replied_at": t.replied_at, "updated_at": t.updated_at}


async def create_support_ticket(session, *, user, organization_id, subject, message):
    await require_org_member(session, user.id, organization_id)
    subject, message = (subject or "").strip(), (message or "").strip()
    if not subject or not message:
        raise ApiError(422, "validation_error", "Subject and message are required.")
    row = SupportTicket(organization_id=organization_id, subject=subject[:200],
                        message=message[:4000], note=message[:4000],
                        status="open", created_by=user.id)
    session.add(row)
    await session.flush()
    await log_audit(session, action="support_ticket.created_by_user", actor_user_id=user.id,
                    organization_id=organization_id, target_type="support_ticket",
                    target_id=row.id, details={"subject": subject[:200]})
    await session.commit()
    await session.refresh(row)
    return _ticket_out(row)


async def list_my_support_tickets(session, *, user, organization_id, page=1, per_page=20):
    await require_org_member(session, user.id, organization_id)
    rows = (await session.execute(scoped_select(SupportTicket, organization_id).where(
        SupportTicket.created_by == user.id).order_by(
        SupportTicket.created_at.desc())
        .offset((page - 1) * per_page).limit(per_page))).scalars().all()
    return [_ticket_out(t) for t in rows]

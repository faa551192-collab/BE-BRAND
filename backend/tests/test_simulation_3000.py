"""Scale simulation: real centre, 3,000 students (owner's father).

Prep1/2/3 x 1,000 students, 60 groups (20/grade across the week),
driven through the real HTTP API on the test DB — same style as
test_simulation_200.py. The org stays on the seeded Starter trial
(50 students / 5 groups / 10 videos caps in the plan row): Dec 13
owner decision — the free trial month is UNLIMITED, so nothing here
lifts plan limits; if trial enforcement regresses this test fails at
group 6 / student 51.

CSV import is capped at MAX_IMPORT_ROWS=500 per file (app/core.py),
so 3,000 students arrive as 6 chunks of 500 — the real onboarding
path for a centre this size. Prints a timings table + rough RSS.
"""
import csv
import io
import resource
import time
import uuid
from datetime import date, timedelta

from tests.helpers import (
    STRONG_PASSWORD,
    auth_headers,
    client,  # noqa: F401
    ffmpeg_available,
    login,
    make_test_video_bytes,
    make_user,
    unique_email,
    _reset_rate_limiter,  # noqa: F401
)

GRADES = ("prep1", "prep2", "prep3")
PER_GRADE = 1000
GROUPS_PER_GRADE = 20  # 50 students/group
IMPORT_CHUNK = 500  # == MAX_IMPORT_ROWS in app/core.py

T = {}


def tick(name, t0):
    T[name] = round(time.perf_counter() - t0, 2)


def rss_mb():
    # ru_maxrss is KiB on Linux.
    return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024)


async def test_simulation_3000(client, session):
    t_all = time.perf_counter()
    rss_start = rss_mb()
    sa = await make_user(session, email=unique_email("sa"), is_super_admin=True)
    sa_t = await login(client, sa.email)
    owner_email = unique_email("father")
    r = await client.post(
        "/api/v1/organizations",
        json={
            "name": "محاكاة 3000 طالب",
            "slug": f"sim3000-{uuid.uuid4().hex[:8]}",
            "phone": "01155795190",
            "owner_email": owner_email,
            "owner_password": STRONG_PASSWORD,
            "owner_full_name": "Father Sim",
        },
        headers=auth_headers(sa_t),
    )
    assert r.status_code == 201, r.text
    org = r.json()["id"]
    owner = await login(client, owner_email)
    H = auth_headers(owner)
    q = f"organization_id={org}"

    # Trial state: seeded Starter caps exist as data but must not block.
    r = await client.get(f"/api/v1/organizations/{org}/subscription", headers=H)
    assert r.status_code == 200, r.text
    sub = r.json()
    print("subscription", sub["plan_slug"], sub["effective_status"], sub["usage"])
    assert sub["effective_status"] == "trial"
    assert sub["usage"]["students"]["limit"] is None  # unlimited trial

    # --- 60 groups, 20/grade spread across weekdays/times ---
    t = time.perf_counter()
    groups = []  # (grade, group_id)
    for grade in GRADES:
        for i in range(GROUPS_PER_GRADE):
            r = await client.post(
                f"/api/v1/groups?{q}",
                json={
                    "name": f"{grade} مجموعة {i + 1}",
                    "grade_level": grade,
                    "schedules": [
                        {
                            "weekday": i % 7,
                            "start_time": f"{14 + (i % 5):02d}:00",
                            "end_time": f"{15 + (i % 5):02d}:30",
                        }
                    ],
                },
                headers=H,
            )
            assert r.status_code == 201, r.text
            groups.append((grade, r.json()["id"]))
    tick("60 groups", t)
    assert len(groups) == 60

    # --- CSV import 3,000 in 6 chunks of 500 (2 chunks/grade) ---
    t = time.perf_counter()
    ids_by_grade = {}
    for grade in GRADES:
        ids = []
        for chunk_start in (0, 500):
            buf = io.StringIO()
            w = csv.writer(buf)
            w.writerow(["full_name", "grade_level", "phone", "parent_phone", "notes"])
            for i in range(chunk_start, chunk_start + IMPORT_CHUNK):
                w.writerow(
                    [
                        f"طالب {grade} {i + 1:04d}",
                        grade,
                        f"010{i:08d}",
                        f"011{i:08d}",
                        "",
                    ]
                )
            tc = time.perf_counter()
            r = await client.post(
                f"/api/v1/students/import?{q}",
                files={"file": ("s.csv", buf.getvalue().encode(), "text/csv")},
                headers=H,
            )
            assert r.status_code == 201, r.text
            assert r.json()["created"] == IMPORT_CHUNK
            ids += r.json()["student_ids"]
            print(f"import {grade} chunk@{chunk_start}", round(time.perf_counter() - tc, 2), "s")
        assert len(ids) == PER_GRADE
        ids_by_grade[grade] = ids
    tick("csv import 3000 (6x500)", t)

    # --- bulk enroll: 50/group, one call per group (cap 100/call) ---
    t = time.perf_counter()
    roster = {}  # group_id -> [student_id]
    for grade in GRADES:
        gids = [g for gr, g in groups if gr == grade]
        ids = ids_by_grade[grade]
        for gi, gid in enumerate(gids):
            bucket = ids[gi * 50:(gi + 1) * 50]
            roster[gid] = bucket
            r = await client.post(
                f"/api/v1/groups/{gid}/enrollments/bulk?{q}",
                json={"student_ids": bucket},
                headers=H,
            )
            assert r.status_code in (200, 201), r.text
            assert len(r.json()["added"]) == 50, r.text[:300]
    tick("bulk enroll 3000 (60 calls)", t)

    # --- attendance: one day, all 60 groups, 3,000 records, 10% absent ---
    t = time.perf_counter()
    total_att = 0
    for _grade, gid in groups:
        recs = [
            {"student_id": sid, "status": "absent" if i % 10 == 0 else "present"}
            for i, sid in enumerate(roster[gid])
        ]
        r = await client.post(
            f"/api/v1/attendance?{q}",
            json={
                "group_id": gid,
                "session_date": date.today().isoformat(),
                "records": recs,
            },
            headers=H,
        )
        assert r.status_code == 201, r.text
        total_att += len(r.json()) if isinstance(r.json(), list) else len(recs)
    tick("attendance 60 groups/3000", t)
    assert total_att == 3000, total_att

    # --- homework sample: 9 groups (3/grade) + roster read ---
    t = time.perf_counter()
    for grade in GRADES:
        for gid in [g for gr, g in groups if gr == grade][:3]:
            r = await client.post(
                f"/api/v1/homework?{q}",
                json={
                    "group_id": gid,
                    "title": f"واجب {grade}",
                    "due_date": (date.today() + timedelta(days=2)).isoformat(),
                },
                headers=H,
            )
            assert r.status_code == 201, r.text
            r = await client.get(f"/api/v1/homework/{r.json()['id']}/roster?{q}", headers=H)
            assert r.status_code == 200, r.text
    tick("homework 9 groups + rosters", t)

    # --- bulk fees: one call, 3,000 fees; idempotent rerun ---
    due = (date.today() + timedelta(days=7)).isoformat()
    t = time.perf_counter()
    r = await client.post(
        f"/api/v1/fees/bulk?{q}",
        json={"description": "شهر المحاكاة", "due_date": due},
        headers=H,
    )
    tick("bulk fees 3000", t)
    assert r.status_code == 201, r.text
    assert r.json()["created"] == 3000, r.text
    t = time.perf_counter()
    r = await client.post(
        f"/api/v1/fees/bulk?{q}",
        json={"description": "شهر المحاكاة", "due_date": due},
        headers=H,
    )
    tick("bulk fees rerun (idempotent)", t)
    assert r.json()["created"] == 0 and r.json()["skipped"] == 3000, r.text

    # --- payments sample: pay 100 fees cash (2 list pages) ---
    fees = []
    for page in (1, 2):
        r = await client.get(f"/api/v1/fees?{q}&page={page}&per_page=50", headers=H)
        assert r.status_code == 200, r.text
        fees += r.json()["items"]
    assert len(fees) == 100
    t = time.perf_counter()
    for fee in fees:
        r = await client.post(
            f"/api/v1/fees/{fee['id']}/payments?{q}",
            json={"amount": fee["amount"], "method": "cash"},
            headers=H,
        )
        assert r.status_code == 201, r.text
    tick("100 payments", t)

    # --- MCQ exam on one group ---
    gid = groups[0][1]
    qs = [
        {"question_text": f"Q{i}", "options": ["a", "b", "c"], "correct_option": 0, "marks": 2}
        for i in range(10)
    ]
    t = time.perf_counter()
    r = await client.post(
        f"/api/v1/exams?{q}",
        json={"group_id": gid, "title": "امتحان MCQ", "total_marks": 20, "mode": "mcq", "questions": qs},
        headers=H,
    )
    tick("mcq exam create", t)
    assert r.status_code == 201, r.text

    # --- videos sample: 9 uploads (3/grade) if ffmpeg present ---
    if ffmpeg_available():
        data = make_test_video_bytes()
        t = time.perf_counter()
        n = 0
        for grade in GRADES:
            for gid in [g for gr, g in groups if gr == grade][:3]:
                r = await client.post(
                    f"/api/v1/learning-materials/upload?{q}",
                    files={"file": ("lesson.mp4", io.BytesIO(data), "video/mp4")},
                    data={"title": f"درس {grade}", "group_id": gid},
                    headers=H,
                )
                assert r.status_code == 201, r.text
                n += 1
        tick(f"video uploads x{n}", t)

    # --- lists / search / pagination timings ---
    today = date.today()
    paths = [
        ("students p1", f"/api/v1/students?{q}&page=1&per_page=50"),
        ("students p60 (last)", f"/api/v1/students?{q}&page=60&per_page=50"),
        ("students grade=prep3", f"/api/v1/students?{q}&grade_level=prep3&per_page=50"),
        ("search name", f"/api/v1/students?{q}&q=طالب prep3 0999"),
        ("groups list", f"/api/v1/groups?{q}&per_page=50"),
        ("fees p1", f"/api/v1/fees?{q}&page=1&per_page=50"),
        ("arrears p1", f"/api/v1/finance/arrears?{q}&page=1&per_page=50"),
        ("arrears deep page", f"/api/v1/finance/arrears?{q}&page=58&per_page=50"),
        ("monthly summary", f"/api/v1/finance/monthly-summary?{q}&year={today.year}&month={today.month}"),
        ("teacher hub", f"/api/v1/teacher/hub?{q}"),
        ("group enrollments", f"/api/v1/groups/{groups[0][1]}/enrollments?{q}&per_page=50"),
        ("group summary", f"/api/v1/groups/{groups[0][1]}/summary?{q}"),
    ]
    results = {}
    for name, path in paths:
        t = time.perf_counter()
        r = await client.get(path, headers=H)
        ms = round((time.perf_counter() - t) * 1000)
        T[name] = f"{ms}ms"
        print(name, r.status_code, ms, "ms", len(r.content), "B")
        assert r.status_code == 200, (name, r.text[:300])
        results[name] = r
    assert results["students p1"].json()["total"] == 3000
    assert len(results["students p60 (last)"].json()["items"]) == 50
    assert results["students grade=prep3"].json()["total"] == 1000
    assert results["search name"].json()["total"] == 1
    assert results["arrears p1"].json()["total"] == 2900  # 100 paid

    # search by auto code (attendance lookup path)
    code = results["students p1"].json()["items"][0]["code"]
    if code:
        t = time.perf_counter()
        r = await client.get(f"/api/v1/students?{q}&q={code}", headers=H)
        T["search code"] = f"{round((time.perf_counter() - t) * 1000)}ms"
        assert r.status_code == 200 and r.json()["total"] >= 1

    # --- exports: size + time ---
    t = time.perf_counter()
    r = await client.get(f"/api/v1/students/export?{q}", headers=H)
    tick("students csv export", t)
    assert r.status_code == 200, r.text[:200]
    lines = r.content.decode("utf-8-sig").strip().splitlines()
    print("csv export", len(r.content), "B", len(lines), "lines")
    assert len(lines) == 3001  # header + 3000

    t = time.perf_counter()
    r = await client.get(f"/api/v1/org-export.xlsx?{q}", headers=H)
    tick("org xlsx export", t)
    assert r.status_code == 200, r.text[:200]
    print("xlsx export", len(r.content), "B")
    assert len(r.content) > 10_000

    tick("TOTAL", t_all)
    print(f"RSS start {rss_start}MB peak {rss_mb()}MB")
    print("TIMINGS 3000")
    for k, v in T.items():
        print(f"  {k}: {v}")

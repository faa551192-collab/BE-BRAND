"""Pre-launch simulation: real teacher, 200 students, Prep1/2/3, 9 groups.
Daily work through real HTTP API on test DB. Prints timings."""
import csv
import io
import time
import uuid
from datetime import date, timedelta

import pytest

from tests.helpers import (
    STRONG_PASSWORD,
    _reset_rate_limiter,
    auth_headers,
    client,
    ffmpeg_available,
    login,
    make_test_video_bytes,
    make_user,
    unique_email,
)

T={}
def tick(name,t0): T[name]=round(time.perf_counter()-t0,2)

async def test_simulation_200(client, session):
    t_all=time.perf_counter()
    sa=await make_user(session,email=unique_email("sa"),is_super_admin=True)
    sa_t=await login(client,sa.email); owner_email=unique_email("teacher")
    r=await client.post("/api/v1/organizations",json={"name":"محاكاة Be Brand","slug":f"sim-{uuid.uuid4().hex[:8]}","phone":"01155795190","owner_email":owner_email,"owner_password":STRONG_PASSWORD,"owner_full_name":"Mostafa Sim"},headers=auth_headers(sa_t))
    assert r.status_code==201,r.text; org=r.json()["id"]
    # Dec 13: trial is unlimited — no plan lift needed (and patching
    # global plan rows would pollute other tests in the same DB).
    owner=await login(client,owner_email); H=auth_headers(owner); q=f"organization_id={org}"
    # vodafone number
    r=await client.patch(f"/api/v1/organizations/{org}/vodafone-cash",json={"vodafone_cash_number":"01155795190"},headers=H); print("vodafone set",r.status_code)
    # 9 groups
    t=time.perf_counter(); groups=[]
    for grade in ("prep1","prep2","prep3"):
        for i in range(3):
            r=await client.post(f"/api/v1/groups?{q}",json={"name":f"{grade} مجموعة {i+1}","grade_level":grade,"schedules":[{"weekday":(i+1)%7,"start_time":"16:00","end_time":"17:30"}]},headers=H)
            assert r.status_code==201,r.text; groups.append((grade,r.json()["id"]))
    tick("9 groups",t)
    # CSV import 180 (60/grade)
    buf=io.StringIO(); w=csv.writer(buf); w.writerow(["full_name","grade_level","phone","parent_phone","notes"])
    for grade in ("prep1","prep2","prep3"):
        for i in range(60): w.writerow([f"طالب {grade} {i+1}",grade,f"010{i:08d}",f"011{i:08d}",""])
    t=time.perf_counter()
    r=await client.post(f"/api/v1/students/import?{q}",files={"file":("s.csv",buf.getvalue().encode(),"text/csv")},headers=H)
    assert r.status_code==201,r.text; imported=r.json()["student_ids"]; assert len(imported)==180
    tick("csv import 180",t)
    # manual 10 + invite 10
    manual=[]
    for i in range(10):
        grade=("prep1","prep2","prep3")[i%3]; gid=[g for gr,g in groups if gr==grade][0]
        r=await client.post(f"/api/v1/students?{q}",json={"full_name":f"يدوي {i+1}","grade_level":grade,"phone":"01099999999","parent_phone":"01199999999","group_id":gid},headers=H)
        assert r.status_code==201,r.text; manual.append(r.json()["id"])
    invited=[]
    for i in range(10):
        grade=("prep1","prep2","prep3")[i%3]; gid=[g for gr,g in groups if gr==grade][1]
        r=await client.post(f"/api/v1/teacher/invites?{q}",json={"group_id":gid},headers=H); assert r.status_code==201,r.text
        tok=r.json()["token"]; client.cookies.clear()
        r=await client.get(f"/api/v1/invites/{tok}"); assert r.status_code==200
        cv=r.json()["consent"]["version"]
        r=await client.post(f"/api/v1/invites/{tok}/redeem",json={"full_name":f"دعوة {i+1}","phone":"01088888888","parent_phone":"01188888888","guardian_name":"ولي أمر","guardian_phone":"01188888888","relationship":"father","consent_version":cv,"consent_accepted":True,"whatsapp_opt_in":True})
        assert r.status_code==201,r.text; invited.append(r.json().get("student_id") or r.json().get("id"))
    # enroll imported distributed round-robin within grade
    t=time.perf_counter()
    # fetch students paginated to map grade
    all_students=[]
    for page in range(1,6):
        r=await client.get(f"/api/v1/students?{q}&page={page}&per_page=50",headers=H); assert r.status_code==200
        all_students+=r.json()["items"]
        if len(all_students)>=r.json()["total"]: break
    assert len(all_students)==200, len(all_students)
    by_grade={g:[s["id"] for s in all_students if s["grade_level"]==g] for g in ("prep1","prep2","prep3")}
    print("per grade",{k:len(v) for k,v in by_grade.items()})
    enrolled=set(manual)|{x for x in invited if x}
    for grade,ids in by_grade.items():
        gids=[g for gr,g in groups if gr==grade]
        buckets=[[],[],[]]
        for idx,sid in enumerate(ids):
            if sid not in enrolled: buckets[idx%3].append(sid)
        for gid,bucket in zip(gids,buckets,strict=False):
            if not bucket: continue
            r=await client.post(f"/api/v1/groups/{gid}/enrollments/bulk?{q}",json={"student_ids":bucket},headers=H)
            print("bulk enroll",grade,r.status_code,r.text[:200]); assert r.status_code in (200,201),r.text
    tick("enroll 200",t)
    # attendance all groups today
    t=time.perf_counter(); total_att=0
    for _grade,gid in groups:
        r=await client.get(f"/api/v1/groups/{gid}/enrollments?{q}&per_page=50",headers=H); roster=r.json()
        recs=[{"student_id":e["student_id"],"status":"present" if i%10 else "absent"} for i,e in enumerate(roster)]
        r=await client.post(f"/api/v1/attendance?{q}",json={"group_id":gid,"session_date":date.today().isoformat(),"records":recs},headers=H)
        assert r.status_code==201,r.text; total_att+=len(recs)
    print("attendance records",total_att); assert total_att==200, total_att; tick("attendance 9 groups",t)
    # homework per group + roster
    hw_ids=[]
    for grade,gid in groups:
        r=await client.post(f"/api/v1/homework?{q}",json={"group_id":gid,"title":f"واجب {grade}","due_date":(date.today()+timedelta(days=2)).isoformat()},headers=H)
        assert r.status_code==201,r.text; hw_ids.append(r.json()["id"])
        r=await client.get(f"/api/v1/homework/{hw_ids[-1]}/roster?{q}",headers=H); assert r.status_code==200
    # fees for all 200, pay half cash
    t=time.perf_counter(); fees=[]
    for s in all_students:
        r=await client.post(f"/api/v1/fees?{q}",json={"student_id":s["id"],"due_date":(date.today()+timedelta(days=7)).isoformat(),"description":"شهر"},headers=H)
        assert r.status_code==201,r.text; fees.append(r.json())
    tick("200 fees",t)
    t=time.perf_counter()
    for fee in fees[:100]:
        r=await client.post(f"/api/v1/fees/{fee['id']}/payments?{q}",json={"amount":fee["amount"],"method":"cash"},headers=H)
        assert r.status_code==201,r.text
    tick("100 payments",t)
    # bulk monthly fees: one call for all 200, idempotent rerun
    t=time.perf_counter()
    r=await client.post(f"/api/v1/fees/bulk?{q}",json={"description":"شهر 2","due_date":(date.today()+timedelta(days=37)).isoformat()},headers=H)
    print("bulk fees",r.status_code,r.text[:200],round(time.perf_counter()-t,2)); assert r.status_code==201 and r.json()["created"]==200
    r=await client.post(f"/api/v1/fees/bulk?{q}",json={"description":"شهر 2","due_date":(date.today()+timedelta(days=37)).isoformat()},headers=H)
    assert r.json()["created"]==0 and r.json()["skipped"]==200, r.text
    # arrears + monthly + hub timings
    for path in (f"/api/v1/finance/arrears?{q}",f"/api/v1/finance/monthly-summary?{q}&year={date.today().year}&month={date.today().month}",f"/api/v1/teacher/hub?{q}",f"/api/v1/students?{q}&per_page=50",f"/api/v1/fees?{q}&per_page=50",f"/api/v1/groups?{q}"):
        t=time.perf_counter(); r=await client.get(path,headers=H); print(path.split("?")[0],r.status_code,round((time.perf_counter()-t)*1000),"ms",len(r.content),"B"); assert r.status_code==200,r.text[:300]
    # MCQ exam one group + forms exam
    gid=groups[0][1]
    qs=[{"question_text":f"Q{i}","options":["a","b","c"],"correct_option":0,"marks":2} for i in range(5)]
    r=await client.post(f"/api/v1/exams?{q}",json={"group_id":gid,"title":"امتحان MCQ","total_marks":10,"mode":"mcq","questions":qs},headers=H); print("mcq exam",r.status_code,r.text[:300]); assert r.status_code==201
    r=await client.post(f"/api/v1/exams?{q}",json={"group_id":gid,"title":"امتحان Forms","total_marks":20,"mode":"forms","forms_url":"https://docs.google.com/forms/d/e/abc123/viewform"},headers=H); print("forms exam",r.status_code); assert r.status_code==201
    # assistant + finance privacy
    a_email=unique_email("assistant")
    r=await client.post(f"/api/v1/organizations/{org}/members",json={"email":a_email,"role":"ASSISTANT","password":STRONG_PASSWORD,"full_name":"مساعد","assistant_job":"attendance"},headers=H)
    print("assistant create",r.status_code,r.text[:200])
    if r.status_code in (200,201):
        at=await login(client,a_email); AH=auth_headers(at)
        for path in (f"/api/v1/fees?{q}",f"/api/v1/finance/arrears?{q}",f"/api/v1/students?{q}"):
            r=await client.get(path,headers=AH); print("assistant",path.split("?")[0],r.status_code,r.text[:250])
    # video upload per grade if ffmpeg
    if ffmpeg_available():
        data=make_test_video_bytes()
        for grade,gid in (groups[0],groups[3],groups[6]):
            t=time.perf_counter()
            r=await client.post(f"/api/v1/learning-materials/upload?{q}",files={"file":("lesson.mp4",io.BytesIO(data),"video/mp4")},data={"title":f"درس {grade}","group_id":gid},headers=H)
            print("video",grade,r.status_code,round(time.perf_counter()-t,2),"s",r.text[:200])
    # export
    t=time.perf_counter(); r=await client.get(f"/api/v1/students/export?{q}",headers=H); print("export",r.status_code,len(r.content),round(time.perf_counter()-t,2))
    tick("TOTAL",t_all); print("TIMINGS",T)

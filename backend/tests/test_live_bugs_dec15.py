from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

from app.subscriptions import subscription_out


def test_trial_days_ceil_int():
    now=datetime.now(UTC)
    sub=SimpleNamespace(id=1,organization_id=2,plan_id=3,status='trial',provider='manual',trial_ends_at=now+timedelta(hours=23),current_period_start=now,current_period_end=now+timedelta(hours=23),cancelled_at=None,cancel_at_period_end=False,created_at=now,updated_at=now)
    plan=SimpleNamespace(name='Silver',slug='silver',grade_level=None,trial_days=30,max_students=250,max_groups=None,max_teachers=None,max_assistants=2,max_video_lessons=None,max_storage_mb=None,identity_level='basic',reports_enabled=False,extra_student_price_piasters=100)
    out=subscription_out(sub,plan,{},now=now)
    assert out['trial_days_left']==1 and isinstance(out['trial_days_left'],int)

import uuid

from sqlalchemy import select, update

from app.models import User
from tests.helpers import (  # noqa: F401
    STRONG_PASSWORD,
    _reset_rate_limiter,  # noqa: F401
    auth_headers,
    client,
    login,
    make_member,
    make_org,
    make_user,
    unique_email,
)


async def test_add_member_all_roles_super_owner_phone(client, session):
    org = await make_org(session)
    owner = await make_user(session, email=unique_email('owner'), is_super_admin=True)
    await make_member(session, org=org, user=owner, role='ORGANIZATION_OWNER')
    tokens = await login(client, owner.email)
    roles = ['STUDENT','PARENT','TEACHER','ADMIN','ORGANIZATION_OWNER','ASSISTANT']
    for i, role in enumerate(roles):
        body = {'phone': f'0109999001{i}', 'role': role, 'password': STRONG_PASSWORD, 'full_name': f'Test {role}'}
        if role == 'ASSISTANT': body['assistant_job'] = 'attendance'
        r = await client.post(f"/api/v1/organizations/{org.id}/members", json=body, headers=auth_headers(tokens))
        assert r.status_code == 201, (role, r.text)

async def test_add_member_duplicate_specific_not_record_exists(client, session):
    org = await make_org(session)
    owner = await make_user(session, email=unique_email('owner2'), is_super_admin=True)
    await make_member(session, org=org, user=owner, role='ORGANIZATION_OWNER')
    tokens = await login(client, owner.email)
    body = {'phone':'01099990020','role':'TEACHER','password':STRONG_PASSWORD,'full_name':'Dup Teacher'}
    r1 = await client.post(f"/api/v1/organizations/{org.id}/members", json=body, headers=auth_headers(tokens))
    assert r1.status_code == 201, r1.text
    r2 = await client.post(f"/api/v1/organizations/{org.id}/members", json=body, headers=auth_headers(tokens))
    assert r2.status_code == 409 and 'already a member' in r2.text, r2.text

def test_integrity_details_asyncpg_direct_constraint():
    from app.main import _integrity_details
    orig = SimpleNamespace(
        constraint_name='users_phone_key', table_name='users',
        column_name='phone', sqlstate='23505',
    )
    exc = SimpleNamespace(orig=orig, driver_exception=orig)
    assert _integrity_details(exc) == {
        'constraint': 'users_phone_key', 'table': 'users',
        'column': 'phone', 'pgcode': '23505',
    }

def test_integrity_details_not_null_email():
    from app.main import _integrity_details
    orig = SimpleNamespace(
        constraint_name=None, table_name='users',
        column_name='email', sqlstate='23502',
    )
    exc = SimpleNamespace(orig=orig, driver_exception=orig)
    assert _integrity_details(exc)['pgcode'] == '23502'

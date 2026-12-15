from datetime import UTC, datetime, timedelta
from types import SimpleNamespace
from app.subscriptions import subscription_out

def test_trial_days_ceil_int():
    now=datetime.now(UTC)
    sub=SimpleNamespace(id=1,organization_id=2,plan_id=3,status='trial',provider='manual',trial_ends_at=now+timedelta(hours=23),current_period_start=now,current_period_end=now+timedelta(hours=23),cancelled_at=None,cancel_at_period_end=False,created_at=now,updated_at=now)
    plan=SimpleNamespace(name='Silver',slug='silver',grade_level=None,trial_days=30,max_students=250,max_groups=None,max_teachers=None,max_assistants=2,max_video_lessons=None,max_storage_mb=None,identity_level='basic',reports_enabled=False,extra_student_price_piasters=100)
    out=subscription_out(sub,plan,{},now=now)
    assert out['trial_days_left']==1 and isinstance(out['trial_days_left'],int)

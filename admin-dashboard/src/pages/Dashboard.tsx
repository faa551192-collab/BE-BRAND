import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import { formatEgp, type Arrears, type Fee, type Page, type Student, type Subscription } from '../lib/types'
import { Card, EmptyState, ErrorBox, PageHeader, Spinner, Stat } from '../components/ui'

export default function Dashboard() {
  const { org } = useAuth()
  const [students, setStudents] = useState<Page<Student> | null>(null)
  const [arrears, setArrears] = useState<Arrears | null>(null)
  const [fees, setFees] = useState<Page<Fee> | null>(null)
  const [subscription, setSubscription] = useState<Subscription | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  useEffect(() => {
    if (!orgId) return
    let cancelled = false
    setLoading(true)
    setError(null)
    ;(async () => {
      try {
        const [s, a, f, sub] = await Promise.all([
          api<Page<Student>>(`/students${qs({ organization_id: orgId, per_page: 5 })}`),
          // Finance is OWNER/ADMIN only; a teacher sees 403 — treat as empty.
          api<Arrears>(`/finance/arrears${qs({ organization_id: orgId, per_page: 1 })}`).catch(
            () => null,
          ),
          api<Page<Fee>>(`/fees${qs({ organization_id: orgId, per_page: 5 })}`).catch(() => null),
          // Phase 14: the subscription banner (OWNER/ADMIN only; a
          // teacher sees 403 — treat as absent, not an error).
          api<Subscription>(`/organizations/${orgId}/subscription`).catch(() => null),
        ])
        if (cancelled) return
        setStudents(s)
        setArrears(a)
        setFees(f)
        setSubscription(sub)
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : 'خطأ غير معروف')
      } finally {
        if (!cancelled) setLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [orgId])

  if (!orgId) {
    return (
      <PageHeader
        title="لوحة التحكم"
        subtitle="لا توجد منظمة مرتبطة بحسابك بعد — اطلب من مالك المنظمة إضافتك كعضو."
      />
    )
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => window.location.reload()} />

  return (
    <div>
      <PageHeader title="لوحة التحكم" subtitle="نظرة سريعة على منظمتك اليوم" />

      {/* Phase 14: subscription banner — past-due freezes growth,
          suspended/cancelled blocks writes; the backend enforces it. */}
      {subscription && subscription.effective_status === 'past_due' && (
        <Link
          to="/subscription"
          className="mb-4 block rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm font-medium text-amber-800 hover:bg-amber-100"
        >
          اشتراكك متأخر الدفع — إضافة طلاب أو مجموعات جديدة متوقفة حتى تجدد الاشتراك. اضغط لعرض التفاصيل.
        </Link>
      )}
      {subscription && ['suspended', 'cancelled'].includes(subscription.effective_status) && (
        <Link
          to="/subscription"
          className="mb-4 block rounded-2xl border border-red-200 bg-red-50 p-4 text-sm font-medium text-red-700 hover:bg-red-100"
        >
          اشتراكك موقوف — لا يمكنك إجراء أي تعديل؛ القراءة فقط متاحة. تواصل مع إدارة المنصة.
        </Link>
      )}
      {subscription && subscription.effective_status === 'trial' && subscription.trial_days_left !== null && subscription.trial_days_left <= 3 && (
        <Link
          to="/subscription"
          className="mb-4 block rounded-2xl border border-indigo-200 bg-indigo-50 p-4 text-sm font-medium text-indigo-800 hover:bg-indigo-100"
        >
          باقتك التجريبية تنتهي خلال {subscription.trial_days_left} {subscription.trial_days_left === 1 ? 'يوم' : 'أيام'} — تواصل مع إدارة المنصة لتفعيل اشتراكك.
        </Link>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="الطلاب" value={String(students?.total ?? 0)} />
        <Stat
          label="الرسوم"
          value={String(fees?.total ?? 0)}
          sub={fees ? `آخر ${fees.items.length} رسوم معروضة` : undefined}
        />
        <Stat
          label="المتأخرات"
          value={arrears ? formatEgp(arrears.total_outstanding) : '—'}
          sub={arrears ? `${arrears.total} رسم متأخر` : 'غير متاح لدورك'}
        />
        <Stat label="المنظمة" value={org?.role ?? '—'} sub="دورك في المنظمة" />
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-slate-900">أحدث الطلاب</h2>
            <Link to="/students" className="text-sm font-medium text-indigo-600 hover:underline">
              عرض الكل
            </Link>
          </div>
          {students && students.items.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {students.items.map((s) => (
                <li key={s.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium text-slate-800">{s.full_name}</span>
                  <span className="text-slate-500">{s.grade_level}</span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState />
          )}
        </Card>

        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-slate-900">أحدث الرسوم</h2>
            <Link to="/finance" className="text-sm font-medium text-indigo-600 hover:underline">
              عرض الكل
            </Link>
          </div>
          {fees && fees.items.length > 0 ? (
            <ul className="divide-y divide-slate-100">
              {fees.items.map((f) => (
                <li key={f.id} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium text-slate-800">{f.student_name ?? '—'}</span>
                  <span className="text-slate-500">
                    {formatEgp(f.amount)} · {f.status}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState message={fees ? 'لا توجد رسوم بعد' : 'المالية متاحة لمالك المنظمة والأدمن فقط'} />
          )}
        </Card>
      </div>
    </div>
  )
}

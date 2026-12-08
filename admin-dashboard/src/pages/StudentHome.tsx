import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  BookOpen,
  CalendarCheck,
  Flame,
  PlayCircle,
  Star,
  Trophy,
  Wallet,
} from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, ApiError, qs } from '../lib/api'
import type {
  AttendanceRecord,
  CollectionHistory,
  ExamResult,
  Fee,
  GradeSummaryRow,
  Group,
  LearningMaterial,
  Page,
  Student,
} from '../lib/types'
import { formatEgp } from '../lib/types'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'

/** Attendance rate is a 0..1 fraction from the API; display as %. */
function pct(rate: number | null): string {
  if (rate === null) return '—'
  return `${Math.round(rate * 100)}%`
}

/** Consecutive attended days (present or late), counting back from the
 * most recent session date. Computed from real attendance records. */
function attendanceStreak(records: AttendanceRecord[]): number {
  if (records.length === 0) return 0
  const byDate = new Map<string, AttendanceRecord>()
  for (const r of records) {
    const prev = byDate.get(r.session_date)
    if (!prev || r.status !== 'absent') byDate.set(r.session_date, r)
  }
  const dates = [...byDate.keys()].sort().reverse()
  let streak = 0
  for (const d of dates) {
    const rec = byDate.get(d)
    if (rec && (rec.status === 'present' || rec.status === 'late')) streak += 1
    else break
  }
  return streak
}

function Ring({
  value,
  label,
  color,
}: {
  value: number | null
  label: string
  color: string
}) {
  const shown = value === null ? 0 : Math.round(value * 100)
  const r = 34
  const c = 2 * Math.PI * r
  const offset = c - (c * shown) / 100
  return (
    <div className="flex flex-col items-center">
      <div className="relative h-20 w-20">
        <svg className="h-20 w-20 -rotate-90" viewBox="0 0 80 80">
          <circle cx="40" cy="40" r={r} fill="none" stroke="#e2e8f0" strokeWidth="8" />
          <circle
            cx="40"
            cy="40"
            r={r}
            fill="none"
            stroke={color}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
          />
        </svg>
        <span className="absolute inset-0 flex items-center justify-center text-lg font-extrabold text-slate-900 ltr" dir="ltr">
          {value === null ? '—' : `${shown}%`}
        </span>
      </div>
      <span className="mt-2 text-xs font-medium text-slate-500">{label}</span>
    </div>
  )
}

function scoreColor(percentage: number | null): string {
  if (percentage === null) return 'bg-slate-200'
  if (percentage >= 85) return 'bg-emerald-500'
  if (percentage >= 60) return 'bg-amber-500'
  return 'bg-rose-500'
}

/**
 * Student home (Phase 12): the student's own world, not an admin table.
 * Everything comes from the real API, scoped by the backend to the
 * student's own linked record (student_links): my groups, my
 * attendance + streak, my exam results, my video lessons. Phase 13
 * adds my fees: the student sees their own fees (amount, paid,
 * balance) and payment history — the owner-approved RBAC rule 4
 * change. A student with no linked record yet sees a "not linked yet"
 * empty state (the backend returns 404 on /me/student) instead of an
 * error page.
 */
export default function StudentHome() {
  const { org, user } = useAuth()
  const [me, setMe] = useState<Student | null>(null)
  const [notLinked, setNotLinked] = useState(false)
  const [groups, setGroups] = useState<Group[]>([])
  const [records, setRecords] = useState<AttendanceRecord[]>([])
  const [results, setResults] = useState<ExamResult[]>([])
  const [average, setAverage] = useState<number | null>(null)
  const [attendanceRate, setAttendanceRate] = useState<number | null>(null)
  const [lessons, setLessons] = useState<LearningMaterial[]>([])
  const [fees, setFees] = useState<Fee[]>([])
  const [payments, setPayments] = useState<CollectionHistory['items']>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    setNotLinked(false)
    // Only a 404 from /me/student means "not linked yet" — a 404 from
    // any later call (groups, fees, …) is a real error, not an unlinked
    // account, so the link check runs on its own first.
    let student: Student
    try {
      student = await api<Student>(`/me/student${qs({ organization_id: orgId })}`)
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setNotLinked(true)
        setLoading(false)
        return
      }
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
      setLoading(false)
      return
    }
    setMe(student)
    try {
      const [g, att, res, sum, mat, feePage, payPage] = await Promise.all([
        api<Page<Group>>(`/groups${qs({ organization_id: orgId, per_page: 100 })}`),
        api<Page<AttendanceRecord>>(
          `/attendance${qs({ organization_id: orgId, per_page: 100 })}`,
        ),
        api<Page<ExamResult>>(
          `/students/${student.id}/results${qs({ organization_id: orgId, per_page: 5 })}`,
        ),
        api<Page<GradeSummaryRow>>(
          `/exams/summary${qs({ organization_id: orgId, per_page: 1 })}`,
        ),
        api<Page<LearningMaterial>>(
          `/learning-materials${qs({ organization_id: orgId, per_page: 20 })}`,
        ),
        // Phase 13: my own fees + payment history (owner-approved
        // rule 4 change — the backend scopes these to my record).
        api<Page<Fee>>(
          `/fees${qs({ organization_id: orgId, student_id: student.id, per_page: 20 })}`,
        ),
        api<CollectionHistory>(
          `/finance/collection-history${qs({ organization_id: orgId, student_id: student.id, per_page: 10 })}`,
        ),
      ])
      setGroups(g.items)
      setRecords(att.items)
      setResults(res.items)
      setLessons(mat.items)
      setFees(feePage.items)
      setPayments(payPage.items)
      const mySummary = sum.items.find((s) => s.student_id === student.id)
      setAverage(mySummary?.average_percentage ?? null)
      // Attendance summary for my own row (rate is a 0..1 fraction).
      const attSummary = await api<Page<{ rate: number | null }>>(
        `/attendance/summary${qs({ organization_id: orgId, per_page: 1 })}`,
      )
      setAttendanceRate(attSummary.items[0]?.rate ?? null)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  const streak = useMemo(() => attendanceStreak(records), [records])

  if (!orgId) {
    return (
      <PageHeader
        title="صفحتي"
        subtitle="لا توجد منظمة مرتبطة بحسابك بعد — اطلب من مالك المنظمة إضافتك كعضو."
      />
    )
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  if (notLinked || !me) {
    return (
      <div>
        <PageHeader title={`أهلاً ${user?.full_name ?? ''}`} subtitle="صفحتك الشخصية في Be Brand" />
        <Card className="p-5">
          <EmptyState message="حسابك لسه مش مرتبط بسجل طالب — اطلب من المدرّس أو مالك المنظمة يربط حسابك بسجلك، وهتظهر هنا مجموعاتك وحضورك ودرجاتك ودروسك." />
        </Card>
      </div>
    )
  }

  const gradeLabel =
    me.grade_level === 'prep1' ? 'أولى إعدادي' : me.grade_level === 'prep2' ? 'تانية إعدادي' : 'تالتة إعدادي'

  return (
    <div>
      {/* Hero: greeting + streak */}
      <div className="overflow-hidden rounded-2xl bg-gradient-to-l from-indigo-600 via-violet-600 to-fuchsia-500 p-6 text-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-indigo-100">Be Brand · {gradeLabel}</p>
            <h1 className="mt-1 text-2xl font-extrabold sm:text-3xl">أهلاً يا {me.full_name.split(' ')[0]}!</h1>
            <p className="mt-1 text-sm text-indigo-100">
              {streak > 0
                ? `مستمر ${streak} ${streak === 1 ? 'يوم' : 'أيام'} حضور متتالية — كمّل كده!`
                : 'سجّل حضورك النهارده وابدأ سلسلتك'}
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl bg-white/15 px-4 py-3">
            <Flame className="h-8 w-8 text-amber-300" />
            <div>
              <p className="text-2xl font-extrabold leading-6 ltr" dir="ltr">{streak}</p>
              <p className="text-xs text-indigo-100">أيام متتالية</p>
            </div>
          </div>
        </div>
      </div>

      {/* Progress rings */}
      <div className="mt-6 grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Card className="flex items-center justify-center p-5">
          <Ring value={attendanceRate} label="نسبة الحضور" color="#6366f1" />
        </Card>
        <Card className="flex items-center justify-center p-5">
          <Ring
            value={average === null ? null : average / 100}
            label="متوسط الدرجات"
            color="#10b981"
          />
        </Card>
        <Card className="flex flex-col items-center justify-center p-5">
          <BookOpen className="h-7 w-7 text-indigo-600" />
          <p className="mt-2 text-2xl font-extrabold text-slate-900 ltr" dir="ltr">{groups.length}</p>
          <p className="text-xs font-medium text-slate-500">مجموعاتي</p>
        </Card>
        <Card className="flex flex-col items-center justify-center p-5">
          <PlayCircle className="h-7 w-7 text-fuchsia-600" />
          <p className="mt-2 text-2xl font-extrabold text-slate-900 ltr" dir="ltr">{lessons.length}</p>
          <p className="text-xs font-medium text-slate-500">دروس فيديو</p>
        </Card>
      </div>

      <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* My groups */}
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-indigo-600" />
            <h2 className="font-bold text-slate-900">مجموعاتي</h2>
          </div>
          {groups.length === 0 ? (
            <EmptyState message="لسه مش مسجَّل في أي مجموعة — اطلب من المدرّس يضيفك لمجموعة." />
          ) : (
            <ul className="divide-y divide-slate-100">
              {groups.map((g) => (
                <li key={g.id} className="flex items-center justify-between py-3">
                  <div>
                    <p className="font-medium text-slate-800">{g.name}</p>
                    <p className="text-xs text-slate-500">
                      {g.grade_level}
                      {g.schedule_note ? ` · ${g.schedule_note}` : ''}
                    </p>
                  </div>
                  <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700">
                    {g.student_count} طالب
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {/* Latest results */}
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Trophy className="h-5 w-5 text-amber-500" />
            <h2 className="font-bold text-slate-900">أحدث درجاتي</h2>
            {average !== null && (
              <span className="ms-auto rounded-full bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-700 ltr" dir="ltr">
                المتوسط {average}%
              </span>
            )}
          </div>
          {results.length === 0 ? (
            <EmptyState message="لسه مفيش درجات — أول امتحان هيدخل هنا على طول." />
          ) : (
            <ul className="space-y-3">
              {results.map((r) => (
                <li key={r.id}>
                  <div className="flex items-center justify-between text-sm">
                    <span className="font-medium text-slate-800">{r.exam_date ?? ''}</span>
                    <span className="font-bold text-slate-900 ltr" dir="ltr">
                      {r.marks} / {r.total_marks}
                      {r.percentage !== null ? ` · ${r.percentage}%` : ''}
                    </span>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full rounded-full ${scoreColor(r.percentage)}`}
                      style={{ width: `${r.percentage ?? 0}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* My lessons */}
      <Card className="mt-6 p-5">
        <div className="mb-3 flex items-center gap-2">
          <PlayCircle className="h-5 w-5 text-fuchsia-600" />
          <h2 className="font-bold text-slate-900">دروسي — فيديوهات مجموعاتي</h2>
        </div>
        {lessons.length === 0 ? (
          <EmptyState message="لسه مفيش دروس فيديو لمجموعاتك — المدرّس بينزلها هنا." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {lessons.map((m) => (
              <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <p className="font-medium text-slate-800">{m.title}</p>
                  <p className="text-xs text-slate-500">
                    {m.group_name ?? 'عام'}
                    {m.file_size_bytes > 0
                      ? ` · ${(m.file_size_bytes / 1024 / 1024).toFixed(1)} MB`
                      : ''}
                  </p>
                </div>
                <Link to={`/watch/${m.id}`}>
                  <Button variant="secondary">
                    <PlayCircle className="h-4 w-4" /> شاهد الدرس
                  </Button>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* My fees (Phase 13): what I paid and what I still owe. */}
      <Card className="mt-6 p-5">
        <div className="mb-3 flex items-center gap-2">
          <Wallet className="h-5 w-5 text-indigo-600" />
          <h2 className="font-bold text-slate-900">رسومي</h2>
          <span className="ms-auto rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">
            المتبقي عليّ: {formatEgp(fees.reduce((s, f) => s + f.balance, 0))}
          </span>
        </div>
        {fees.length === 0 ? (
          <EmptyState message="لا توجد رسوم مسجلة عليك بعد." />
        ) : (
          <div>
            <ul className="divide-y divide-slate-100">
              {fees.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-slate-700">
                    {f.description ?? 'رسوم'}
                    {f.due_date ? ` · تستحق ${f.due_date}` : ''}
                  </span>
                  <span className="font-bold text-slate-900 ltr" dir="ltr">
                    {formatEgp(f.amount)} · مدفوع {formatEgp(f.paid)} · متبقي {formatEgp(f.balance)}
                  </span>
                </li>
              ))}
            </ul>
            {payments.length > 0 && (
              <div className="mt-3 border-t border-slate-100 pt-3">
                <h3 className="mb-2 text-sm font-bold text-slate-800">سجل مدفوعاتي</h3>
                <ul className="divide-y divide-slate-100">
                  {payments.map((p) => (
                    <li key={p.id} className="flex items-center justify-between py-1.5 text-sm">
                      <span className="text-slate-600">
                        {p.method} · {p.received_at.slice(0, 10)}
                      </span>
                      <span className="font-bold text-emerald-700 ltr" dir="ltr">
                        {formatEgp(p.amount)}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>

      {/* Attendance at a glance */}
      <Card className="mt-6 p-5">
        <div className="mb-3 flex items-center gap-2">
          <CalendarCheck className="h-5 w-5 text-emerald-600" />
          <h2 className="font-bold text-slate-900">حضوري الأخير</h2>
          <span className="ms-auto rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600">
            الحضور {pct(attendanceRate)}
          </span>
        </div>
        {records.length === 0 ? (
          <EmptyState message="لسه مفيش جلسات حضور مسجلة ليك." />
        ) : (
          <ul className="divide-y divide-slate-100">
            {records.slice(0, 5).map((r) => (
              <li key={r.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-slate-700">
                  {r.session_date} · {r.group_name ?? ''}
                </span>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-semibold ${
                    r.status === 'present'
                      ? 'bg-emerald-50 text-emerald-700'
                      : r.status === 'late'
                        ? 'bg-amber-50 text-amber-700'
                        : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {r.status === 'present' ? 'حاضر' : r.status === 'late' ? 'متأخر' : 'غائب'}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <p className="mt-6 flex items-center gap-2 text-center text-xs text-slate-400">
        <Star className="h-4 w-4 text-amber-400" />
        درجاتك وحضورك ودروسك هنا بس — مفيش حد غيرك بيشوف صفحتك دي.
      </p>
    </div>
  )
}

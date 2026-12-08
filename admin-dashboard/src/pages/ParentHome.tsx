import { useCallback, useEffect, useState } from 'react'
import { CalendarCheck, ChevronDown, GraduationCap, Users } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type {
  AttendanceRecord,
  ExamResult,
  GradeSummaryRow,
  Page,
  Student,
} from '../lib/types'
import { Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'

interface ChildData {
  student: Student
  attendanceRate: number | null
  present: number
  total: number
  average: number | null
  examsTaken: number
  results: ExamResult[]
  records: AttendanceRecord[]
}

function pct(rate: number | null): string {
  if (rate === null) return '—'
  return `${Math.round(rate * 100)}%`
}

function gradeLabel(grade: string): string {
  return grade === 'prep1' ? 'أولى إعدادي' : grade === 'prep2' ? 'تانية إعدادي' : 'تالتة إعدادي'
}

/**
 * Parent home (Phase 12): one card per linked child, with that child's
 * attendance rate, grade average, and recent results. Everything comes
 * from the real API, scoped by the backend to the parent's linked
 * children (guardian_links) — a parent never sees another family's
 * children, and never sees fees (RBAC rule 4: finance is
 * OWNER/ADMIN-only). Clicking a child expands their recent results
 * and attendance.
 */
export default function ParentHome() {
  const { org, user } = useAuth()
  const [children, setChildren] = useState<ChildData[]>([])
  const [expanded, setExpanded] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const kids = await api<Student[]>(`/me/children${qs({ organization_id: orgId })}`)
      const data: ChildData[] = await Promise.all(
        kids.map(async (kid) => {
          const [att, sum, res, rec] = await Promise.all([
            api<Page<{ rate: number | null; present: number; total: number }>>(
              `/attendance/summary${qs({ organization_id: orgId, student_id: kid.id, per_page: 1 })}`,
            ),
            api<Page<GradeSummaryRow>>(
              `/exams/summary${qs({ organization_id: orgId, student_id: kid.id, per_page: 1 })}`,
            ),
            api<Page<ExamResult>>(
              `/students/${kid.id}/results${qs({ organization_id: orgId, per_page: 3 })}`,
            ),
            api<Page<AttendanceRecord>>(
              `/attendance${qs({ organization_id: orgId, student_id: kid.id, per_page: 5 })}`,
            ),
          ])
          const attRow = att.items[0]
          const sumRow = sum.items[0]
          return {
            student: kid,
            attendanceRate: attRow?.rate ?? null,
            present: attRow?.present ?? 0,
            total: attRow?.total ?? 0,
            average: sumRow?.average_percentage ?? null,
            examsTaken: sumRow?.exams_taken ?? 0,
            results: res.items,
            records: rec.items,
          }
        }),
      )
      setChildren(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId])

  useEffect(() => {
    void load()
  }, [load])

  if (!orgId) {
    return (
      <PageHeader
        title="أولادي"
        subtitle="لا توجد منظمة مرتبطة بحسابك بعد — اطلب من مالك المنظمة إضافتك كعضو."
      />
    )
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  return (
    <div>
      <PageHeader
        title="أولادي"
        subtitle={`أهلاً ${user?.full_name ?? ''} — متابعة حضور ودرجات أولادك في Be Brand`}
      />

      {children.length === 0 ? (
        <Card className="p-5">
          <EmptyState message="لسه مفيش أولاد مرتبطين بحسابك — اطلب من مالك المنظمة يربط حسابك بسجل ابنك/بنتك، وهتظهر هنا متابعتهم." />
        </Card>
      ) : (
        <div className="space-y-4">
          {children.map((child) => {
            const open = expanded === child.student.id
            return (
              <Card key={child.student.id} className="overflow-hidden">
                <button
                  type="button"
                  onClick={() => setExpanded(open ? null : child.student.id)}
                  className="flex w-full flex-wrap items-center gap-4 p-5 text-start hover:bg-slate-50"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-indigo-100 text-lg font-extrabold text-indigo-700">
                    {child.student.full_name.trim().charAt(0)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-lg font-bold text-slate-900">
                      {child.student.full_name}
                    </span>
                    <span className="block text-xs text-slate-500">
                      {gradeLabel(child.student.grade_level)}
                    </span>
                  </span>
                  <span className="flex items-center gap-2 rounded-full bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700">
                    <CalendarCheck className="h-4 w-4" />
                    الحضور {pct(child.attendanceRate)}
                  </span>
                  <span className="flex items-center gap-2 rounded-full bg-amber-50 px-3 py-1.5 text-xs font-bold text-amber-700">
                    <GraduationCap className="h-4 w-4" />
                    المتوسط {child.average === null ? '—' : `${child.average}%`}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 text-slate-400 transition ${open ? 'rotate-180' : ''}`}
                  />
                </button>

                {open && (
                  <div className="border-t border-slate-100 p-5">
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                      <div>
                        <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800">
                          <GraduationCap className="h-4 w-4 text-amber-500" />
                          أحدث الدرجات ({child.examsTaken} امتحان)
                        </h3>
                        {child.results.length === 0 ? (
                          <p className="text-sm text-slate-400">لسه مفيش درجات.</p>
                        ) : (
                          <ul className="space-y-2">
                            {child.results.map((r) => (
                              <li
                                key={r.id}
                                className="flex items-center justify-between text-sm"
                              >
                                <span className="text-slate-700">{r.exam_date ?? ''}</span>
                                <span className="font-bold text-slate-900 ltr" dir="ltr">
                                  {r.marks} / {r.total_marks}
                                  {r.percentage !== null ? ` · ${r.percentage}%` : ''}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                      <div>
                        <h3 className="mb-2 flex items-center gap-2 text-sm font-bold text-slate-800">
                          <CalendarCheck className="h-4 w-4 text-emerald-600" />
                          الحضور الأخير ({child.present} / {child.total} جلسة)
                        </h3>
                        {child.records.length === 0 ? (
                          <p className="text-sm text-slate-400">لسه مفيش جلسات حضور مسجلة.</p>
                        ) : (
                          <ul className="space-y-2">
                            {child.records.map((r) => (
                              <li
                                key={r.id}
                                className="flex items-center justify-between text-sm"
                              >
                                <span className="text-slate-700">
                                  {r.session_date} · {r.group_name ?? ''}
                                </span>
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                                    r.status === 'present'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : r.status === 'late'
                                        ? 'bg-amber-50 text-amber-700'
                                        : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {r.status === 'present'
                                    ? 'حاضر'
                                    : r.status === 'late'
                                      ? 'متأخر'
                                      : 'غائب'}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      <p className="mt-6 flex items-center gap-2 text-center text-xs text-slate-400">
        <Users className="h-4 w-4" />
        بتشوف أولادك بس — كل عيلة ليها صفحتها الخاصة.
      </p>
    </div>
  )
}

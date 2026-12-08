import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarCheck, CheckCircle2, CircleAlert } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type { Exam, Group, Page } from '../lib/types'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner, Stat } from '../components/ui'

function todayIso(): string {
  return new Date().toISOString().slice(0, 10)
}

interface TodayStatus {
  groupId: string
  recorded: boolean
}

/**
 * Teacher workspace (Phase 11): the teacher's daily home.
 * Everything here comes from the real API — the backend already scopes a
 * teacher to their own groups (groups.teacher_user_id == caller), so the
 * groups/exams lists below contain only the teacher's own work. An
 * assistant sees the organization's groups (read-only, no
 * assistant↔group link in the schema) and can record attendance in any
 * of them, but cannot enter grades (gated inside the Exams page).
 */
export default function TeacherHome() {
  const { org, user, canRecordAttendance } = useAuth()
  const [groups, setGroups] = useState<Group[]>([])
  const [exams, setExams] = useState<Page<Exam> | null>(null)
  const [today, setToday] = useState<Record<string, boolean>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId
  const isAssistant = org?.role === 'ASSISTANT'
  const todayStr = todayIso()

  const load = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const [g, e] = await Promise.all([
        api<Page<Group>>(`/groups${qs({ organization_id: orgId, per_page: 100 })}`),
        api<Page<Exam>>(`/exams${qs({ organization_id: orgId, per_page: 5 })}`),
      ])
      setGroups(g.items)
      setExams(e)
      // One cheap check per group: was a session recorded for today?
      // session_date=today + per_page=1 — total > 0 means "recorded".
      const checks: TodayStatus[] = await Promise.all(
        g.items.map(async (group) => {
          try {
            const data = await api<Page<unknown>>(
              `/attendance${qs({
                organization_id: orgId,
                group_id: group.id,
                session_date: todayStr,
                per_page: 1,
              })}`,
            )
            return { groupId: group.id, recorded: data.total > 0 }
          } catch {
            return { groupId: group.id, recorded: false }
          }
        }),
      )
      const byGroup: Record<string, boolean> = {}
      for (const c of checks) byGroup[c.groupId] = c.recorded
      setToday(byGroup)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطأ غير معروف')
    } finally {
      setLoading(false)
    }
  }, [orgId, todayStr])

  useEffect(() => {
    void load()
  }, [load])

  if (!orgId) {
    return (
      <PageHeader
        title="مجموعاتي"
        subtitle="لا توجد منظمة مرتبطة بحسابك بعد — اطلب من مالك المنظمة إضافتك كعضو."
      />
    )
  }

  if (loading) return <Spinner />
  if (error) return <ErrorBox message={error} onRetry={() => void load()} />

  const totalStudents = groups.reduce((sum, g) => sum + g.student_count, 0)
  const recordedCount = groups.filter((g) => today[g.id]).length
  const title = isAssistant ? 'المجموعات' : 'مجموعاتي'
  const subtitle = `أهلاً ${user?.full_name ?? ''} — ${isAssistant ? 'سجّل حضور مجموعات المنظمة اليوم' : 'مجموعاتك وحضور اليوم وأحدث الامتحانات'}`

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="مجموعاتي" value={String(groups.length)} />
        <Stat label="طلابي" value={String(totalStudents)} />
        <Stat label="الامتحانات" value={String(exams?.total ?? 0)} />
        <Stat
          label="حضور اليوم"
          value={`${recordedCount} / ${groups.length}`}
          sub={groups.length === 0 ? 'لا توجد مجموعات بعد' : 'مجموعة سُجّل حضورها اليوم'}
        />
      </div>

      {groups.length === 0 ? (
        <Card className="mt-6 p-5">
          <EmptyState message="لا توجد مجموعات مرتبطة بك بعد — اطلب من مالك المنظمة إسناد مجموعة إليك، وستظهر هنا مع طلابها وحضورها وامتحاناتها." />
          <div className="mt-4 text-center">
            <Link to="/groups">
              <Button variant="secondary">عرض صفحة المجموعات</Button>
            </Link>
          </div>
        </Card>
      ) : (
        <>
          <Card className="mt-6 p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-bold text-slate-900">حضور اليوم</h2>
              <Link to="/attendance" className="text-sm font-medium text-indigo-600 hover:underline">
                صفحة الحضور
              </Link>
            </div>
            <ul className="divide-y divide-slate-100">
              {groups.map((g) => {
                const recorded = today[g.id] ?? false
                return (
                  <li key={g.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                    <div>
                      <p className="font-medium text-slate-800">
                        {g.name} · {g.grade_level}
                      </p>
                      <p className="text-xs text-slate-500">
                        {g.student_count} طالب{g.student_count === 1 ? '' : ''}
                        {g.schedule_note ? ` · ${g.schedule_note}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {recorded ? (
                        <span className="flex items-center gap-1 rounded-full bg-green-50 px-3 py-1 text-xs font-semibold text-green-700">
                          <CheckCircle2 className="h-4 w-4" /> تم التسجيل اليوم
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 rounded-full bg-amber-50 px-3 py-1 text-xs font-semibold text-amber-700">
                          <CircleAlert className="h-4 w-4" /> لم يُسجَّل بعد
                        </span>
                      )}
                      {canRecordAttendance && !recorded && (
                        <Link to={`/attendance?group_id=${g.id}`}>
                          <Button variant="secondary">
                            <CalendarCheck className="h-4 w-4" /> تسجيل الحضور
                          </Button>
                        </Link>
                      )}
                    </div>
                  </li>
                )
              })}
            </ul>
          </Card>

          <div className="mt-6 grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-slate-900">مجموعاتي</h2>
                <Link to="/groups" className="text-sm font-medium text-indigo-600 hover:underline">
                  عرض الكل
                </Link>
              </div>
              <ul className="divide-y divide-slate-100">
                {groups.map((g) => (
                  <li key={g.id} className="flex items-center justify-between py-2 text-sm">
                    <Link to="/groups" className="font-medium text-slate-800 hover:underline">
                      {g.name}
                    </Link>
                    <span className="text-slate-500">
                      {g.grade_level} · {g.student_count} طالب
                    </span>
                  </li>
                ))}
              </ul>
            </Card>

            <Card className="p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-bold text-slate-900">أحدث الامتحانات</h2>
                <Link to="/exams" className="text-sm font-medium text-indigo-600 hover:underline">
                  إدخال الدرجات
                </Link>
              </div>
              {exams && exams.items.length > 0 ? (
                <ul className="divide-y divide-slate-100">
                  {exams.items.map((ex) => (
                    <li key={ex.id} className="flex items-center justify-between py-2 text-sm">
                      <span className="font-medium text-slate-800">{ex.title}</span>
                      <span className="text-slate-500">
                        {ex.group_name ?? 'عام'} · {ex.total_marks} درجة
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <EmptyState message="لا توجد امتحانات بعد" />
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  )
}

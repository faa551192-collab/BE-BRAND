import { useCallback, useEffect, useState } from 'react'
import { FileText, GraduationCap, ScrollText, Users, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type {
  AuditLogEntry,
  Group,
  GroupReport,
  Page,
  Student,
  StudentReport,
} from '../lib/types'
import { formatEgp } from '../lib/types'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { fmt, useLang } from '../lib/i18n'
import { formatDateTime } from '../lib/format'

/**
 * Reports page (Phase 13): student reports, group reports, and the
 * audit log — all from the real API (GET /reports/students/{id},
 * GET /reports/groups/{id}, GET /audit-logs). The backend scopes
 * every report to the caller: a student sees only their own report,
 * a parent only their children's, a teacher only their own groups',
 * and the finance section appears only for callers who may see that
 * money (OWNER/ADMIN, or the student/parent themself).
 */
type Tab = 'student' | 'group' | 'audit'

function pct(rate: number | null): string {
  if (rate === null) return '—'
  return `${Math.round(rate * 100)}%`
}

export default function Reports() {
  const { org, canManageOrg, isStudent, isParent } = useAuth()
  const { t, lang } = useLang()
  const [tab, setTab] = useState<Tab>('student')
  const [students, setStudents] = useState<Student[]>([])
  const [groups, setGroups] = useState<Group[]>([])
  const [selectedStudent, setSelectedStudent] = useState('')
  const [selectedGroup, setSelectedGroup] = useState('')
  const [studentReport, setStudentReport] = useState<StudentReport | null>(null)
  const [groupReport, setGroupReport] = useState<GroupReport | null>(null)
  const [audit, setAudit] = useState<AuditLogEntry[]>([])
  const [auditTotal, setAuditTotal] = useState(0)
  const [actionFilter, setActionFilter] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const orgId = org?.organizationId

  // Load the pickers: students/groups for staff; own record/children
  // for students/parents (the backend scopes every list to the caller).
  const loadPickers = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      if (isStudent) {
        const me = await api<Student>(`/me/student${qs({ organization_id: orgId })}`)
        setStudents([me])
        setSelectedStudent(me.id)
      } else if (isParent) {
        const kids = await api<Student[]>(`/me/children${qs({ organization_id: orgId })}`)
        setStudents(kids)
        if (kids.length > 0) setSelectedStudent(kids[0].id)
      } else {
        const [s, g] = await Promise.all([
          api<Page<Student>>(`/students${qs({ organization_id: orgId, per_page: 100 })}`),
          api<Page<Group>>(`/groups${qs({ organization_id: orgId, per_page: 100 })}`),
        ])
        setStudents(s.items)
        setGroups(g.items)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, isStudent, isParent])

  useEffect(() => {
    void loadPickers()
  }, [loadPickers])

  const loadStudentReport = useCallback(async () => {
    if (!orgId || !selectedStudent) return
    setLoading(true)
    setError(null)
    try {
      const report = await api<StudentReport>(
        `/reports/students/${selectedStudent}${qs({ organization_id: orgId })}`,
      )
      setStudentReport(report)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, selectedStudent])

  const loadGroupReport = useCallback(async () => {
    if (!orgId || !selectedGroup) return
    setLoading(true)
    setError(null)
    try {
      const report = await api<GroupReport>(
        `/reports/groups/${selectedGroup}${qs({ organization_id: orgId })}`,
      )
      setGroupReport(report)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, selectedGroup])

  const loadAudit = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const data = await api<Page<AuditLogEntry>>(
        `/audit-logs${qs({ organization_id: orgId, action: actionFilter || null, per_page: 50 })}`,
      )
      setAudit(data.items)
      setAuditTotal(data.total)
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, actionFilter])

  useEffect(() => {
    if (tab === 'student' && selectedStudent) void loadStudentReport()
    if (tab === 'group' && selectedGroup) void loadGroupReport()
    if (tab === 'audit') void loadAudit()
  }, [tab, selectedStudent, selectedGroup, loadStudentReport, loadGroupReport, loadAudit])

  if (!orgId) {
    return <PageHeader title={t.reports} subtitle={t.noOrganization} />
  }

  if (loading && !studentReport && !groupReport && audit.length === 0) {
    return <Spinner />
  }
  if (error) return <ErrorBox message={error} onRetry={() => void loadPickers()} />

  return (
    <div>
      <PageHeader title={t.reports} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Button variant={tab === 'student' ? 'primary' : 'secondary'} onClick={() => setTab('student')}>
          <GraduationCap className="h-4 w-4" /> {t.studentReport}
        </Button>
        {!isStudent && !isParent && (
          <Button variant={tab === 'group' ? 'primary' : 'secondary'} onClick={() => setTab('group')}>
            <Users className="h-4 w-4" /> {t.groupReport}
          </Button>
        )}
        {canManageOrg && (
          <Button variant={tab === 'audit' ? 'primary' : 'secondary'} onClick={() => setTab('audit')}>
            <ScrollText className="h-4 w-4" /> {t.auditLog}
          </Button>
        )}
      </div>

      {tab === 'student' && (
        <div>
          <select
            value={selectedStudent}
            onChange={(e) => {
              setSelectedStudent(e.target.value)
              setStudentReport(null)
            }}
            className="mb-4 w-full max-w-md rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
            aria-label={t.pickStudent}
          >
            <option value="">{t.pickStudent}</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name} · {s.grade_level}
              </option>
            ))}
          </select>
          {studentReport ? (
            <StudentReportView report={studentReport} />
          ) : (
            <Card className="p-5">
              <EmptyState message={t.pickStudent} />
            </Card>
          )}
        </div>
      )}

      {tab === 'group' && (
        <div>
          <select
            value={selectedGroup}
            onChange={(e) => {
              setSelectedGroup(e.target.value)
              setGroupReport(null)
            }}
            className="mb-4 w-full max-w-md rounded-xl border border-border bg-surface px-3 py-2 text-sm outline-none focus:border-accent"
            aria-label={t.pickGroup}
          >
            <option value="">{t.pickGroup}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {g.grade_level}
              </option>
            ))}
          </select>
          {groupReport ? (
            <GroupReportView report={groupReport} />
          ) : (
            <Card className="p-5">
              <EmptyState message={t.pickGroup} />
            </Card>
          )}
        </div>
      )}

      {tab === 'audit' && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <FileText className="h-5 w-5 text-muted" />
            <h2 className="font-bold text-text">
              {t.auditLog} · {auditTotal}
            </h2>
            <input
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void loadAudit()
              }}
              placeholder="fees.created"
              className="ms-auto w-48 rounded-xl border border-border px-3 py-2 text-sm outline-none focus:border-accent ltr"
              dir="ltr"
            />
            <Button variant="secondary" onClick={() => void loadAudit()}>
              {t.search}
            </Button>
          </div>
          {audit.length === 0 ? (
            <EmptyState message={t.empty} />
          ) : (
            <ul className="divide-y divide-border">
              {audit.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="font-mono text-xs font-semibold text-accent-soft-text ltr" dir="ltr">
                    {row.action}
                  </span>
                  <span className="text-xs text-muted ltr" dir="ltr">
                    {formatDateTime(row.created_at, lang)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  )
}

function StudentReportView({ report }: { report: StudentReport }) {
  const { t, lang } = useLang()
  const a = report.attendance
  const g = report.grades
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-lg font-extrabold text-text">{report.student.full_name}</h2>
        <p className="text-sm text-muted">
          {report.student.grade_level} · {report.groups.map((gr) => gr.name).join(t.listSeparator) || '—'}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-surface-muted p-3 text-center">
            <p className="text-xl font-extrabold text-text ltr" dir="ltr">{pct(a.rate)}</p>
            <p className="text-xs text-muted">{fmt(t.reportAttendance, { present: a.present, total: a.total })}</p>
          </div>
          <div className="rounded-xl bg-surface-muted p-3 text-center">
            <p className="text-xl font-extrabold text-text ltr" dir="ltr">
              {g.average_percentage === null ? '—' : `${g.average_percentage}%`}
            </p>
            <p className="text-xs text-muted">{fmt(t.reportAverage, { count: g.exams_taken })}</p>
          </div>
          <div className="rounded-xl bg-surface-muted p-3 text-center">
            <p className="text-xl font-extrabold text-text ltr" dir="ltr">{a.absent}</p>
            <p className="text-xs text-muted">{t.absentDays}</p>
          </div>
          <div className="rounded-xl bg-surface-muted p-3 text-center">
            <p className="text-xl font-extrabold text-text ltr" dir="ltr">{g.total_obtained}/{g.total_marks}</p>
            <p className="text-xs text-muted">{t.totalGrades}</p>
          </div>
        </div>
      </Card>

      {report.finance && (
        <Card className="p-5">
          <div className="mb-3 flex items-center gap-2">
            <Wallet className="h-5 w-5 text-accent" />
            <h3 className="font-bold text-text">{t.myFees}</h3>
            <span className="ms-auto rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">
              {t.totalBalance}: {formatEgp(report.finance.total_outstanding, lang)}
            </span>
          </div>
          <div className="mb-3 grid grid-cols-3 gap-3 text-center text-sm">
            <div>
              <p className="font-bold text-text ltr" dir="ltr">{formatEgp(report.finance.total_fees, lang)}</p>
              <p className="text-xs text-muted">{t.totalFees}</p>
            </div>
            <div>
              <p className="font-bold text-emerald-700 ltr" dir="ltr">{formatEgp(report.finance.total_paid, lang)}</p>
              <p className="text-xs text-muted">{t.totalPaid}</p>
            </div>
            <div>
              <p className="font-bold text-rose-700 ltr" dir="ltr">{formatEgp(report.finance.total_outstanding, lang)}</p>
              <p className="text-xs text-muted">{t.totalBalance}</p>
            </div>
          </div>
          <ul className="divide-y divide-border">
            {report.finance.fees.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="text-text">
                  {f.description ?? t.feeFallback} · {f.due_date ?? ''}
                </span>
                <span className="font-bold text-text ltr" dir="ltr">
                  {formatEgp(f.amount, lang)} · {t.totalPaid} {formatEgp(f.paid, lang)} · {t.totalBalance} {formatEgp(f.balance, lang)}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-5">
        <h3 className="mb-3 font-bold text-text">{t.gradesDetail}</h3>
        {g.exams.length === 0 ? (
          <EmptyState message={t.empty} />
        ) : (
          <ul className="space-y-2">
            {g.exams.map((e) => (
              <li key={e.exam_id} className="flex items-center justify-between text-sm">
                <span className="text-text">{e.title}</span>
                <span className="font-bold text-text ltr" dir="ltr">
                  {e.marks} / {e.total_marks}
                  {e.percentage !== null ? ` · ${e.percentage}%` : ''}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

function GroupReportView({ report }: { report: GroupReport }) {
  const { t, lang } = useLang()
  return (
    <div className="space-y-4">
      <Card className="p-5">
        <h2 className="text-lg font-extrabold text-text">{report.group.name}</h2>
        <p className="text-sm text-muted">
          {report.group.grade_level} · {fmt(report.group.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: report.group.student_count })}
        </p>
        {report.finance && (
          <div className="mt-3 grid grid-cols-3 gap-3 text-center text-sm">
            <div>
              <p className="font-bold text-text ltr" dir="ltr">{formatEgp(report.finance.total_fees, lang)}</p>
              <p className="text-xs text-muted">{t.totalFees}</p>
            </div>
            <div>
              <p className="font-bold text-emerald-700 ltr" dir="ltr">{formatEgp(report.finance.total_paid, lang)}</p>
              <p className="text-xs text-muted">{t.totalPaid}</p>
            </div>
            <div>
              <p className="font-bold text-rose-700 ltr" dir="ltr">{formatEgp(report.finance.total_outstanding, lang)}</p>
              <p className="text-xs text-muted">{t.totalBalance}</p>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 font-bold text-text">{t.roster} ({report.roster.length})</h3>
        {report.roster.length === 0 ? (
          <EmptyState message={t.empty} />
        ) : (
          <ul className="divide-y divide-border">
            {report.roster.map((row) => (
              <li key={row.student_id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="font-medium text-text">{row.full_name}</span>
                <span className="text-muted">
                  {t.attendanceLabel} {pct(row.attendance_rate)} · {t.averageLabel}{' '}
                  {row.average_percentage === null ? '—' : `${row.average_percentage}%`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 font-bold text-text">{t.examsCount} ({report.exams.length})</h3>
        {report.exams.length === 0 ? (
          <EmptyState message={t.empty} />
        ) : (
          <ul className="divide-y divide-border">
            {report.exams.map((e) => (
              <li key={e.id} className="flex items-center justify-between py-2 text-sm">
                <span className="text-text">{e.title}</span>
                <span className="font-bold text-text ltr" dir="ltr">{e.total_marks}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  )
}

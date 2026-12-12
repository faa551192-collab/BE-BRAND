import { useCallback, useEffect, useState } from 'react'
import { FileText, GraduationCap, Printer, Scale, ScrollText, TriangleAlert, Users, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import { api, qs } from '../lib/api'
import type {
  AtRiskStudent,
  AuditLogEntry,
  Group,
  GroupCompareRow,
  GroupReport,
  Page,
  Student,
  StudentReport,
} from '../lib/types'
import { formatEgp } from '../lib/types'
import { Button, Card, EmptyState, ErrorBox, PageHeader, Spinner } from '../components/ui'
import { apiErrorLabel, displayTextLabel, feeStatusLabel, fmt, gradeLabel, useLang, type TranslationKey } from '../lib/i18n'
import { formatDate, formatDateTime } from '../lib/format'
import StudentReportPrintDialog from '../components/StudentReportPrintDialog'

/**
 * Reports page (Phase 13): student reports, group reports, and the
 * audit log — all from the real API (GET /reports/students/{id},
 * GET /reports/groups/{id}, GET /audit-logs). The backend scopes
 * every report to the caller: a student sees only their own report,
 * a parent only their children's, a teacher only their own groups',
 * and the finance section appears only for callers who may see that
 * money (OWNER/ADMIN, or the student/parent themself).
 */
type Tab = 'student' | 'group' | 'compare' | 'at-risk' | 'audit'

const AUDIT_ACTION_LABEL: Record<string, TranslationKey> = {
  'auth.login': 'auditActionAuthLogin',
  'auth.logout': 'auditActionAuthLogout',
  'auth.login_failed': 'auditActionAuthLoginFailed',
  'auth.register': 'auditActionAuthRegister',
  'organization.created': 'auditActionOrganizationCreated',
  'organization.updated': 'auditActionOrganizationUpdated',
  'organization.warned': 'auditActionOrganizationWarned',
  'organization.suspended': 'auditActionOrganizationSuspended',
  'subscription.created': 'auditActionSubscriptionCreated',
  'subscription.updated': 'auditActionSubscriptionUpdated',
  'plan.created': 'auditActionPlanCreated',
  'plan.updated': 'auditActionPlanUpdated',
  'announcement.created': 'auditActionAnnouncementCreated',
  'announcement.retracted': 'auditActionAnnouncementRetracted',
  'student.created': 'auditActionStudentCreated',
  'student.imported': 'auditActionStudentImported',
  'payment.recorded': 'auditActionPaymentRecorded',
  'support.grant_created': 'auditActionSupportGrantCreated',
  'support.ticket_created': 'auditActionSupportTicketCreated',
}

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
  const [compareRows, setCompareRows] = useState<GroupCompareRow[] | null>(null)
  const [atRiskRows, setAtRiskRows] = useState<AtRiskStudent[] | null>(null)
  const [showPrint, setShowPrint] = useState(false)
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
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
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
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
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
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, selectedGroup])

  const loadCompare = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const rows = await api<GroupCompareRow[]>(
        `/reports/groups/compare${qs({ organization_id: orgId })}`,
      )
      setCompareRows(rows)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId])

  const loadAtRisk = useCallback(async () => {
    if (!orgId) return
    setLoading(true)
    setError(null)
    try {
      const rows = await api<AtRiskStudent[]>(
        `/reports/at-risk${qs({ organization_id: orgId })}`,
      )
      setAtRiskRows(rows)
    } catch (err) {
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId])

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
      setError(err instanceof Error ? apiErrorLabel(t, err.message) : t.unknownError)
    } finally {
      setLoading(false)
    }
  }, [orgId, actionFilter])

  useEffect(() => {
    if (tab === 'student' && selectedStudent) void loadStudentReport()
    if (tab === 'group' && selectedGroup) void loadGroupReport()
    if (tab === 'compare') void loadCompare()
    if (tab === 'at-risk') void loadAtRisk()
    if (tab === 'audit') void loadAudit()
  }, [tab, selectedStudent, selectedGroup, loadStudentReport, loadGroupReport, loadCompare, loadAtRisk, loadAudit])

  if (!orgId) {
    return <PageHeader title={t.reports} subtitle={t.noOrganization} />
  }

  if (loading && !studentReport && !groupReport && audit.length === 0 && !compareRows && !atRiskRows) {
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
        {!isStudent && !isParent && (
          <Button variant={tab === 'compare' ? 'primary' : 'secondary'} onClick={() => setTab('compare')}>
            <Scale className="h-4 w-4" /> {t.compareTab}
          </Button>
        )}
        {!isStudent && !isParent && (
          <Button variant={tab === 'at-risk' ? 'primary' : 'secondary'} onClick={() => setTab('at-risk')}>
            <TriangleAlert className="h-4 w-4" /> {t.atRiskTab}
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
            className={`mb-4 min-h-12 w-full max-w-md rounded-xl border border-border bg-surface px-3 py-2 text-base text-text outline-none focus:border-accent ${
              isStudent || isParent ? '[color-scheme:dark]' : ''
            }`}
            aria-label={t.pickStudent}
          >
            <option value="">{t.pickStudent}</option>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.full_name} · {gradeLabel(t, s.grade_level)}
              </option>
            ))}
          </select>
          {studentReport ? (
            <StudentReportView report={studentReport} isStudent={isStudent} onPrint={() => setShowPrint(true)} />
          ) : (
            <Card className="p-5">
              <EmptyState message={t.pickStudent} />
            </Card>
          )}
        </div>
      )}

      {tab === 'compare' && (
        <CompareView rows={compareRows} />
      )}

      {tab === 'at-risk' && (
        <AtRiskView rows={atRiskRows} />
      )}

      {showPrint && studentReport && orgId && (
        <StudentReportPrintDialog
          report={studentReport}
          orgId={orgId}
          onClose={() => setShowPrint(false)}
        />
      )}

      {tab === 'group' && (
        <div>
          <select
            value={selectedGroup}
            onChange={(e) => {
              setSelectedGroup(e.target.value)
              setGroupReport(null)
            }}
            className={`mb-4 min-h-12 w-full max-w-md rounded-xl border border-border bg-surface px-3 py-2 text-base text-text outline-none focus:border-accent ${
              isStudent || isParent ? '[color-scheme:dark]' : ''
            }`}
            aria-label={t.pickGroup}
          >
            <option value="">{t.pickGroup}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {gradeLabel(t, g.grade_level)}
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
              className="ms-auto min-h-12 w-full min-w-0 rounded-xl border border-border bg-surface px-3 py-2 text-base text-text outline-none focus:border-accent ltr sm:w-48"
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
                  <span className="text-sm font-semibold text-text">
                    {t[AUDIT_ACTION_LABEL[row.action]] ?? row.action}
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

function StudentReportView({
  report,
  isStudent,
  onPrint,
}: {
  report: StudentReport
  isStudent: boolean
  onPrint: () => void
}) {
  const { t, lang } = useLang()
  const a = report.attendance
  const g = report.grades
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={onPrint}>
          <Printer className="h-4 w-4" /> {t.printGradeCard}
        </Button>
      </div>
      <Card className="p-5">
        <h2 className="text-lg font-extrabold text-text">{report.student.full_name}</h2>
        <p className="text-sm text-muted">
          {gradeLabel(t, report.student.grade_level)} · {report.groups.map((gr) => gr.name).join(t.listSeparator) || '—'}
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
            {/* Step 5: «رسومي/المتبقي عليّ» is the student's own
                voice — admin/parent views get neutral wording. */}
            <h3 className="font-bold text-text">{isStudent ? t.myFees : t.fees}</h3>
            {(report.finance.total_fees ?? 0) > 0 && (
              <span className="ms-auto rounded-full bg-rose-50 px-3 py-1 text-xs font-bold text-rose-700">
                {isStudent ? t.totalBalance : t.feesRemainingLabel}:{' '}
                <bdi>{formatEgp(report.finance.total_outstanding, lang)}</bdi>
              </span>
            )}
          </div>
          {/* Step 5: zero fees said «رسومي: مدفوع» — a contradiction.
              No fees recorded = say exactly that. */}
          {report.finance.total_fees === 0 ? (
            <EmptyState message={t.noFees} />
          ) : (
            <>
          {report.finance.total_fees != null && (
          <div className="mb-3 grid grid-cols-3 gap-3 text-center text-sm">
            <div>
              <p className="font-bold text-text"><bdi>{formatEgp(report.finance.total_fees, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalFees}</p>
            </div>
            <div>
              <p className="font-bold text-emerald-700"><bdi>{formatEgp(report.finance.total_paid, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalPaid}</p>
            </div>
            <div>
              <p className="font-bold text-rose-700"><bdi>{formatEgp(report.finance.total_outstanding, lang)}</bdi></p>
              <p className="text-xs text-muted">{isStudent ? t.totalBalance : t.feesRemainingLabel}</p>
            </div>
          </div>
          )}
          <ul className="divide-y divide-border">
            {report.finance.fees.map((f) => (
              <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="text-text">
                  {f.description ? displayTextLabel(t, f.description) : t.feeFallback}
                  {f.due_date ? ` · ${formatDate(f.due_date, lang)}` : ''}
                </span>
                <span className="font-bold text-text">
                  {f.amount == null ? (
                    feeStatusLabel(t, f.status)
                  ) : (
                    <>
                      <bdi>{formatEgp(f.amount, lang)}</bdi> · {t.totalPaid}{' '}
                      <bdi>{formatEgp(f.paid, lang)}</bdi> ·{' '}
                      {isStudent ? t.totalBalance : t.feesRemainingLabel}{' '}
                      <bdi>{formatEgp(f.balance, lang)}</bdi>
                    </>
                  )}
                </span>
              </li>
            ))}
          </ul>
            </>
          )}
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
          {gradeLabel(t, report.group.grade_level)} · {fmt(report.group.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: report.group.student_count })}
        </p>
        {report.finance && (
          <div className="mt-3 grid grid-cols-3 gap-3 text-center text-sm">
            <div>
              <p className="font-bold text-text"><bdi>{formatEgp(report.finance.total_fees, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalFees}</p>
            </div>
            <div>
              <p className="font-bold text-emerald-700"><bdi>{formatEgp(report.finance.total_paid, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalPaid}</p>
            </div>
            <div>
              <p className="font-bold text-rose-700"><bdi>{formatEgp(report.finance.total_outstanding, lang)}</bdi></p>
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

/**
 * Phase 21B: group-vs-group comparison — attendance rate, average
 * grade, and money (expected / collected / remaining) side by side.
 * Money is OWNER/ADMIN only (the backend returns finance: null
 * for teachers).
 */
function CompareView({ rows }: { rows: GroupCompareRow[] | null }) {
  const { t, lang } = useLang()
  if (!rows) return <Spinner />
  if (rows.length === 0) {
    return (
      <Card className="p-5">
        <EmptyState message={t.empty} />
      </Card>
    )
  }
  return (
    <Card className="p-5">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-border text-start text-muted">
              <th className="py-2 pe-2 text-start font-medium">{t.tableGroup}</th>
              <th className="py-2 pe-2 text-start font-medium">{t.compareAttendance}</th>
              <th className="py-2 pe-2 text-start font-medium">{t.compareAverage}</th>
              <th className="py-2 pe-2 text-start font-medium">{t.expectedMoney}</th>
              <th className="py-2 pe-2 text-start font-medium">{t.collectedMoney}</th>
              <th className="py-2 text-start font-medium">{t.remainingMoney}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.group_id} className="border-b border-border">
                <td className="py-2 pe-2 font-medium text-text">
                  {row.group_name} · {gradeLabel(t, row.grade_level)}
                  <span className="block text-xs font-normal text-muted">
                    {fmt(row.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: row.student_count })}
                  </span>
                </td>
                <td className="py-2 pe-2 text-text ltr" dir="ltr">
                  {row.attendance_rate_pct === null ? '—' : `${row.attendance_rate_pct}%`}
                </td>
                <td className="py-2 pe-2 text-text ltr" dir="ltr">
                  {row.average_percentage === null ? '—' : `${row.average_percentage}%`}
                </td>
                <td className="px-3 py-3 text-muted">
                  {row.finance ? <bdi>{formatEgp(row.finance.total_fees, lang)}</bdi> : '—'}
                </td>
                <td className="px-3 py-3 font-medium text-emerald-700">
                  {row.finance ? <bdi>{formatEgp(row.finance.total_paid, lang)}</bdi> : '—'}
                </td>
                <td className="px-3 py-3 font-medium text-rose-700">
                  {row.finance ? <bdi>{formatEgp(row.finance.total_outstanding, lang)}</bdi> : '—'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

/**
 * Phase 21B: at-risk students — attendance below 75% and/or grade
 * average below 50% (the thresholds are backend constants, shared
 * with the frontend in lib/types.ts). Each row shows the reason.
 */
function AtRiskView({ rows }: { rows: AtRiskStudent[] | null }) {
  const { t } = useLang()
  if (!rows) return <Spinner />
  if (rows.length === 0) {
    return (
      <Card className="p-5">
        <EmptyState message={t.atRiskEmpty} />
      </Card>
    )
  }
  return (
    <Card className="p-5">
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.student_id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span>
              <span className="font-medium text-text">{row.full_name ?? '—'}</span>
              <span className="text-muted"> · {gradeLabel(t, row.grade_level)}</span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              {row.reasons.includes('low_attendance') && (
                <span className="rounded-full bg-rose-500/15 px-2.5 py-1 text-xs font-semibold text-rose-400">
                  {t.atRiskLowAttendance} ·{' '}
                  {row.attendance_rate === null ? '—' : `${Math.round(row.attendance_rate * 100)}%`}
                </span>
              )}
              {row.reasons.includes('low_grades') && (
                <span className="rounded-full bg-amber-500/15 px-2.5 py-1 text-xs font-semibold text-amber-400">
                  {t.atRiskLowGrades} ·{' '}
                  {row.average_percentage === null ? '—' : `${row.average_percentage}%`}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </Card>
  )
}

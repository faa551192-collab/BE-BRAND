import { useEffect, useState } from 'react'
import { FileText, GraduationCap, Printer, Scale, ScrollText, TriangleAlert, Users, Wallet } from 'lucide-react'
import { useAuth } from '../lib/auth'
import type {
  AtRiskStudent,
  GroupCompareRow,
  GroupReport,
  StudentReport,
} from '../lib/types'
import { Badge, Button, Card, EmptyState, ErrorBox, PageHeader, Pagination, Select, Skeleton, SkeletonRows, Spinner, useClientPage } from '../components/ui'
import { DataTable } from '../components/DataTable'
import { apiErrorLabel, displayTextLabel, feeStatusLabel, fmt, gradeLabel, useLang, type TranslationKey } from '../lib/i18n'
import { formatDate, formatDateTime, formatMoney, formatPercent } from '../lib/format'
import {
  useAtRiskStudents,
  useAuditLogs,
  useGroupCompare,
  useGroupReport,
  useReportPickers,
  useStudentReport,
} from '../lib/queries-admin'
import StudentReportPrintDialog from '../components/StudentReportPrintDialog'
import { StudentPicker } from '../components/StudentPicker'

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
  // Aliases for the exact codes the backend emits (platform_admin.py,
  // core.py) — without these the labels above are unreachable and the
  // audit log shows the generic fallback for real events.
  'org.created': 'auditActionOrganizationCreated',
  'org.updated': 'auditActionOrganizationUpdated',
  'org_warned': 'auditActionOrganizationWarned',
  'org_suspended': 'auditActionOrganizationSuspended',
  'subscription.changed': 'auditActionSubscriptionUpdated',
  'platform_announcement.created': 'auditActionAnnouncementCreated',
  'payments.recorded': 'auditActionPaymentRecorded',
  'support_access_granted': 'auditActionSupportGrantCreated',
  'support_ticket.created': 'auditActionSupportTicketCreated',
  'fees.created': 'auditActionFeesCreated',
}

export default function Reports() {
  const { org, canManageOrg, isStudent, isParent } = useAuth()
  const { t, lang } = useLang()
  const [tab, setTab] = useState<Tab>('student')
  const [selectedStudent, setSelectedStudent] = useState('')
  const [selectedGroup, setSelectedGroup] = useState('')
  const [showPrint, setShowPrint] = useState(false)
  const [actionFilter, setActionFilter] = useState('')
  // The audit filter applies on Search/Enter (as before), not per
  // keystroke; the applied value is what the query key carries.
  const [appliedAction, setAppliedAction] = useState('')
  const [auditPage, setAuditPage] = useState(1)

  const orgId = org?.organizationId

  // Per-section queries (lib/queries-admin.ts): pickers, then only
  // the active tab's report. A failing tab shows its own error with
  // retry and never blanks the pickers or the other tabs. Role
  // gates are unchanged: student/parent see only the student tab,
  // audit is canManageOrg only, backend scopes every list.
  const pickers = useReportPickers(orgId, { isStudent, isParent })
  const students = pickers.students
  const groups = pickers.groups

  // Students/parents land on their own (first child's) report.
  useEffect(() => {
    if ((isStudent || isParent) && !selectedStudent && students.length > 0) {
      setSelectedStudent(students[0].id)
    }
  }, [isStudent, isParent, selectedStudent, students])

  const studentReportQ = useStudentReport(orgId, selectedStudent, tab === 'student')
  const groupReportQ = useGroupReport(orgId, selectedGroup, tab === 'group')
  const compareQ = useGroupCompare(orgId, tab === 'compare')
  const atRiskQ = useAtRiskStudents(orgId, tab === 'at-risk')
  const auditQ = useAuditLogs(orgId, appliedAction, tab === 'audit' && canManageOrg, auditPage)
  const studentReport = studentReportQ.data ?? null
  const groupReport = groupReportQ.data ?? null
  const compareRows = compareQ.data ?? null
  const atRiskRows = atRiskQ.data ?? null
  const audit = auditQ.data?.items ?? []
  const auditTotal = auditQ.data?.total ?? 0

  const sectionError = (q: { isError: boolean; error: unknown; refetch: () => unknown }) =>
    q.isError ? (
      <ErrorBox
        message={q.error instanceof Error ? apiErrorLabel(t, q.error.message) : t.unknownError}
        onRetry={() => void q.refetch()}
      />
    ) : null

  if (!orgId) {
    return <PageHeader title={t.reports} subtitle={t.noOrganization} />
  }

  // Pickers loading keeps the header + tabs mounted (per-section
  // loading); only the picker area shows a skeleton.
  if (pickers.isError) {
    return (
      <ErrorBox
        message={pickers.error instanceof Error ? apiErrorLabel(t, pickers.error.message) : t.unknownError}
        onRetry={() => pickers.refetch()}
      />
    )
  }

  return (
    <div>
      <PageHeader title={t.reports} />
      {!isStudent && !isParent && (
      <div className="mb-4 flex flex-wrap gap-2" role="group" aria-label={t.reports}>
        <Button aria-pressed={tab === 'student'} variant={tab === 'student' ? 'primary' : 'secondary'} onClick={() => setTab('student')}>
          <GraduationCap className="h-4 w-4" /> {t.studentReport}
        </Button>
        <Button aria-pressed={tab === 'group'} variant={tab === 'group' ? 'primary' : 'secondary'} onClick={() => setTab('group')}>
          <Users className="h-4 w-4" /> {t.groupReport}
        </Button>
        <Button aria-pressed={tab === 'compare'} variant={tab === 'compare' ? 'primary' : 'secondary'} onClick={() => setTab('compare')}>
          <Scale className="h-4 w-4" /> {t.compareTab}
        </Button>
        <Button aria-pressed={tab === 'at-risk'} variant={tab === 'at-risk' ? 'primary' : 'secondary'} onClick={() => setTab('at-risk')}>
          <TriangleAlert className="h-4 w-4" /> {t.atRiskTab}
        </Button>
        {canManageOrg && (
          <Button aria-pressed={tab === 'audit'} variant={tab === 'audit' ? 'primary' : 'secondary'} onClick={() => setTab('audit')}>
            <ScrollText className="h-4 w-4" /> {t.auditLog}
          </Button>
        )}
      </div>
      )}

      {pickers.isPending && <Skeleton className="mb-4 h-[104px] w-full rounded-3xl" />}
      {!pickers.isPending && tab !== 'audit' && (
        <Card variant="hero" className="animate-fade-up mb-4 p-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-[13px] font-medium text-muted">{t.students}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{pickers.studentCount}</bdi></p>
            </div>
            <div>
              <p className="text-[13px] font-medium text-muted">{t.groups}</p>
              <p className="text-[28px] font-extrabold leading-tight tracking-tight tabular-nums text-text"><bdi>{groups.length}</bdi></p>
            </div>
          </div>
        </Card>
      )}

      {tab === 'student' && (pickers.isPending ? <SkeletonRows rows={3} /> : (
        <div>
          {!isStudent && !isParent ? (
            <StudentPicker
              orgId={orgId}
              value={selectedStudent}
              onChange={(id) => setSelectedStudent(id)}
              placeholder={t.pickStudent}
              ariaLabel={t.pickStudent}
              className="mb-4 w-full max-w-md"
            />
          ) : (
            <Select
              value={selectedStudent}
              onChange={(e) => setSelectedStudent(e.target.value)}
              className="mb-4 w-full max-w-md"
              aria-label={t.pickStudent}
            >
              <option value="">{t.pickStudent}</option>
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.full_name} · {gradeLabel(t, s.grade_level)}
                </option>
              ))}
            </Select>
          )}
          {sectionError(studentReportQ) ??
            (selectedStudent && studentReportQ.isPending ? (
              <SkeletonRows rows={3} />
            ) : studentReport ? (
              <StudentReportView report={studentReport} isStudent={isStudent} onPrint={() => setShowPrint(true)} />
            ) : (
              <Card className="p-5">
                <EmptyState message={t.pickStudent} />
              </Card>
            ))}
        </div>
      ))}

      {tab === 'compare' && (sectionError(compareQ) ?? <CompareView rows={compareRows} />)}

      {tab === 'at-risk' && (sectionError(atRiskQ) ?? <AtRiskView rows={atRiskRows} />)}

      {showPrint && studentReport && orgId && (
        <StudentReportPrintDialog
          report={studentReport}
          orgId={orgId}
          onClose={() => setShowPrint(false)}
        />
      )}

      {tab === 'group' && (pickers.isPending ? <SkeletonRows rows={3} /> : (
        <div>
          <Select
            value={selectedGroup}
            onChange={(e) => setSelectedGroup(e.target.value)}
            className="mb-4 w-full max-w-md"
            aria-label={t.pickGroup}
          >
            <option value="">{t.pickGroup}</option>
            {groups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name} · {gradeLabel(t, g.grade_level)}
              </option>
            ))}
          </Select>
          {sectionError(groupReportQ) ??
            (selectedGroup && groupReportQ.isPending ? (
              <SkeletonRows rows={3} />
            ) : groupReport ? (
              <GroupReportView report={groupReport} />
            ) : (
              <Card className="p-5">
                <EmptyState message={t.pickGroup} />
              </Card>
            ))}
        </div>
      ))}

      {tab === 'audit' && (
        <Card className="p-5">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <FileText className="h-5 w-5 text-muted" />
            <h2 className="font-bold text-text">
              {t.auditLog} · <bdi dir="ltr">{auditTotal}</bdi>
            </h2>
            <input
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') { setAppliedAction(actionFilter.trim()); setAuditPage(1) }
              }}
              placeholder={t.auditSearchPlaceholder}
              aria-label={t.auditLog}
              className="ms-auto min-h-12 w-full min-w-0 rounded-xl border border-border bg-surface px-3 py-2 text-base text-text outline-none focus:border-accent ltr sm:w-48"
              dir="ltr"
            />
            <Button variant="secondary" onClick={() => { setAppliedAction(actionFilter.trim()); setAuditPage(1) }}>
              {t.search}
            </Button>
          </div>
          {sectionError(auditQ) ??
            (auditQ.isPending ? (
              <SkeletonRows rows={3} />
            ) : audit.length === 0 ? (
              <EmptyState message={t.empty} />
            ) : (
            <ul className="divide-y divide-border">
              {audit.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="text-sm font-semibold text-text">
                    {AUDIT_ACTION_LABEL[row.action] ? t[AUDIT_ACTION_LABEL[row.action]] : t.auditActionOther}
                  </span>
                  <span className="text-xs text-muted ltr" dir="ltr">
                    {formatDateTime(row.created_at, lang)}
                  </span>
                </li>
              ))}
            </ul>
            ))}
          {auditTotal > 20 && (
            <Pagination page={auditPage} perPage={20} total={auditTotal} onPage={setAuditPage} />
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
        <h2 className="break-words text-lg font-extrabold text-text">{report.student.full_name}</h2>
        <p className="text-sm text-muted">
          {gradeLabel(t, report.student.grade_level)} · {report.groups.map((gr) => gr.name).join(t.listSeparator) || '—'}
        </p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div className="rounded-xl bg-surface-muted p-3 text-center">
            <p className="text-xl font-extrabold text-text ltr" dir="ltr">{formatPercent(a.rate, lang)}</p>
            <p className="text-xs text-muted">{fmt(t.reportAttendance, { present: a.present, total: a.total })}</p>
          </div>
          <div className="rounded-xl bg-surface-muted p-3 text-center">
            <p className="text-xl font-extrabold text-text ltr" dir="ltr">
              {g.average_percentage === null ? '—' : formatPercent(g.average_percentage / 100, lang)}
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
          </div>
          {/* Step 5: zero fees said «رسومي: مدفوع» — a contradiction.
              No fees recorded = say exactly that. */}
          {report.finance.total_fees === 0 ? (
            <EmptyState message={t.noFees} />
          ) : (
            <>
          {report.finance.total_fees != null && (
          <div className="mb-3 grid grid-cols-3 gap-2 text-center text-sm [&>div]:min-w-0 [&_p]:break-words">
            <div>
              <p className="font-bold text-text"><bdi>{formatMoney(report.finance.total_fees, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalFees}</p>
            </div>
            <div>
              <p className="font-bold text-success-soft-text"><bdi>{formatMoney(report.finance.total_paid, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalPaid}</p>
            </div>
            <div>
              <p className="font-bold text-danger-soft-text"><bdi>{formatMoney(report.finance.total_outstanding, lang)}</bdi></p>
              <p className="text-xs text-muted">{isStudent ? t.totalBalance : t.feesRemainingLabel}</p>
            </div>
          </div>
          )}
          <ul className="divide-y divide-border">
            {report.finance.fees.map((f) => (
              <li key={f.id} className="flex items-center justify-between gap-3 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block truncate font-medium text-text">
                    {f.description ? displayTextLabel(t, f.description) : t.feeFallback}
                  </span>
                  {f.due_date && <span className="block text-xs text-muted">{formatDate(f.due_date, lang)}</span>}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <Badge tone={(f.balance ?? 0) > 0 ? 'danger' : 'success'}>{feeStatusLabel(t, f.status)}</Badge>
                  {f.amount != null && (
                    <span className="font-bold tabular-nums text-text" dir="ltr">
                      <bdi>{formatMoney((f.balance ?? 0) > 0 ? f.balance : f.amount, lang)}</bdi>
                    </span>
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
              <li key={e.exam_id} className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 break-words text-text">{e.title}</span>
                <span className="shrink-0 font-bold text-text ltr" dir="ltr">
                  {e.marks} / {e.total_marks}
                  {e.percentage !== null ? ` · ${formatPercent(e.percentage / 100, lang)}` : ''}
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
        <h2 className="break-words text-lg font-extrabold text-text">{report.group.name}</h2>
        <p className="text-sm text-muted">
          {gradeLabel(t, report.group.grade_level)} · {fmt(report.group.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: report.group.student_count })}
        </p>
        {report.finance && (
          <div className="mt-3 grid grid-cols-3 gap-3 text-center text-sm [&>div]:min-w-0 [&_p]:break-words">
            <div>
              <p className="font-bold text-text"><bdi>{formatMoney(report.finance.total_fees, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalFees}</p>
            </div>
            <div>
              <p className="font-bold text-success-soft-text"><bdi>{formatMoney(report.finance.total_paid, lang)}</bdi></p>
              <p className="text-xs text-muted">{t.totalPaid}</p>
            </div>
            <div>
              <p className="font-bold text-danger-soft-text"><bdi>{formatMoney(report.finance.total_outstanding, lang)}</bdi></p>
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
                <span className="min-w-0 break-words font-medium text-text">{row.full_name}</span>
                <span className="text-muted">
                  {t.attendanceLabel} {formatPercent(row.attendance_rate, lang)} · {t.averageLabel}{' '}
                  {row.average_percentage === null ? '—' : formatPercent(row.average_percentage / 100, lang)}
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
              <li key={e.id} className="flex items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 break-words text-text">{e.title}</span>
                <span className="shrink-0 font-bold text-text ltr" dir="ltr">{e.total_marks}</span>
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
  const pager = useClientPage(rows ?? [])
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
      <DataTable label={t.compareTab} minWidthClassName="min-w-[600px]">
          <thead>
            <tr className="border-b border-border text-start text-muted">
              <th scope="col" className="py-2 pe-2 text-start font-medium">{t.tableGroup}</th>
              <th scope="col" className="py-2 pe-2 text-start font-medium">{t.compareAttendance}</th>
              <th scope="col" className="py-2 pe-2 text-start font-medium">{t.compareAverage}</th>
              <th scope="col" className="py-2 pe-2 text-start font-medium">{t.expectedMoney}</th>
              <th scope="col" className="py-2 pe-2 text-start font-medium">{t.collectedMoney}</th>
              <th scope="col" className="py-2 text-start font-medium">{t.remainingMoney}</th>
            </tr>
          </thead>
          <tbody>
            {pager.pageItems.map((row) => (
              <tr key={row.group_id} className="border-b border-border">
                <td className="py-2 pe-2 font-medium text-text">
                  {row.group_name} · {gradeLabel(t, row.grade_level)}
                  <span className="block text-xs font-normal text-muted">
                    {fmt(row.student_count === 1 ? t.studentCountOne : t.studentCountOther, { count: row.student_count })}
                  </span>
                </td>
                <td className="whitespace-nowrap py-2 pe-2 tabular-nums text-text ltr" dir="ltr">
                  {row.attendance_rate_pct === null ? '—' : formatPercent(row.attendance_rate_pct / 100, lang)}
                </td>
                <td className="whitespace-nowrap py-2 pe-2 tabular-nums text-text ltr" dir="ltr">
                  {row.average_percentage === null ? '—' : formatPercent(row.average_percentage / 100, lang)}
                </td>
                <td className="whitespace-nowrap py-2 pe-2 tabular-nums text-muted">
                  {row.finance ? <bdi>{formatMoney(row.finance.total_fees, lang)}</bdi> : '—'}
                </td>
                <td className="whitespace-nowrap py-2 pe-2 font-medium tabular-nums text-success-soft-text">
                  {row.finance ? <bdi>{formatMoney(row.finance.total_paid, lang)}</bdi> : '—'}
                </td>
                <td className="py-2 pe-2 font-medium tabular-nums text-danger-soft-text">
                  {row.finance ? <bdi>{formatMoney(row.finance.total_outstanding, lang)}</bdi> : '—'}
                </td>
              </tr>
            ))}
          </tbody>
      </DataTable>
      {pager.total > pager.perPage && (
        <Pagination page={pager.page} perPage={pager.perPage} total={pager.total} onPage={pager.setPage} />
      )}
    </Card>
  )
}

/**
 * Phase 21B: at-risk students — attendance below 75% and/or grade
 * average below 50% (the thresholds are backend constants, shared
 * with the frontend in lib/types.ts). Each row shows the reason.
 */
function AtRiskView({ rows }: { rows: AtRiskStudent[] | null }) {
  const { t, lang } = useLang()
  const pager = useClientPage(rows ?? [])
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
        {pager.pageItems.map((row) => (
          <li key={row.student_id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
            <span>
              <span className="break-words font-medium text-text">{row.full_name ?? '—'}</span>
              <span className="text-muted"> · {gradeLabel(t, row.grade_level)}</span>
            </span>
            <span className="flex flex-wrap gap-1.5">
              {row.reasons.includes('low_attendance') && (
                <Badge tone="danger">
                  {t.atRiskLowAttendance} · {formatPercent(row.attendance_rate, lang)}
                </Badge>
              )}
              {row.reasons.includes('low_grades') && (
                <Badge tone="warning">
                  {t.atRiskLowGrades} ·{' '}
                  {row.average_percentage === null ? '—' : formatPercent(row.average_percentage / 100, lang)}
                </Badge>
              )}
            </span>
          </li>
        ))}
      </ul>
      {pager.total > pager.perPage && (
        <Pagination page={pager.page} perPage={pager.perPage} total={pager.total} onPage={pager.setPage} />
      )}
    </Card>
  )
}
